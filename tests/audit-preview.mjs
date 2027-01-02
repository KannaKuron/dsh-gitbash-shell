import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Loader } from '@deepseek-ai/cordis-plugin-loader'
import { AgentPresetRegistry } from '@deepseek-ai/dsh-agent-preset-registry'
import * as sessionModule from '@deepseek-ai/dsh-session'
import * as pipeline from '@deepseek-ai/dsh-tools/pipeline'
import { spawnSync } from 'node:child_process'
import { Context } from '@deepseek-ai/cordis'
import { bindScopeParent, createScope } from '@deepseek-ai/dsh-scope'
import { listedTools } from '../src/tool-face.js'
import { ToolRuntime, defineTool } from '@deepseek-ai/dsh-tools'
import { LocalSubprocessRuntime } from '@deepseek-ai/dsh-subprocess-local'
import { LocalJobRegistry } from '@deepseek-ai/dsh-jobs-local'
import { mountDiagnostics, summarizeAgents } from '../src/diagnostics.js'
import { SandboxPwshExecutor } from '@deepseek-ai/dsh-pwsh-sandbox'
import * as shellEnv from '@deepseek-ai/dsh-shell-env'
import * as toolPwsh from '@deepseek-ai/dsh-tool-pwsh'
import * as plugin from '../src/index.js'
import { bashAdvice, captureContext, executeTool, nativeExecutor, ptcExecutor, SystemPrompt } from './host-runtime.mjs'

function simpleTool(name) {
  return defineTool({ name, description: 'Existing ' + name, parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] }, execute: () => name })
}

async function fixture(t, options = {}, routes, { foreignBash = false, presets = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'gitbash audit 中文 '))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = directory
  const root = new Context(), disposers = []
  const mount = async (mod, config, owner = root) => {
    const fiber = owner.plugin(mod, config); disposers.push(() => fiber.dispose()); await fiber
    // Plain handle: returning the thenable Fiber from async unwraps it on dsh 0.4.1-alpha.2 (#68).
    return { fiber, dispose: () => fiber.dispose() }
  }
  t.after(async () => {
    for (const dispose of disposers.reverse()) await dispose()
    if (previousHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previousHome
    rmSync(directory, { recursive: true, force: true })
  })
  const policy = { mode: 'danger-full-access', workspaceRoot: directory }
  for (const [name, value] of Object.entries({
    fs: { processPathFromHostPath: value => value },
    sandboxPolicy: { defaultMode: policy.mode, resolve: () => policy },
    sandbox: { confine() { throw Error('unexpected confinement') } },
    workingDirectory: { ensure: async () => directory },
    loader: { entries: () => [], internal: { import: name => import(name) } },
    agentPresets: { list: () => [] },
  })) disposers.push(root.provide(name, value))
  for (const mod of [SystemPrompt, ToolRuntime, nativeExecutor, LocalSubprocessRuntime, SandboxPwshExecutor, shellEnv]) await mount(mod)
  const standard = {}, chat = {}, active = new Map()
  const scoped = key => {
    const scope = createScope(root, key)
    disposers.push(() => scope.dispose())
    return scope.ctx
  }
  await mount(toolPwsh, undefined, presets ? scoped(standard) : root)
  if (presets) await mount({ inject: ['tools'], apply(ctx) { ctx.tools.register(simpleTool('web_fetch')) } }, undefined, scoped(chat))
  let jobsFiber, controllerFiber
  const attach = () => mount({ inject: ['jobs'], apply(ctx) { ctx.jobs.attachController('diagnostics-test') } })
  if (routes) {
    disposers.push(root.provide('webServer', { register(route) {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    } }))
    jobsFiber = await mount(LocalJobRegistry, { pumpPollMs: 5 })
    controllerFiber = await attach()
  }
  const tools = root.get('tools')
  const originalShell = root.reflect.store[root[Context.isolate].shell]
  const events = []
  const agent = { id: 'audit-agent', session: { id: 'audit-session', header: { id: 'audit-session' }, firstLiveSeq: 0,
    append(type, data) { events.push({ type, data }) } } }
  if (routes) disposers.push(root.provide('agents', { get: id => active.get(id), list: () => [] }))
  const parent = presets && bindScopeParent(agent, standard)
  agent.ctx = scoped(agent); active.set(agent.id, agent)
  const another = async id => {
    const next = { id, session: { id, header: { id }, firstLiveSeq: 0, append() {} } }
    if (presets) bindScopeParent(next, standard)
    next.ctx = scoped(next); active.set(id, next)
    await root.serial('agent/created', { agent: next })
    return next
  }
  const select = (id, revision = id === 'chat' ? chat : standard) => {
    parent.rebind(revision)
    root.emit('tools/change')
    root.emit('agent-preset/selected', agent.session.id, id)
  }
  if (foreignBash) await mount({ inject: ['tools'], apply(ctx) { ctx.tools.register(simpleTool('bash')) } }, undefined, agent.ctx)
  let signalReady
  const ready = new Promise(resolve => { signalReady = resolve })
  const observer = await mount(ctx => {
    ctx.on('tools/change', () => {
      if (listedTools(tools, agent).some(tool => tool.name === 'bash')) signalReady()
    })
  })
  const pluginFiber = await mount(plugin, { variantPresets: false, adoptSidebar: false, autoTerminalShell: false, ...options })
  await root.serial('agent/created', { agent })
  let timer
  try { if (!foreignBash) await Promise.race([ready, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('companion activation timeout')), 8000) })]) }
  finally { clearTimeout(timer); await observer.dispose() }
  const run = (name, args, signal = new AbortController().signal) => executeTool(tools, { agent, name, callId: name, arguments: args, signal })
  return { root, tools, agent, mount, run, directory, originalShell, policy, events, pluginFiber,
    another, select, jobsFiber, controllerFiber, attach }
}

