import test from 'node:test'
import assert from 'node:assert/strict'
import { Context, Service } from '@deepseek-ai/cordis'
import { mountInlineTools } from '../src/inline-tools.js'
import { createBashToolModule } from '../src/bash-tool.js'
import { registerExperimentalTool } from '../src/experimental-tools.js'
import { mountProgramRouting } from '../src/tool-routing.js'
import { AgentMount, registerForMount } from '../src/agent-mount.js'

function inlineFixture({ visible = false, names = ['bash', 'pwsh'], externalDeny = [] } = {}) {
  const listeners = new Map()
  const effects = []
  // Masks are per agent (a scope mask never leaks to a sibling), so a NEW
  // agent can observe a switch value the old one is frozen out of.
  const masks = new Map()
  const makeAgent = () => {
    const owner = {}
    owner.ctx = { tools: { restrict({ deny }) {
      masks.set(owner, new Set(deny))
      return () => masks.delete(owner)
    } } }
    return owner
  }
  const agent = makeAgent()
  if (externalDeny.length > 0) masks.set(agent, new Set(externalDeny))
  const agents = [agent]
  const registry = { getAll: (who) => (who?.names ?? names).filter(name => !masks.get(who)?.has(name)).map(name => ({ name })) }
  const ctx = {
    on(name, callback) { listeners.set(name, callback) },
    effect(callback) { effects.push(callback()) },
  }
  let enabled = visible
  const logs = []
  mountInlineTools(ctx, {
    tools: () => registry, agents: () => ({ list: () => agents }),
    pwshEnabled: () => enabled, log: message => logs.push(message),
    createScope() { throw new Error('an existing bash must not mount an executor') },
  })
  return {
    agent, logs,
    names: (who = agent) => registry.getAll(who).map(schema => schema.name),
    set: value => { enabled = value; listeners.get('loader/volatile-update')([['pwshTool']]) },
    gate: (who = agent) => listeners.get('tools/pre-execute')({ agent: who, name: 'pwsh' }, () => ({ kind: 'allow' })),
    dispose: async () => { for (const effect of effects.reverse()) await effect() },
    createNew(face) {
      const next = makeAgent()
      next.names = face
      agents.push(next)
      listeners.get('agent/created')({ agent: next })
      return next
    },
  }
}

test('runtime: a sibling running dsh-ops cannot release a different agent’s pwsh guard', async () => {
  const f = inlineFixture()
  try {
    const other = f.createNew(['bash', 'pwsh', 'ops_grep'])
    assert.equal(f.gate(other).kind, 'allow')
    assert.equal(f.gate().kind, 'deny')
    assert.deepEqual(f.names(), ['bash'])
    assert.deepEqual(f.names(other), ['bash', 'pwsh', 'ops_grep'])
  } finally { await f.dispose() }
})

test('runtime: a live agent KEEPS its switch face; a flip only logs a restart notice', async () => {
  const f = inlineFixture()
  try {
    assert.deepEqual(f.names(), ['bash'])
    assert.equal(f.gate().kind, 'deny')
    // A volatile flip no longer reshapes a running agent.
    f.set(true)
    assert.deepEqual(f.names(), ['bash'], 'a live flip must not surface pwsh mid-session')
    assert.equal(f.gate().kind, 'deny')
    assert.equal(f.logs.length, 1)
    assert.match(f.logs[0], /tool-face switch changed \(pwshTool\): running agents keep their tool face/)
    f.set(false)
    assert.equal(f.logs.length, 2)
    assert.deepEqual(f.names(), ['bash'])
  } finally { await f.dispose() }
})

test('runtime: the flip reaches a NEW agent (restart or next session applies it)', async () => {
  const f = inlineFixture()
  try {
    assert.deepEqual(f.names(), ['bash'])
    f.set(true)
    const next = f.createNew()
    // The new agent observes the new value: pwsh stays visible for it.
    assert.deepEqual(f.names(next), ['bash', 'pwsh'])
    assert.equal(f.gate(next).kind, 'allow')
  } finally { await f.dispose() }
})

