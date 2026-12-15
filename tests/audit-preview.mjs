import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
import { NodePtcRuntime } from '@deepseek-ai/dsh-ptc-runtime-node'
import { SandboxPwshExecutor } from '@deepseek-ai/dsh-pwsh-sandbox'
import * as shellEnv from '@deepseek-ai/dsh-shell-env'
import * as toolPwsh from '@deepseek-ai/dsh-tool-pwsh'
import * as plugin from '../src/index.js'
import { registerExperimentalTool } from '../src/experimental-tools.js'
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
    const fiber = owner.plugin(mod, config); disposers.push(() => fiber.dispose()); await fiber; return fiber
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
      if (listedTools(tools, agent).some(tool => tool.name === 'gitbash_native')) signalReady()
    })
  })
  const pluginFiber = await mount(plugin, { variantPresets: false, adoptSidebar: false, autoTerminalShell: false, fastctxTools: false, ...options })
  await root.serial('agent/created', { agent })
  let timer
  try { if (!foreignBash && options.experimentalNative !== false) await Promise.race([ready, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('companion activation timeout')), 8000) })]) }
  finally { clearTimeout(timer); await observer.dispose() }
  const run = (name, args, signal = new AbortController().signal) => executeTool(tools, { agent, name, callId: name, arguments: args, signal })
  return { root, tools, agent, mount, run, directory, originalShell, policy, events, pluginFiber,
    another, select, jobsFiber, controllerFiber, attach }
}

const owned = ['bash', 'gitbash_native', 'gitbash_to_native_path']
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
    config: { variantPresets: false, adoptSidebar: false, autoTerminalShell: false, fastctxTools: false } }])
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
  if (pipeline.ToolStep) assert.deepEqual(events.at(-1), [agent.id, 'standard'])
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
  assert.deepEqual(definitions(f.agent).map(Boolean), [false, false, false], 'withdraw before returning from the broadcast')
  const ctx = await captureContext(f.tools, f.agent)
  const first = await f.root.get('systemPrompt').assemble(ctx)
  ctx.toolSet?.dispose()
  assert.deepEqual(first.tools.map(t => t.name), ['web_fetch'])
  assert.equal((await f.run('web_fetch', {})).value, 'web_fetch')
  assert.deepEqual(definitions(f.agent), [undefined, undefined, undefined])
  assert.equal((await f.run('bash', { command: 'printf test', description: 'Check absence' })).isError, true)
  f.select('standard'); f.select('chat'); f.select('standard')
  assert.ok(definitions(f.agent).every(Boolean), 'immediately available before the next tick')
  assert.equal(f.tools.get('pwsh', f.agent), undefined)
  const args = [
    { command: 'printf old', description: 'Check old bash' },
    { description: 'Check old native', executable: { kind: 'path', value: process.execPath }, argv: [], entrypoint: 'interpreter' },
    { msys_path: '/d/old' },
  ]
  for (const [i, old] of prior.entries()) await assert.rejects(async () => old.execute(args[i], { agent: f.agent }), /withdrawn|disposed/)
  assert.equal((await f.run('gitbash_to_native_path', { msys_path: '/d/first' })).value.native_path, 'D:/first')
  await tick()
  const rows = listedTools(f.tools, f.agent)
  for (const name of owned) assert.equal(rows.filter(t => t.name === name).length, 1, name)
  assert.equal(f.tools.get('pwsh', f.agent), undefined)
  assert.equal((await f.run('gitbash_to_native_path', { msys_path: '/d/check' })).value.native_path, 'D:/check')
  assert.equal(f.root.reflect.store[f.root[Context.isolate].shell], f.originalShell)
  definitions(other).forEach((value, i) => assert.equal(value, untouched[i]))
  f.select('chat'); f.select('standard')
  await f.root.serial('agent/disposed', { agent: f.agent })
  await tick()
  assert.deepEqual(definitions(f.agent), [undefined, undefined, undefined])
  assert.ok(f.tools.get('pwsh', f.agent))
  definitions(other).forEach((value, i) => assert.equal(value, untouched[i]))
})