const owned = ['bash']
const tick = () => new Promise(resolve => setImmediate(resolve))

// Exercise the synchronous selection broadcast, including the first running
// transition that records an already mounted composition on newer hosts.
for (const mode of ['record', 'switch', 'start-in-chat']) test(`preset registry first tool capture on ${mode}`, async t => {
  const root = new Context(), off = [], agents = new Map()
  const directory = mkdtempSync(join(tmpdir(), 'preset-capture-'))
  t.after(async () => {
    for (const close of off.reverse()) await close()
    rmSync(directory, { recursive: true, force: true })
  })
  const mount = async (module, config, parent = root) => {
    const fiber = parent.plugin(module, config)
    off.push(() => fiber.dispose())
    await fiber
    return { fiber, dispose: () => fiber.dispose() }
  }
  const scope = key => {
    const s = createScope(root, key)
    off.push(() => s.dispose())
    return s.ctx
  }
  const policy = { mode: 'danger-full-access', workspaceRoot: directory }
  for (const [key, service] of Object.entries({
    fs: { processPathFromHostPath: v => v },
    sandboxPolicy: { defaultMode: policy.mode, resolve: () => policy },
    sandbox: { confine() { throw Error('unexpected confinement') } },
    workingDirectory: { ensure: async () => directory },
    agents: { list: () => [...agents.values()], get: id => agents.get(id), turnBoundaryOf: () => ({ openTurnStartSeq: null, lastTurn: 0 }) },
  })) off.push(root.provide(key, service))
  await mount(Loader, { baseUrl: pathToFileURL(join(process.env.DSH_PREVIEW_HOST_DIR, 'package.json')).href })
  await mount(SystemPrompt)
  if (!root.get('sessionProjections')) await mount((await import('@deepseek-ai/dsh-session-projection')).SessionProjectionRegistry)
  await mount(sessionModule.SessionStore ?? (await import('@deepseek-ai/dsh-session-store')).SessionStore)
  for (const mod of [ToolRuntime, nativeExecutor, LocalSubprocessRuntime, SandboxPwshExecutor, shellEnv]) await mount(mod)
  await mount(AgentPresetRegistry, { default: 'standard' })
  const registry = root.get('agentPresets'), tools = root.get('tools'), sessions = root.get('sessions')
  for (const id of ['standard', 'chat']) {
    off.push(await registry.register({ id, plugins: [] }))
    const lease = await registry.acquireScope(id)
    off.push(() => lease[Symbol.asyncDispose]())
    const chat = { inject: ['tools'], apply(ctx) { ctx.tools.register(simpleTool('web_fetch')) } }
    await mount(id === 'standard' ? toolPwsh : chat, undefined, scope(lease.key))
  }
  const loader = root.get('loader')
  loader.builtins['gitbash-test'] = plugin
  off.push(() => loader.root.stop())
  await loader.root.update([{ name: 'cordis:gitbash-test', id: 'gitbash-test',
     config: { variantPresets: false, adoptSidebar: false, autoTerminalShell: false } }])
  await loader.await()
  const initialPreset = mode === 'start-in-chat' ? 'chat' : 'standard'
  const meta = { cwd: directory, ...(mode !== 'record' && { agentPreset: initialPreset }) }
  let session
  if (sessionModule.SessionStore) session = sessions.prepare('first', { meta })
  else {
    const { ArraySessionData } = await import('@deepseek-ai/dsh-session-data')
    const header = sessionModule.buildSessionHeader('first', meta)
    session = sessions.prepare(new ArraySessionData({ header, inheritedEventCount: 0, events: [] }, root.get('sessionData')), { mode: 'create' })
  }
  off.push(sessions.enter(session))
  sessions.announce(session)
  const agent = { id: session.id, session }
  agent.ctx = scope(agent)
  agents.set(agent.id, agent)
  await registry.mount(agent.ctx, initialPreset)
  await root.serial('agent/created', { agent })
  off.push(() => root.serial('agent/disposed', { agent }))
  const initial = owned.map(name => tools.get(name, agent))
  assert.ok(initial.every(tool => Boolean(tool) === (initialPreset === 'standard')))
  const events = []
  off.push(root.on('agent-preset/selected', (id, preset) => events.push([id, preset])))
  if (mode !== 'record') {
    if (mode === 'switch') await registry.select(agent, 'chat')
    assert.deepEqual(listedTools(tools, agent).map(tool => tool.name), ['web_fetch'])
    await registry.select(agent, 'standard')
  }
  root.emit('agent/status', { agent, status: 'running' })
  session.append('turn/start', { turn: 1 })
  // No asynchronous import or tick before reading the first step.
  const step = pipeline.ToolStep?.capture(tools, agent)
  const names = rows => rows.map(row => row.name).sort()
  assert.deepEqual(names(step?.declarations ?? listedTools(tools, agent)), owned)
  assert.deepEqual(events.at(-1), [agent.id, 'standard'])
  if (mode === 'record') owned.forEach((name, i) => assert.equal(tools.get(name, agent), initial[i]))
  const context = step ? { agent, scope: agent, toolStep: step } : await captureContext(tools, agent)
  const prompt = await root.get('systemPrompt').assemble(context)
  context.toolSet?.dispose()
  assert.deepEqual(names(prompt.tools), owned)
  const result = await executeTool(tools, { agent, name: 'bash', callId: mode, signal: new AbortController().signal,
    arguments: { description: 'Check first step', command: 'printf PRESET_OK' } })
  assert.equal(result.isError, false, result.content[0].text)
  assert.match(result.content[0].text, /PRESET_OK/)
})