test('runtime: pwsh switch/disposal never undo another owner\'s restriction', async () => {
  const f = inlineFixture({ externalDeny: ['pwsh'] })
  try {
    f.set(true)
    assert.deepEqual(f.names(), ['bash'])
    f.set(false)
    assert.deepEqual(f.names(), ['bash'])
  } finally { await f.dispose() }
  assert.deepEqual(f.names(), ['bash'])
})

async function toolFixture(t, { jobs, executor, sandboxModule, policy, log = () => {} } = {}) {
  const root = new Context()
  const cleanups = []
  const definitions = new Map()
  class FakeTools extends Service {
    constructor(ctx) { super(ctx, 'tools') }
    register(definition) {
      return this.ctx.effect(() => {
        assert.ok(!definitions.has(definition.name), 'one effective bash registration')
        definitions.set(definition.name, definition)
        return () => definitions.delete(definition.name)
      })
    }
  }
  for (const [name, value] of Object.entries({
    systemPrompt: { section() {}, getSectionOrder: () => 100 },
    shellEnv: { collect: () => ({ DSH_TEST: 'runtime-regression' }) },
    workingDirectory: { ensure: async () => 'D:/workspace' },
    sandboxPolicy: policy ?? { resolve: request => ({ mode: request.session?.header.mode ?? 'danger-full-access', workspaceRoot: request.session?.header.cwd ?? 'D:/workspace' }) },
  })) cleanups.push(root.provide(name, value))
  const registryFiber = root.plugin(FakeTools)
  cleanups.push(() => registryFiber.dispose())
  await registryFiber
  let removeJobs
  if (jobs !== undefined) { removeJobs = root.provide('jobs', jobs); cleanups.push(removeJobs) }
  const requests = []
  const fallbackExecutor = {
    sandboxMode: undefined,
    resolve: request => { requests.push(request); return { ...request, workdir: request.workdir ?? 'D:/workspace', timeoutMs: 10 } },
    execute: async spec => ({ result: async () => ({ exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: spec.timeoutMs,
      stdout: { text: 'ok', truncated: false }, stderr: { text: '', truncated: false },
      ...(spec.sandboxPolicy ? { sandbox: { mode: spec.sandboxPolicy.mode, denied: false } } : {}),
    }) }),
  }
  const module = createBashToolModule({ executor: executor ?? fallbackExecutor, toolsModule: { defineTool: (options) => options }, sandboxModule, log })
  let toolCtx
  const apply = module.apply
  module.apply = (ctx, config) => { toolCtx = ctx; return apply(ctx, config) }
  const fiber = root.plugin(module)
  cleanups.push(() => fiber.dispose())
  t.after(async () => { for (const cleanup of cleanups.reverse()) await cleanup() })
  await fiber
  return { root, fiber, definitions, requests, removeJobs, ctx: toolCtx }
}

test('runtime: a host without the private executor projection omits PTC routing instead of throwing', () => {
  const sections = []
  const apply = (getAll) => {
    sections.length = 0
    mountProgramRouting({
      tools: { getAll },
      systemPrompt: { section: section => sections.push(section), getSectionOrder: () => 100 },
    }, () => ({}))
    return sections.find(section => section.name === 'gitbash-shell:program-routing')
  }
  assert.equal(apply(undefined).text({ scope: {} }), '')
  assert.equal(apply(() => { throw new Error('no executor mounted') }).text({ scope: {} }), '')
  assert.match(apply(() => [{ name: 'run_code' }]).text({ scope: {} }), /call only bindings actually offered/)
})

