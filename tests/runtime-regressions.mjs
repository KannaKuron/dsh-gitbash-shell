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

async function toolFixture(t, { jobs, executor, sandboxModule } = {}) {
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
    sandboxPolicy: { resolve: request => ({ mode: request.session?.header.mode ?? 'danger-full-access', workspaceRoot: request.session?.header.cwd ?? 'D:/workspace' }) },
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
  const module = createBashToolModule({ executor: executor ?? fallbackExecutor, toolsModule: { defineTool: (options) => options }, sandboxModule, log() {} })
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
  assert.equal(definition.parameters.description.required, true)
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