for (const jobs of [false, true]) test(`P2-05 Standard to Chat to Standard withdraws only the selected session before first assembly (Jobs: ${jobs})`, async t => {
  const f = await fixture(t, {}, jobs ? new Map() : undefined, { presets: true })
  const other = await f.another('unchanged')
  const definitions = agent => owned.map(name => f.tools.get(name, agent))
  const untouched = definitions(other)
  assert.ok(untouched.every(Boolean))
  const prior = definitions(f.agent)
  f.root.emit('tools/change')
  f.root.emit('agent-preset/selected', 'unrelated', 'chat')
  definitions(f.agent).forEach((value, i) => assert.equal(value, prior[i]))
  f.select('chat')
  assert.deepEqual(definitions(f.agent).map(Boolean), owned.map(() => false), 'withdraw before returning from the broadcast')
  const ctx = await captureContext(f.tools, f.agent)
  const first = await f.root.get('systemPrompt').assemble(ctx)
  ctx.toolSet?.dispose()
  assert.deepEqual(first.tools.map(t => t.name), ['web_fetch'])
  assert.equal((await f.run('web_fetch', {})).value, 'web_fetch')
  assert.deepEqual(definitions(f.agent), owned.map(() => undefined))
  assert.equal((await f.run('bash', { command: 'printf test', description: 'Check absence' })).isError, true)
  f.select('standard'); f.select('chat'); f.select('standard')
  assert.ok(definitions(f.agent).every(Boolean), 'immediately available before the next tick')
  assert.equal(f.tools.get('pwsh', f.agent), undefined)
  const args = [
    { command: 'printf old', description: 'Check old bash' },
  ]
  for (const [i, old] of prior.entries()) await assert.rejects(async () => old.execute(args[i], { agent: f.agent }), /withdrawn|disposed/)
  await tick()
  const rows = listedTools(f.tools, f.agent)
  for (const name of owned) assert.equal(rows.filter(t => t.name === name).length, 1, name)
  assert.equal(f.tools.get('pwsh', f.agent), undefined)
  assert.equal(f.root.reflect.store[f.root[Context.isolate].shell], f.originalShell)
  definitions(other).forEach((value, i) => assert.equal(value, untouched[i]))
  f.select('chat'); f.select('standard')
  await f.root.serial('agent/disposed', { agent: f.agent })
  await tick()
  assert.deepEqual(definitions(f.agent), owned.map(() => undefined))
  assert.ok(f.tools.get('pwsh', f.agent))
  definitions(other).forEach((value, i) => assert.equal(value, untouched[i]))
})