test('runtime: typed author schema marks required flags without weakening nested outputs', async t => {
  const f = await toolFixture(t)
  const definition = f.definitions.get('bash')
  assert.deepEqual(definition.parameters.required, ['description', 'command'])
  assert.equal(definition.parameters.description.required, undefined)
  assert.equal(definition.parameters.command.required, true)
  const foreground = definition.output.schema.oneOf[2]
  assert.equal(foreground.properties.stdout.required, true)
  assert.equal(foreground.properties.stderr.required, true)
  assert.equal(foreground.properties.stdout.properties.text.required, true)
  assert.equal(foreground.properties.stderr.properties.text.required, true)
  assert.equal(foreground.properties.sandbox.properties.mode.required, true)
  assert.equal(foreground.properties.sandbox.properties.denied.required, true)
  assert.deepEqual(foreground.properties.exitCode.oneOf, [{ type: 'integer' }, { type: 'null' }])
  const value = await definition.execute({ command: 'echo ok', description: 'Check fallback result' }, { signal: new AbortController().signal })
  assert.equal(value.kind, 'foreground')
  assert.equal(value.stdout.text, 'ok')
  assert.deepEqual(definition.output.render({}, value), [{ type: 'text', text: 'ok' }])
  await assert.rejects(() => definition.execute({ command: '', description: 'Check invalid command' }, {}), /invalid command/)
})

test('runtime: actual Cordis jobs unload restores foreground bash and reload does not duplicate it', async t => {
  const f = await toolFixture(t, { jobs: {} })
  assert.ok(f.definitions.get('bash').parameters.run_in_background)
  assert.equal(f.ctx.fiber.state, 2)
  await f.removeJobs()
  assert.ok(f.definitions.has('bash'), 'foreground-only bash survives jobs unload')
  assert.equal(f.definitions.get('bash').parameters.run_in_background, undefined)
  const removeAgain = f.root.provide('jobs', {})
  try {
    // Await the injecting child fiber's scheduled activation without an unbounded poll.
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(f.definitions.get('bash').parameters.run_in_background)
  } finally { await removeAgain() }
  assert.equal(f.definitions.size, 1)
  assert.equal(f.definitions.get('bash').parameters.run_in_background, undefined)
})

test('runtime: missing approval helper still passes the agent\'s standing mode and workspace root', async t => {
  const requests = []
  const executor = {
    sandboxMode: 'danger-full-access',
    resolve(request) { requests.push(request); return { ...request, timeoutMs: 10 } },
    async execute(spec) { return { result: async () => ({ exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: 10,
      stdout: { text: '', truncated: false }, stderr: { text: '', truncated: false }, sandbox: { mode: spec.sandboxPolicy.mode, denied: false },
    }) } },
  }
  const f = await toolFixture(t, { executor })
  const definition = f.definitions.get('bash')
  assert.equal(definition.parameters.sandbox_permissions, undefined)
  const agent = { session: { header: { mode: 'read-only', cwd: 'D:/child-workspace' } } }
  const exec = { agent, signal: new AbortController().signal }
  const value = await definition.execute({ command: 'echo ok', description: 'Keep child standing policy' }, exec)
  assert.deepEqual(requests[0].sandboxPolicy, { mode: 'read-only', workspaceRoot: 'D:/child-workspace' })
  assert.equal(value.sandbox.mode, 'read-only')
  await assert.rejects(() => definition.execute({ command: 'echo ok', description: 'Reject unavailable escalation', sandbox_permissions: 'danger-full-access', justification: 'Need broader mode.' }, exec), /no sandbox helper/)
})

test('P2-05 cancellation attempts each registration exactly once despite a throwing disposer', async () => {
  const state = new AgentMount(), releases = [], warnings = []
  const warn = message => warnings.push(message)
  const tools = { register: ({ name }) => () => { releases.push(name); if (name === 'bash') throw Error('listener failed') } }
  const first = registerForMount(tools, { name: 'bash' }, state.controller.signal, warn)
  const second = registerForMount(tools, { name: 'path' }, state.controller.signal, warn)
  await state.dispose(warn)
  first(); second()
  await state.dispose(warn)
  assert.deepEqual(releases, ['bash', 'path'])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /listener failed/)
})