test('preset selection checks the bound revision and leaves foreign tools alone', async t => {
  const f = await fixture(t, { pathTool: false, pwshTool: true }, undefined, { presets: true })
  const prior = f.tools.get('bash', f.agent)
  f.select('standard')
  assert.equal(f.tools.get('bash', f.agent), prior)
  const revision = {}
  const scope = createScope(f.root, revision)
  t.after(() => scope.dispose())
  await f.mount(toolPwsh, undefined, scope.ctx)
  await f.mount({ inject: ['tools'], apply(ctx) { ctx.tools.register(simpleTool('gitbash_native')) } }, undefined, scope.ctx)
  f.select('standard', revision)
  const next = f.tools.get('bash', f.agent)
  assert.ok(next && next !== prior)
  assert.ok(f.tools.get('pwsh', f.agent))
  assert.equal(f.tools.get('gitbash_to_native_path', f.agent), undefined)
  assert.equal((await f.run('gitbash_native', {})).value, 'gitbash_native')
  await tick()
  assert.equal(f.tools.get('bash', f.agent), next)
  assert.equal((await f.run('gitbash_native', {})).value, 'gitbash_native')
})

test('preset selection honors the native switch and withdraws a failed bash mount', async t => {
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

test('P2-06 eager native keeps its definition and submits once to the current Jobs service', { timeout: 20000 }, async t => {
  const f = await fixture(t, {}, new Map())
  const before = f.tools.get('gitbash_native', f.agent)
  const sentinel = join(f.directory, 'runs.txt')
  const start = (agent, marker) => executeTool(f.tools, { agent, name: 'gitbash_native', callId: marker, signal: new AbortController().signal,
    arguments: { description: 'Check current Jobs owner', run_in_background: true, entrypoint: 'interpreter',
      executable: { kind: 'path', value: process.execPath }, argv: ['-e', `require('node:fs').appendFileSync(${JSON.stringify(sentinel)},'${marker}');process.stdout.write('${marker}')`].map(value => ({ kind: 'literal', value })) } })
  const verify = async (jobs, agent, marker) => {
    const result = await start(agent, marker)
    assert.equal(result.isError, false, result.content[0].text)
    const id = result.value.jobId
    assert.ok(jobs.list(agent.id).some(job => job.id === id))
    assert.equal((await jobs.wait(id, 5000, agent.id)).status, 'completed')
    assert.equal(jobs.read(id, agent.id).chunks.map(c => c.text).join(''), marker)
  }
  const a = f.root.get('jobs')
  await verify(a, f.agent, 'A')
  await f.controllerFiber.dispose()
  await f.jobsFiber.dispose()
  const missing = await start(f.agent, 'X')
  assert.equal(missing.isError, true); assert.match(missing.error.message, /background jobs unavailable/i)
  const service = await f.mount(LocalJobRegistry, { pumpPollMs: 5 })
  const b = f.root.get('jobs')
  assert.notEqual(a, b)
  const blocked = await start(f.agent, 'Y')
  assert.equal(blocked.isError, true); assert.match(blocked.error.message, /no job controller/i)
  const one = await f.attach(), two = await f.attach()
  await one.dispose()
  assert.equal(f.tools.get('gitbash_native', f.agent), before)
  await verify(b, f.agent, 'B')
  const next = await f.another('after-reload')
  await verify(b, next, 'C')
  assert.equal(a.list(f.agent.id).length, 0)
  assert.equal(b.list(f.agent.id).length, 1)
  await two.dispose()
  assert.equal((await start(f.agent, 'Z')).isError, true)
  await service.dispose()
  assert.equal(readFileSync(sentinel, 'utf8'), 'ABC')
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

test('diagnostics: scoped registrations, actual root, Jobs, permissions, quota and route disposal', { timeout: 20000 }, async t => {
  const routes = new Map()
  const f = await fixture(t, { nativeQuotaMiB: 0, nativeRetentionHours: 72 }, routes)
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
  await commitHeader('diagnostics-native')
  const native = report()
  assert.equal(native.agents, 1)
  assert.equal(native.node, process.versions.node)
  assert.match(native.version, /^\d+\.\d+\.\d+$/)
  assert.equal(native.bashAvailable, true)
  assert.equal(native.policy, 'danger-full-access')
  assert.deepEqual(native.registered, { bash: 1, gitbash_native: 1, gitbash_to_native_path: 1 })
  assert.deepEqual(native.visible, { ...native.registered, pwsh: 0 })
  assert.equal(native.ptc, 0)
  assert.deepEqual(native.jobs, { running: 0, finished: 0 })
  assert.equal(native.storage.quotaBytes, 0)
  assert.equal(native.storage.retentionHours, 72)
  const sentinel = { description: 'Run secret fixture', entrypoint: 'interpreter', executable: { kind: 'path', value: process.execPath },
    argv: ['-e', 'process.stdout.write("secret");process.exitCode=7'].map(value => ({ kind: 'literal', value })),
    stdoutEncoding: 'raw', run_in_background: true }
  const started = await f.run('gitbash_native', sentinel)
  assert.equal(started.isError, false, JSON.stringify(started))
  const jobs = f.root.get('jobs')
  const id = started.value.jobId
  assert.equal((await jobs.wait(id, 8000, f.agent.id)).status, 'completed')
  const finished = report()
  assert.deepEqual(finished.jobs, { running: 0, finished: 1 })
  assert.equal(finished.storage.limited, 1)
  assert.equal(finished.storage.storedBytes, 0)
  assert.equal(finished.storage.protected, 0)
  assert.match(jobs.read(id, f.agent.id).job.detail, /exit code: 7.*raw file limit reached.*unavailable/)
  f.policy.mode = 'read-only'
  assert.equal(report().policy, 'read-only')
  t.after(f.agent.ctx.provide('ptcRuntime', { language: 'typescript', executionInstructions: 'test', resolve: s => s, run: async () => ({ logs: [], value: null }) }))
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  await commitHeader('diagnostics-ptc')
  const ptc = report()
  assert.deepEqual(ptc.registered, native.registered)
  assert.equal(ptc.ptc, 1)
  assert.deepEqual(ptc.visible, { bash: 0, gitbash_native: 0, gitbash_to_native_path: 0, pwsh: 0 })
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
    readStorage: () => ({ storedBytes: 4, command: 'secret', protected: 'secret' }),
  })
  const { data } = getReport(route)
  assert.equal(data.bashAvailable, null)
  assert.equal(data.storage.storedBytes, 4); assert.equal(data.storage.protected, null)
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

test('program settings: resolved legacy defaults, opt-out, overrides and cold reload', () => {
  for (const [row, expectedMode, expectedTemp] of [
    [{}, 'strict', true], [{ codePaths: true }, 'strict', true], [{ codePaths: false }, 'strict', false],
    [{ codePaths: false, programPathMode: 'legacy' }, 'legacy', false],
    [{ codePaths: false, programTemp: true }, 'strict', true],
    [{ codePaths: true, programPathMode: 'legacy', programTemp: false }, 'legacy', false],
    [{ programPathMode: 'other' }, 'strict', true],
  ]) {
    for (const input of [row, JSON.parse(JSON.stringify(row))]) {
      const config = plugin.Config({ ...input })
      assert.equal(plugin.valueOf(config.codePaths), row.codePaths !== false)
      assert.equal(plugin.valueOf(config.programTemp), row.programTemp)
      const dialect = plugin.makeLiveReader(null, config).dialect()
      assert.deepEqual([dialect.programPathMode, dialect.programTemp], [expectedMode, expectedTemp])
      const code = 'const route = "/c/orders"'
      const result = plugin.translateDispatch({ name: 'run_code', arguments: { code } }, dialect, { tmpDir: 'D:/t' }, 'typescript')
      assert.equal(result.code, (expectedTemp ? plugin.programPrelude({ tmpDir: 'D:/t' }) : '') +
        (expectedMode === 'legacy' ? 'const route = "C:/orders"' : code))
    }
  }
  const row = { programPathMode: 'strict', codePaths: false }
  const live = plugin.makeLiveReader(null, Object.fromEntries(['programPathMode', 'codePaths', 'programTemp'].map(key => [key, { get: () => row[key] }])))
  assert.equal(live.dialect().programTemp, false)
  Object.assign(row, { programPathMode: 'legacy', programTemp: true })
  assert.equal(live.dialect().programPathMode, 'legacy')
  assert.equal(live.dialect().programTemp, true)
})

for (const mode of ['strict', 'legacy', 'off']) test(`P2-03 existing bash: ${mode} TypeScript guidance survives two refreshes`, async t => {
  const f = await fixture(t, { posixPaths: mode !== 'off', programPathMode: mode === 'legacy' ? 'legacy' : 'strict', programTemp: false }, undefined, { foreignBash: true })
  assert.equal(f.tools.get('bash', f.agent).description, 'Existing bash')
  assert.equal(f.tools.get('gitbash_native', f.agent), undefined)
  const programs = []
  t.after(f.agent.ctx.provide('ptcRuntime', { language: 'typescript', executionInstructions: 'Test', resolve: s => s,
    run: async spec => { programs.push(spec.program); return { output: [], logs: [], value: null } } }))
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  const steps = await promptSteps(f, 'existing-' + mode)
  const code = 'const route="/c/orders"'
  const result = await f.run('run_code', { code, description: 'Check route preservation' })
  assert.equal(result.isError, false, JSON.stringify(result))
  assert.deepEqual(programs, [mode === 'legacy' ? 'const route="C:/orders"' : code])
  const texts = steps.map(step => [...step.sections, ...step.contexts].map(r => r.text).join('\n'))
  assert.deepEqual(texts.map(s => (s.match(/In a run_code program/g) ?? []).length), Array(3).fill(mode === 'off' ? 0 : 1))
  if (mode === 'legacy') for (const text of texts) assert.match(text, /Legacy.*routes or search data/)
})

test('P2-04 only admitted tools are recommended once per step and per agent', async t => {
  const f = await fixture(t)
  const service = f.root.get('systemPrompt')
  let enabled = false
  const register = () => f.mount({ inject: ['tools'], apply(ctx) {
    for (const name of ['grep', 'terminal_open']) ctx.tools.register(simpleTool(name), { when: () => enabled })
  } }, undefined, f.agent.ctx)
  if (!f.tools.getAll) await register()
  const early = await captureContext(f.tools, f.agent)
  if (f.tools.getAll) await register()
  const check = async (ctx, visible) => {
    const prompt = await service.assemble(ctx)
    for (const name of ['grep', 'terminal_open']) assert.equal(prompt.tools.some(row => row.name === name), visible)
    const refreshed = service.refreshContext(prompt, ctx)
    for (const step of [prompt, refreshed, service.refreshContext(refreshed, ctx)]) {
      const text = bashAdvice(step)
      for (const pattern of [/Use grep for ordinary/g, /use terminal_open/g]) assert.equal((text.match(pattern) ?? []).length, Number(visible), pattern.source)
    }
    ctx.toolSet?.dispose()
  }
  await check(early, false)
  enabled = true
  await check(await captureContext(f.tools, f.agent), true)
  const other = { id: 'isolated', session: { id: 'isolated', header: { id: 'isolated' } } }
  const scope = createScope(f.root, other); other.ctx = scope.ctx
  t.after(() => scope.dispose())
  await f.root.serial('agent/created', { agent: other })
  await check(await captureContext(f.tools, other), false)
  assert.doesNotMatch(f.tools.get('bash', f.agent).description, /Use grep for ordinary|use terminal_open/)
})

test('program settings: Legacy warns after refresh even with TEMP disabled', async t => {
  const f = await fixture(t, { programPathMode: 'legacy', programTemp: false })
  t.after(f.agent.ctx.provide('ptcRuntime', { language: 'typescript', executionInstructions: 'test', resolve: s => s, run: async () => ({ logs: [], value: null }) }))
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  for (const step of await promptSteps(f, 'legacy')) {
    const text = step.sections.find(row => row.name === 'gitbash-shell:program-routing').text
    assert.match(text, /Legacy.*routes or search data/)
    assert.doesNotMatch(text, /rewriting is OFF/)
  }
})

test('PTC routing: path advice survives assemble and two refreshes exactly once', async t => {
  const f = await fixture(t, { subagentDialect: false })
  const count = prompt => [...prompt.sections, ...prompt.contexts].reduce((n, row) => n + (row.text.match(/In a run_code program/g) ?? []).length, 0)
  const native = await promptSteps(f, 'native')
  assert.deepEqual(native.map(count), [0, 0, 0])
  const runtime = { language: 'typescript', executionInstructions: 'test', resolve: s => s, run: async () => ({ logs: [], value: null }) }
  t.after(f.agent.ctx.provide('ptcRuntime', runtime))
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  const steps = await promptSteps(f, 'typescript')
  assert.deepEqual(steps.map(count), [1, 1, 1])
  for (const step of steps) {
    assert.match(step.sections.find(s => s.name === 'gitbash-shell:program-routing').text, /In a run_code program/)
    assert.deepEqual(step.tools.map(t => t.name), ['run_code'])
  }
  f.agent.session.header.origin = 'subagent'
  assert.deepEqual((await promptSteps(f, 'delegated-off')).map(count), [0, 0, 0])
  delete f.agent.session.header.origin
  for (const language of ['python', undefined]) {
    runtime.language = language
    const render = promptSteps(f, language ?? 'unknown')
    if (typeof f.tools.getAll === 'function') {
      await assert.rejects(render, /unsupported PTC runtime language|no SDK renderer registered/)
    } else if (!language) {
      await assert.rejects(render, /no SDK renderer registered for runtime language undefined/)
    } else assert.deepEqual((await render).map(count), [0, 0, 0])
  }
})

test('full plugin: explicit dynamic path conversion reads owned file and preserves route and search data', async t => {
  const f = await fixture(t)
  const file = join(f.directory, '输入 1#.txt')
  writeFileSync(file, 'owned-中文', { flag: 'wx' })
  await f.mount(NodePtcRuntime, { timeoutMs: 5000, maxTimeoutMs: 10000, launch: { kind: 'node-script', executable: process.execPath } }, f.agent.ctx)
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  const parts = plugin.driveToMsys(file).split('/')
  const program = `const route = "/c/orders"; const search = "/tmp/cache";
    const path = ${JSON.stringify(parts)}.join('/');
    const {native_path} = await tools.gitbash_to_native_path({msys_path:path});
    const fs = await import('node:fs/promises');
    return [await fs.readFile(native_path, 'utf8'), route, search]`
  const script = typeof f.tools.getAll === 'function'
  const code = script ? `inspect(JSON.stringify(await (async () => {${program}})()))` : program
  const result = await f.run('run_code', { code, description: 'Check owned input' })
    .finally(() => f.agent.ctx.get('ptcRuntime').release?.(f.agent))
  assert.equal(result.isError, false, JSON.stringify(result))
  assert.ok(f.events.some(event => event.type === 'tool/ptc-dispatch' && event.data.name === 'gitbash_to_native_path'))
  assert.deepEqual(script ? JSON.parse(result.value.logs.join('')) : result.value.result, ['owned-中文', '/c/orders', '/tmp/cache'])
})

test('audit host: final native/PTC/complete-persona prompts carry owned routing and hidden tools stay hidden', { timeout: 15000 }, async t => {
  const f = await fixture(t)
  const assemble = async () => {
    const context = await captureContext(f.tools, f.agent)
    try { return await f.root.get('systemPrompt').assemble(context) }
    finally { context.toolSet?.dispose() }
  }
  let prompt = await assemble()
  const description = bashAdvice(prompt)
  assert.match(description, /gitbash_native before execution/)
  assert.match(description, /gitbash_to_native_path only/)
  assert.doesNotMatch(description, /\bpwsh\b/)
  await f.mount({ inject: ['systemPrompt'], apply(ctx) {
    ctx.systemPrompt.section({ name: 'audit:complete', order: 0, complete: true, text: 'COMPLETE PERSONA' })
  } }, undefined, f.agent.ctx)
  prompt = await assemble()
  assert.equal(prompt.sections.length, 1)
  assert.match(bashAdvice(prompt), /gitbash_native before execution/)
  const off = f.agent.ctx.provide('ptcRuntime', { language: 'typescript', executionInstructions: 'test', resolve: s => s, run: async () => ({ logs: [], value: null }) })
  t.after(off)
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  prompt = await assemble()
  assert.deepEqual(prompt.tools.map(tool => tool.name), ['run_code'])
  // A complete persona intentionally suppresses ordinary sections, while the
  // tool definitions remain routed and PTC has its own official transport guidance.
  assert.ok(prompt.sections.some(s => s.text === 'COMPLETE PERSONA'))
  assert.ok(!prompt.sections.some(s => s.name === 'gitbash-shell:program-routing'))
  if (typeof f.tools.getAll === 'function') assert.equal(f.tools.get('bash', f.agent), undefined, 'PTC only exposes run_code at the root')
  else assert.match(f.tools.get('bash', f.agent).description, /denial is a stop condition/)
  assert.equal(f.tools.get('pwsh', f.agent), undefined)
})

test('audit host: Python source is preserved or rejected by a TypeScript-only host before dispatch', { timeout: 15000 }, async t => {
  const f = await fixture(t)
  const captured = []
  const off = f.agent.ctx.provide('ptcRuntime', {
    language: 'python', executionInstructions: 'Print program results.', resolve: s => s,
    async run(spec) {
      captured.push(spec.program)
      const child = spawnSync(process.env.DSH_PREVIEW_PYTHON ?? 'python', ['-c', spec.program], { cwd: f.directory, encoding: 'utf8', windowsHide: true })
      if (child.status !== 0) throw new Error(child.stderr || String(child.error))
      return { logs: [child.stdout.trim()], value: child.stdout.trim() }
    },
  })
  t.after(off)
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  const code = 'print("PYTHON_AUDIT_OK /c/data.txt")'
  const result = await f.run('run_code', { description: 'Check Python program preservation', code })
  if (typeof f.tools.getAll === 'function') {
    assert.equal(result.isError, true)
    assert.match(result.error.message, /unsupported PTC runtime language "python"/)
    assert.deepEqual(captured, [], 'a rejected program is never passed to the interpreter')
    return
  }
  assert.equal(result.isError, false, JSON.stringify(result))
  assert.deepEqual(captured, [code])
  assert.match(JSON.stringify(result), /PYTHON_AUDIT_OK/)
})

test('audit host: only local arguments, metadata and errors use Windows mount rules', async t => {
  const f = await fixture(t)
  for (const target of [{ host: { id: 'linux' } }, { environment: { id: 'legacy' } }, {}]) {
    const local = Object.keys(target).length === 0
    const exec = { agent: f.agent, name: 'bash', ...target, arguments: Object.freeze({ workdir: '/tmp/项目 A' }) }
    const dispatch = () => f.root.waterfall('tools/execute', exec, async () => ({ isError: false, value: { path: 'D:/docs/example.txt' } }))
    await dispatch()
    if (local) assert.match(exec.arguments.workdir, /^[a-z]:\/.*\/项目 A$/i)
    else assert.equal(exec.arguments.workdir, '/tmp/项目 A')
    exec.name = 'read'
    exec.arguments = Object.freeze({ file_path: '/c/remote.txt' })
    const result = await dispatch()
    assert.equal(exec.arguments.file_path, local ? 'C:/remote.txt' : '/c/remote.txt')
    assert.equal(result.value.path, local ? '/d/docs/example.txt' : 'D:/docs/example.txt')
    const message = 'Missing D:/docs/example.txt'
    const failure = { isError: true, error: { message }, content: [{ type: 'text', text: message }] }
    const decision = await f.root.waterfall('tools/post-execute', exec, failure, async () => ({ kind: 'accept' }))
    const expected = local ? 'Missing /d/docs/example.txt' : message
    assert.equal(failure.error.message, expected)
    assert.equal((decision.content ?? failure.content)[0].text, expected)
  }
})

test('audit host: hidden ancestor ownership is preserved, with restoration after foreign disposal', async t => {
  const root = new Context(), cleanups = []
  t.after(async () => { for (const off of cleanups.reverse()) await off() })
  for (const mod of [SystemPrompt, ToolRuntime, nativeExecutor]) { const fiber = root.plugin(mod); await fiber; cleanups.push(() => fiber.dispose()) }
  let toolsContext
  const access = root.plugin({ inject: ['tools'], apply(ctx) { toolsContext = ctx } }); await access; cleanups.push(() => access.dispose())
  const parent = {}, child = {}
  const parentScope = createScope(toolsContext, parent); cleanups.push(() => parentScope.dispose())
  const childScope = createScope(parentScope.ctx, child, { parent }); cleanups.push(() => childScope.dispose())
  const definition = value => defineTool({ name: 'gitbash_to_native_path', description: value, parameters: {}, output: { schema: { type: 'string' }, render: () => [] }, execute: () => value })
  const foreign = parentScope.ctx.tools.register(definition('FOREIGN'))
  cleanups.push(foreign)
  cleanups.push(childScope.ctx.tools.restrict({ deny: ['gitbash_to_native_path'] }))
  let refresh
  const owner = childScope.ctx.plugin(ctx => { refresh = registerExperimentalTool(ctx, () => definition('OWN'), () => true, { scope: child }) })
  await owner; cleanups.push(() => owner.dispose())
  assert.equal(listedTools(root.get('tools'), child).some(tool => tool.name === 'gitbash_to_native_path'), false)
  foreign(); refresh()
  assert.equal(root.get('tools').get('gitbash_to_native_path', child).description, 'OWN')
})