test('preset selection checks the bound revision and leaves foreign tools alone', async t => {
  const f = await fixture(t, { pwshTool: true }, undefined, { presets: true })
  const prior = f.tools.get('bash', f.agent)
  f.select('standard')
  assert.equal(f.tools.get('bash', f.agent), prior)
  const revision = {}
  const scope = createScope(f.root, revision)
  t.after(() => scope.dispose())
  await f.mount(toolPwsh, undefined, scope.ctx)
  await f.mount({ inject: ['tools'], apply(ctx) { ctx.tools.register(simpleTool('foreign_tool')) } }, undefined, scope.ctx)
  const pinnedStep = pipeline.ToolStep?.capture(f.tools, f.agent)
  f.select('standard', revision)
  const next = f.tools.get('bash', f.agent)
  assert.ok(next, 'bash stays on the face across a compatible revision change')
  assert.equal(next, prior, 'bash definition object is kept across a revision change that keeps the bash face (#68)')
  assert.ok(f.tools.get('pwsh', f.agent))
  assert.equal((await f.run('foreign_tool', {})).value, 'foreign_tool')
  {
    const batch = await f.tools.execute({
      agent: f.agent, toolStep: pinnedStep, signal: new AbortController().signal,
      calls: [{ type: 'tool_use', id: 'revision-pinned-bash', name: 'bash', arguments: JSON.stringify({ command: 'printf REVISION_PINNED_OK', description: 'Run pinned bash after revision change' }) }],
    })
    const result = batch.results[0].result
    assert.equal(result.isError, false, JSON.stringify(result))
    assert.match(result.content.map(block => block.text ?? '').join(''), /REVISION_PINNED_OK/)
  }
  await tick()
  assert.equal(f.tools.get('bash', f.agent), next)
  assert.equal((await f.run('foreign_tool', {})).value, 'foreign_tool')
})

test('preset selection withdraws a failed bash mount while preserving the guard setting', async t => {
  const f = await fixture(t, { experimentalNative: false }, new Map(), { presets: true })
  f.select('chat')
  const original = f.agent.ctx
  f.agent.ctx = { get: key => original.get(key), plugin() { throw Error('test mount failed') } }
  f.select('standard')
  assert.deepEqual(listedTools(f.tools, f.agent).map(t => t.name), ['bash'])
  const saved = f.tools.get('bash', f.agent)
  await assert.rejects(saved.execute({ command: 'printf never', description: 'Test withdrawal' }, { agent: f.agent }), /withdrawn|mount failed/)
  f.agent.ctx = original
  assert.deepEqual(listedTools(f.tools, f.agent).map(t => t.name), ['pwsh'])
})

function getReport(route, method = 'GET', remoteAddress = '127.0.0.1') {
  const response = {}
  route.handler({ method, socket: { remoteAddress }, headers: {} }, {
    writeHead(code, headers) { response.code = code; response.headers = headers },
    end(body) { response.data = JSON.parse(body) },
  })
  assert.equal(response.headers['cache-control'], 'no-store')
  return response
}