test('runtime: foreground Bash never replays a producer if Jobs throws after invoking run', async t => {
  let launches = 0, done
  const f = await toolFixture(t, {
    executor: { resolve: request => request, async execute() {
      launches++
      return { result: async () => ({ exitCode: 0, stdout: { text: '' }, stderr: { text: '' } }) }
    } },
    jobs: { start(spec) { done = spec.run().done; throw Error('uncertain admission') } },
  })
  const call = f.definitions.get('bash').execute({ command: 'memory-only', description: 'Check admission' },
    { agent: { session: { header: {} } }, signal: new AbortController().signal })
  await assert.rejects(call, /uncertain admission/)
  await done
  assert.equal(launches, 1)
})

test('runtime: restricted foreground and background calls fail before Jobs admission', async t => {
  const admitted = []
  const prepared = []
  const executor = {
    sandboxMode: 'danger-full-access',
    resolve(request) { prepared.push(request); return { ...request, timeoutMs: 10 } },
    gitBashRoute(spec) {
      if (spec.sandboxPolicy?.mode !== 'danger-full-access') throw Object.assign(new Error('Git Bash policy unavailable; command not started'), { code: 'SANDBOX_UNAVAILABLE' })
      return { mode: 'danger-full-access', unconfined: false }
    },
    execute() { throw new Error('admission fixture must not spawn') },
  }
  const f = await toolFixture(t, { executor, jobs: { start(spec) { admitted.push(spec); return 'admitted-job' } } })
  const definition = f.definitions.get('bash')
  const schema = definition.output.schema.oneOf[0]
  assert.equal(schema.properties.sandbox.properties.mode.required, true)
  assert.equal(schema.properties.sandbox.properties.denied.required, true)
  for (const mode of ['read-only', 'workspace-write']) {
    const agent = { session: { header: { mode, cwd: 'D:/child-workspace' } } }
    for (const run_in_background of [false, true]) {
      await assert.rejects(() => definition.execute({ command: 'memory-only command', description: 'Reject unsafe admission', run_in_background }, { agent, signal: new AbortController().signal }),
        error => error.code === 'SANDBOX_UNAVAILABLE')
    }
  }
  assert.deepEqual(prepared, [], 'refusal precedes execution spec preparation')
  assert.deepEqual(admitted, [], 'including foreground promotion: no unsafe job is admitted')
  const agent = { session: { header: { mode: 'danger-full-access', cwd: 'D:/child-workspace' } } }
  const value = await definition.execute({ command: 'memory-only command', description: 'Admit explicit full access', run_in_background: true }, { agent, signal: new AbortController().signal })
  assert.equal(value.kind, 'background')
  assert.equal(value.sandbox.mode, 'danger-full-access')
  assert.match(definition.output.render({}, value)[0].text, /started background job admitted-job/)
  assert.equal(admitted.length, 1)
})


test('runtime: a registration failure is logged without aborting another companion refresh', () => {
  const listeners = [], cleanups = [], definitions = new Map(), logs = [];
  let enabled = false, fail = true;
  const ctx = { tools: {
    // dsh 0.2.2 made tools.view private; touching it would be the regression
    // this trap catches.
    get view() { throw new Error('private tools.view must not be read') },
    getAll: () => [...definitions.keys()].map(name => ({ name })),
    register(definition) {
      if (fail && definition.name === 'path') throw new Error('tool path is already registered in this scope');
      definitions.set(definition.name, definition);
      return () => definitions.delete(definition.name);
    },
  }, effect: callback => cleanups.push(callback()), on: (_event, callback) => listeners.push(callback) };
  for (const name of ['path', 'native']) registerExperimentalTool(ctx, () => ({ name }), () => enabled, { log: message => logs.push(message) });
  const update = value => { enabled = value; for (const listener of listeners) listener([['experimentalNative']]); };
  assert.doesNotThrow(() => update(true));
  assert.deepEqual([...definitions.keys()], ['native']);
  assert.ok(logs.some(line => line.includes('path registration failed')));
  update(false);fail = false;update(true);
  assert.deepEqual([...definitions.keys()], ['path', 'native']);
  for (const cleanup of cleanups.reverse()) cleanup();
  assert.equal(definitions.size, 0);
});