test('diagnostics: scoped registrations, actual root, Jobs, permissions and route disposal', { timeout: 20000 }, async t => {
  const routes = new Map()
  const f = await fixture(t, {}, routes)
  const path = '/dsh-gitbash-shell/api/diagnostics'
  const route = routes.get(path)
  assert.equal(route?.kind, 'exact')
  assert.equal(getReport(route, 'GET', '192.0.2.1').code, 403)
  assert.equal(getReport(route, 'POST').code, 405)
  const report = () => {
    const result = getReport(route)
    assert.equal(result.code, 200)
    assert.doesNotMatch(JSON.stringify(result.data), /secret|gitbash audit|audit-agent|audit-session|process\.stdout|TEMP|\.exe|[A-Z]:[\\/]/i)
    return result.data
  }
  if (!f.tools.getAll) assert.equal(report().visible.bash, null)
  // Emulate just the public request header normally committed by the agent
  // loop, using actual declarations assembled by the installed host.
  const commitHeader = async label => {
    const [step] = await promptSteps(f, label)
    f.agent.session.requestHeader = () => ({ tools: step.tools, model: 'secret' })
  }
  await commitHeader('diagnostics-bash')
  const native = report()
  assert.equal(native.agents, 1)
  assert.equal(native.node, process.versions.node)
  assert.match(native.version, /^\d+\.\d+\.\d+$/)
  assert.equal(native.bashAvailable, true)
  assert.equal(native.policy, 'danger-full-access')
   assert.deepEqual(native.registered, { bash: 1 })
  assert.deepEqual(native.visible, { bash: 1, pwsh: 0 })
  assert.equal(native.ptc, 0)
  assert.deepEqual(native.jobs, { running: 0, finished: 0 })
  const started = await f.run('bash', { description: 'Run secret fixture', command: 'printf secret; exit 7', run_in_background: true })
  assert.equal(started.isError, false, JSON.stringify(started))
  const jobs = f.root.get('jobs')
  const id = started.value.jobId
  assert.equal((await jobs.wait(id, 8000, f.agent.id)).status, 'completed')
  const finished = report()
  assert.deepEqual(finished.jobs, { running: 0, finished: 1 })
  assert.match(jobs.read(id, f.agent.id).job.detail, /exit code: 7/)
  f.policy.mode = 'read-only'
  assert.equal(report().policy, 'read-only')
  t.after(f.agent.ctx.provide('ptcRuntime', { language: 'typescript', executionInstructions: 'test', resolve: s => s, run: async () => ({ logs: [], value: null }) }))
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  await commitHeader('diagnostics-ptc')
  const ptc = report()
  assert.deepEqual(ptc.registered, native.registered)
  assert.equal(ptc.ptc, 1)
   assert.deepEqual(ptc.visible, { bash: 0, pwsh: 0 })
  await f.pluginFiber.dispose()
  assert.equal(routes.has(path), false)
})

test('diagnostics: unobservable capabilities stay unknown; sensitive fields and exceptions never cross the route', () => {
  let route
  const ctx = { inject(_keys, callback) { callback({ webServer: { register(r) { route = r } }, effect: run => run() }) } }
  const summary = summarizeAgents(new Map([[{ ctx: { get() { throw Error('secret') } } }, {}]]))
  assert.equal(summary.visible, null); assert.equal(summary.ptc, null); assert.equal(summary.policy, null)
  mountDiagnostics(ctx, {
    readBashResolution() { throw Error('secret') },
    readAgents: () => ({ ...summary, policy: 'secret', agents: -1, jobs: { running: 'secret', id: 'secret' } }),
  })
  const { data } = getReport(route)
  assert.equal(data.bashAvailable, null)
  assert.equal(data.agents, null); assert.equal(data.policy, null); assert.equal(data.jobs.running, null)
  assert.doesNotMatch(JSON.stringify(data), /secret|command/)
})