test('runtime: ownership inspection uses the public getAll listing', () => {
  const definitions = new Map();
  const logs = [];
  const ctx = { tools: {
    get view() { throw new Error('private tools.view must not be read') },
    getAll: () => [...definitions.values()].map(definition => ({ name: definition.name })),
    register(definition) {
      definitions.set(definition.name, definition);
      return () => definitions.delete(definition.name);
    },
  }, effect: () => {}, on: () => {} };
  registerExperimentalTool(ctx, () => ({ name: 'native' }), () => true, { log: message => logs.push(message) });
  assert.deepEqual([...definitions.keys()], ['native']);
  assert.ok(logs.some(line => line.includes('native registered')));
});

function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise })
  return { promise, resolve, reject }
}

function modernJobs(events, options = {}) {
  const entries = new Map()
  const state = { entries, hooks: undefined, next: 0 }
  state.registry = {
    start(spec) {
      const id = `modern-job-${++state.next}`
      events.push(['start', id, spec])
      if (options.beforeRun) options.beforeRun(spec, id)
      entries.set(id, { attached: spec.attached === true, spec })
      state.hooks = spec.run()
      if (options.afterRun) options.afterRun(spec, id)
      return id
    },
    async wait(id, timeoutMs, owner, signal) {
      events.push(['wait', id, timeoutMs, owner, signal !== undefined])
      return options.wait ? options.wait(id, timeoutMs, owner, signal, state) : { status: 'running' }
    },
    detach(id, owner) {
      events.push(['detach', id, owner])
      entries.get(id).attached = false
    },
    read(id, owner) {
      events.push(['read', id, owner])
      return { chunks: [{ channel: 'stdout', text: 'still running\n' }], lossy: false, job: { output: { spillPaths: [] } } }
    },
    remove(id, owner) {
      events.push(['remove', id, owner])
      entries.delete(id)
    },
    kill(id, owner, reason) {
      events.push(['kill', id, owner, reason])
      if (options.kill) options.kill(id, owner, reason, state)
    },
  }
  return state
}

test('alpha1: foreground bash is attached while waiting, then detaches and reads once on promotion', async t => {
  const events = []
  let visibleDuringWait
  const released = deferred()
  const launched = deferred()
  const state = modernJobs(events, { async wait(_id, _timeout, _owner, _signal, jobs) {
    await launched.promise
    await Promise.resolve()
    visibleDuringWait = [...jobs.entries.values()].filter(entry => entry.attached !== true).map(entry => entry.spec.label)
    return { status: 'running' }
  } })
  const proc = { status: 'running', sandbox: { mode: 'danger-full-access' }, done: released.promise,
    result: async () => { await released.promise; return { status: 'completed', exitCode: 0, signal: null } } }
  let launches = 0
  const executor = {
    resolve: request => ({ ...request, workdir: request.workdir ?? 'D:/workspace', timeoutMs: 10 }),
    async execute() { launches++; launched.resolve(); return proc },
  }
  const f = await toolFixture(t, { jobs: state.registry, executor })
  const call = f.definitions.get('bash').execute({ command: 'sleep 30', description: 'Start a promoted command' },
    { agent: { id: 'fixed-owner', session: { header: { mode: 'danger-full-access', cwd: 'D:/workspace' } } }, callId: 'call-1', rootCallId: 'root-1', signal: new AbortController().signal })
  while (state.hooks === undefined) await new Promise(resolve => setImmediate(resolve))
  const [id, record] = [...state.entries][0]
  assert.equal(record.spec.attached, true)
  assert.equal(record.spec.description, 'Start a promoted command')
  assert.deepEqual(record.spec.toolCall, { callId: 'call-1', rootCallId: 'root-1' })
  assert.equal(record.spec.owner, 'fixed-owner')
  assert.deepEqual(visibleDuringWait, [], 'attached preparation is absent from job_list')
  const value = await call
  assert.equal(value.kind, 'promoted')
  assert.equal(value.jobId, id)
  assert.equal(value.timeoutMs, 10)
  assert.match(value.output, /still running/)
  assert.equal(record.attached, false, 'detached job remains addressable and becomes visible')
  assert.equal(launches, 1)
  assert.deepEqual(events.filter(event => event[0] !== 'start').map(event => event[0]), ['wait', 'detach', 'read'])
  assert.equal(events.find(event => event[0] === 'wait')[4], true, 'wait receives the call signal')
  assert.equal(events.find(event => event[0] === 'detach')[2], 'fixed-owner')
  proc.status = 'completed'
  proc.exitCode = 0
  released.resolve()
  await state.hooks.done
})

test('alpha1: abort while attached kills, waits, then detaches a still-stopping job', async t => {
  const events = []
  const launched = deferred()
  const released = deferred()
  let waits = 0
  const state = modernJobs(events, {
    wait(_id, _timeout, _owner, signal) {
      waits++
      if (waits === 1) return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('wait aborted')), { once: true }))
      return { status: 'running' }
    },
    kill(_id, _owner, _reason, jobs) { jobs.hooks.cancel(_reason) },
  })
  const proc = { status: 'running', done: released.promise, kill() { events.push(['process-kill']) },
    result: async () => { await released.promise; return { status: 'killed', exitCode: null, signal: 'SIGKILL' } } }
  const executor = {
    resolve: request => ({ ...request, workdir: request.workdir ?? 'D:/workspace', timeoutMs: 10 }),
    async execute() { launched.resolve(); return proc },
  }
  const f = await toolFixture(t, { jobs: state.registry, executor })
  const control = new AbortController()
  const call = f.definitions.get('bash').execute({ command: 'sleep 30', description: 'Abort a foreground job' },
    { agent: { id: 'fixed-owner', session: { header: { cwd: 'D:/workspace' } } }, signal: control.signal })
  while (state.hooks === undefined) await new Promise(resolve => setImmediate(resolve))
  await launched.promise
  await new Promise(resolve => setImmediate(resolve))
  control.abort()
  await assert.rejects(call, error => error.code === 'ABORTED' && error.name === 'AbortError')
  const names = events.map(event => event[0])
  assert.deepEqual(names, ['start', 'wait', 'kill', 'process-kill', 'wait', 'detach'])
  assert.equal(events.find(event => event[0] === 'kill')[3], 'tool call aborted')
  assert.equal(events.find(event => event[0] === 'detach')[2], 'fixed-owner')
  proc.status = 'killed'
  proc.signal = 'SIGKILL'
  released.resolve()
  assert.equal((await state.hooks.done).status, 'killed')
})

test('alpha1: a synchronous admission refusal before run falls back once to foreground and warns', async t => {
  const events = []
  const state = modernJobs(events, { beforeRun(_spec, id) { events.push(['refused', id]); throw new Error('job admission refused') } })
  let launches = 0
  const executor = {
    resolve: request => ({ ...request, workdir: request.workdir ?? 'D:/workspace', timeoutMs: 10 }),
    async execute(spec) { launches++; return { result: async () => ({ exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: spec.timeoutMs,
      stdout: { text: 'fallback ran', truncated: false }, stderr: { text: '', truncated: false } }) } },
  }
  const logs = []
  const f = await toolFixture(t, { jobs: state.registry, executor, log: message => logs.push(message) })
  const value = await f.definitions.get('bash').execute({ command: 'echo fallback', description: 'Fall back after admission refusal' },
    { agent: { id: 'fixed-owner', session: { header: { cwd: 'D:/workspace' } } }, signal: new AbortController().signal })
  assert.equal(value.kind, 'foreground')
  assert.equal(value.stdout.text, 'fallback ran')
  assert.equal(launches, 1)
  assert.deepEqual(events.map(event => event[0]), ['start', 'refused'])
  assert.ok(logs.some(line => /job registration refused, running in foreground/.test(line)))
})