// Both real defineTool implementations validate args before entering presentResult.
const call = { description: 'Inspect command result', command: 'printf example' }
test('bash presentation: only projected exit facts can remove a plugin marker', async t => {
  const f = await fixture(t)
  const bash = f.tools.get('bash', f.agent)
  const result = { kind: 'foreground', cwd: f.directory, exitCode: 0, signal: null, timedOut: false, timeoutMs: 20, aborted: false,
    stdout: { text: '', truncated: false }, stderr: { text: '', truncated: false } }
  function project(value, args = call) {
    const content = bash.output.render(args, value)
    const meta = bash.output.presentationMeta(args, value)
    assert.equal(meta.cwd, f.directory)
    assert.ok(!('stdout' in meta || 'stderr' in meta || 'output' in meta))
    return { text: content[0].text, meta, card: bash.presentResult(args, { content, meta, isError: false }) }
  }
  for (const ending of ['', '\n']) for (const marker of ['[exit code: 7]', '[killed by signal: SIGTERM]']) {
    const text = 'example\n' + marker + ending
    const value = { ...result, stdout: { text, truncated: false } }
    const p = project(value)
    assert.equal(p.card.exitCode, 0)
    assert.equal(p.card.output, text)
    assert.ok(p.text.startsWith(text))
    assert.match(p.text.trimEnd(), /\[exit code: 0\]$/)
    const failure = project({ ...value, exitCode: 7 })
    assert.equal(failure.card.exitCode, 7)
    assert.equal(failure.card.output, text)
    assert.match(failure.text, /\[exit code: 7\]$/)
  }
  const signal = project({ ...result, signal: 'SIGTERM', exitCode: null })
  assert.equal(signal.card.signal, 'SIGTERM')
  assert.equal(signal.card.exitCode, undefined)
  for (const extra of [{ timedOut: true }, { stopped: 'user' }, { aborted: true }, { sandbox: { denied: true, mode: 'read-only' } }]) {
    const { card, text } = project({ ...result, ...extra })
    assert.equal(card.card, 'generic')
    assert.match(text, /timed out|stopped|aborted|denied/)
  }
  assert.match(project({ ...result, stdout: { text: 'tail', truncated: true, spillPath: 'C:/saved' } }).card.output, /truncated.*saved/)
  for (const meta of [undefined, { cwd: f.directory }, { kind: 'foreground' }]) {
    const raw = 'example\n[exit code: 7]'
    const old = bash.presentResult(call, { content: [{ type: 'text', text: raw }], meta, isError: false })
    assert.equal(old.card, 'generic')
    assert.ok(old.content[0].text.includes(raw))
  }
})

test('bash presentation: promoted and background jobs have no final exit code', async t => {
  const f = await fixture(t)
  const bash = f.tools.get('bash', f.agent)
  for (const kind of ['promoted', 'background']) {
    const value = { kind, cwd: f.directory, jobId: 'job-123', timeoutMs: 1, output: 'partial' }
    const content = bash.output.render(call, value)
    const meta = bash.output.presentationMeta(call, value)
    const card = bash.presentResult(call, { content, meta, isError: false })
    assert.equal(card.exitCode, undefined)
    assert.equal(meta.jobId, value.jobId)
    assert.equal(meta.kind, kind)
    assert.equal(card.card, 'generic')
    assert.match(card.content[0].text, /job-123/)
    assert.match(card.content[0].text, /job_output/)
    assert.doesNotMatch(content[0].text, /exit code/)
  }
})

async function promptSteps(f, label) {
  const service = f.root.get('systemPrompt')
  const assemble = async () => {
    const ctx = await captureContext(f.tools, f.agent)
    try {
      const first = await service.assemble(ctx)
      const second = service.refreshContext(first, ctx)
      return [first, second, service.refreshContext(second, ctx)]
    } finally { ctx.toolSet?.dispose() }
  }
  const steps = await assemble()
  assert.deepEqual((await assemble())[0].tools, steps[0].tools)
  const chars = rows => rows.reduce((n, row) => n + row.text.length, 0)
  const { tools, sections } = steps[0]
  const measurement = { label, declarations: tools.map(t => [t.name, t.description.length, JSON.stringify(t.parameters).length]),
    system: chars(sections.filter(s => s.name !== 'tools:sdk')), sdk: chars(sections.filter(s => s.name === 'tools:sdk')),
    context: steps.map(step => chars(step.contexts)) }
  tlog(measurement)
  return steps
}
function tlog(measurement) { console.log('PROMPT_MEASURE', JSON.stringify(measurement)) }