test('alpha1: an admission error after run started is never replayed', async t => {
  const events = []
  let launches = 0
  const state = modernJobs(events, { afterRun(_spec, id) { events.push(['uncertain', id]); throw new Error('admission failed after producer started') } })
  const executor = { sandboxMode: undefined, resolve: request => request,
    async execute() { launches++; return { result: async () => ({ exitCode: 0, stdout: { text: '' }, stderr: { text: '' } }) } } }
  const f = await toolFixture(t, { jobs: state.registry, executor })
  const call = f.definitions.get('bash').execute({ command: 'memory-only', description: 'Keep uncertain admission single-shot' },
    { agent: { session: { header: {} } }, signal: new AbortController().signal })
  await assert.rejects(call, /admission failed after producer started/)
  await state.hooks.done
  assert.equal(launches, 1)
  assert.equal(events.find(event => event[0] === 'start')[2].attached, true)
})

test('alpha1: omitted bash description stays renderable while malformed supplied descriptions fail validation', async t => {
  const f = await toolFixture(t)
  const definition = f.definitions.get('bash')
  assert.equal(Object.hasOwn(definition.presentCall({ command: 'echo ok' }), 'description'), false)
  assert.equal(Object.hasOwn(definition.presentCall({ command: 'echo ok', run_in_background: true }), 'content'), false)
  assert.deepEqual(definition.presentCall({ command: 'echo ok', description: 'Explain the command' }),
    { card: 'terminal', title: 'echo ok', description: 'Explain the command' })
  const value = await definition.execute({ command: 'echo ok' }, { signal: new AbortController().signal })
  assert.equal(value.kind, 'foreground')
  assert.equal(value.stdout.text, 'ok')
  for (const description of ['', '   \t', null, 7]) {
    await assert.rejects(() => definition.execute({ command: 'echo ok', description }, { signal: new AbortController().signal }), /invalid description: expected a non-empty string/)
  }
})

test('alpha1: official escalation command fields and parent policy token are forwarded', async t => {
  const policyRequests = []
  const approvals = []
  const sandboxModule = {
    ESCALATION_SCHEMA_FIELDS: { command: {
      sandbox_permissions: { type: 'string', description: 'Official permission description.' },
      justification: { type: 'string', description: 'Official justification description.' },
    } },
    sandboxPermissionsDescription: () => 'stale fallback description',
    validateEscalationArgs: () => {},
    approveEscalation: async (request, context) => { approvals.push({ request, context }); return 'danger-full-access' },
  }
  const executor = {
    sandboxMode: 'danger-full-access',
    resolve: request => ({ ...request, timeoutMs: 10 }),
    async execute(spec) { return { result: async () => ({ exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: 10,
      stdout: { text: 'approved', truncated: false }, stderr: { text: '', truncated: false }, sandbox: { mode: spec.sandboxPolicy.mode, denied: false } }) } },
  }
  const f = await toolFixture(t, { executor, sandboxModule, policy: { resolve(request) { policyRequests.push(request); return { mode: request.session.header.mode, workspaceRoot: request.session.header.cwd } } } })
  const definition = f.definitions.get('bash')
  assert.equal(definition.parameters.sandbox_permissions.description, 'Official permission description.')
  assert.equal(definition.parameters.justification.description, 'Official justification description.')
  assert.ok(definition.parameters.sandbox_permissions.enum.includes('danger-full-access'))
  const session = { header: { mode: 'read-only', cwd: 'D:/child-workspace' } }
  const signal = new AbortController().signal
  const value = await definition.execute({ command: 'echo approved', description: 'Request a wider mode', sandbox_permissions: 'danger-full-access', justification: 'This exact command needs the wider mode.' },
    { agent: { id: 'child', session }, parent: { token: 'parent-token' }, callId: 'call-7', signal })
  assert.equal(value.kind, 'foreground')
  assert.equal(value.sandbox.mode, 'danger-full-access')
  assert.deepEqual(policyRequests[0], { session, parent: 'parent-token' })
  assert.equal(approvals.length, 1)
  assert.equal(approvals[0].request.requestedMode, 'danger-full-access')
  assert.equal(approvals[0].context.callId, 'call-7')
  assert.equal(approvals[0].context.toolName, 'bash')
  await definition.execute({ command: 'echo plain', description: 'Use standing policy' }, { agent: { id: 'child', session }, signal })
  assert.equal(Object.hasOwn(policyRequests[1], 'parent'), false)
})
