/**
 * Portable regression guard for issue #68 (runs in `npm test` without a host install).
 *
 * DSH 0.4.1-alpha.2's PTC registry pins a model step's program bindings by
 * ToolDefinition object identity (`declaredBindings` WeakMap + `binding()`).
 * Any unregister + re-register of `bash` after pin makes `tools.bash` fail
 * with `unknown tool "bash"` on that pinned step. Here `mountInlineTools` and
 * the real `createBashToolModule` run against plain Cordis-shaped fixtures;
 * the only module stub is `./shell.js` (its base class lives in the host).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'

const SHELL_STUB_URL = `data:text/javascript,${encodeURIComponent('export class GitBashSandboxExecutor { static Config = {} }')}`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './shell.js' && typeof context.parentURL === 'string' && context.parentURL.endsWith('/src/inline-tools.js')) {
      return { url: SHELL_STUB_URL, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const flush = async (rounds = 6) => { for (let i = 0; i < rounds; i++) await new Promise(r => setImmediate(r)) }
const resolvedThenable = () => ({ then(resolve, reject) { return Promise.resolve().then(resolve, reject) } })

function createHarness({ failMount = false } = {}) {
  const listeners = new Map()
  const rootEffects = []
  const registrations = []
  const masks = new Set()
  let baseFace = ['pwsh', 'read']
  let jobs
  let agent
  let shouldFailMount = failMount
  let slotRegisterCalls = 0
  let directRegisterCalls = 0
  const logs = []
  const warnings = []
  const hostModules = {
    '@deepseek-ai/dsh-tools': { defineTool: (options) => ({ ...options }) },
    '@deepseek-ai/dsh-sandbox': {},
    '@deepseek-ai/dsh-llm': {},
    '@deepseek-ai/dsh-scope': { scopeChainOf: (scope) => [scope], scopeParentOf: (a) => a?.presetScope },
  }
  const loader = { internal: { async import(name) { return hostModules[name] ?? {} } } }

  const liveForAgent = () => registrations.filter(entry => entry.live)
  const registry = {
    register(definition) {
      slotRegisterCalls++
      const entry = { definition, live: true }
      registrations.push(entry)
      return () => { entry.live = false }
    },
    getAll(scope) {
      if (!scope) return [] // nothing registered globally
      const names = [...baseFace, ...liveForAgent().map(entry => entry.definition.name)]
      return [...new Set(names)].filter(name => !masks.has(name)).map(name => liveForAgent().find(e => e.definition.name === name)?.definition ?? { name })
    },
    get(name, scope) { return this.getAll(scope).find(tool => tool.name === name) },
    getRegistration(name, scope) { return this.getAll(scope).find(tool => tool.name === name) },
  }
  const systemPrompt = { section() {}, getSectionOrder() { return 100 } }
  const shellEnv = { collect: () => ({}) }
  const workingDirectory = { ensure: async () => 'D:/workspace' }
  const sandboxPolicy = { resolve: () => ({ mode: 'danger-full-access', workspaceRoot: 'D:/workspace' }) }
  const serviceGet = (name) => {
    if (name === 'tools') return registry
    if (name === 'jobs') return jobs
    if (name === 'systemPrompt') return systemPrompt
    if (name === 'shellEnv') return shellEnv
    if (name === 'workingDirectory') return workingDirectory
    if (name === 'sandboxPolicy') return sandboxPolicy
    return undefined
  }
  const agentToolsApi = {
    register: registry.register.bind(registry),
    get: (name, scope) => registry.get(name, scope ?? agent),
    getAll: (scope) => registry.getAll(scope ?? agent),
    restrict({ deny }) { for (const name of deny) masks.add(name); return () => { for (const name of deny) masks.delete(name) } },
  }
  agent = {
    id: 'ptc-binding-agent',
    presetScope: { id: 'preset-1' },
    session: { id: 'ptc-binding-session', header: { cwd: 'D:/workspace' } },
    ctx: {
      tools: agentToolsApi,
      get: (name) => name === 'tools' ? agentToolsApi : serviceGet(name),
    },
  }

  const rootCtx = {
    baseUrl: 'file:///fixture/',
    loader,
    on(name, callback) {
      const list = listeners.get(name) ?? []
      list.push(callback)
      listeners.set(name, list)
      return () => {}
    },
    effect(callback) { const off = callback(); rootEffects.push(off); return off },
    isolate(name) { return { isolated: name } },
    get: serviceGet,
  }

  const createScope = (parent) => {
    if (parent?.isolated === 'shell') {
      let instance
      const scope = {
        disposed: 0,
        fiber: Promise.resolve(),
        ctx: {
          loader,
          effect() { return () => {} },
          plugin() {
            instance = {
              sandboxMode: 'danger-full-access',
              bashPath: 'C:/fixture/Git/bin/bash.exe',
              resolve: (request) => ({ ...request, workdir: request.workdir ?? 'D:/workspace', timeoutMs: request.timeoutMs ?? 5000 }),
              execute: async (spec) => ({ result: async () => ({ exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: spec.timeoutMs,
                stdout: { text: 'OUT:' + spec.command, truncated: false }, stderr: { text: '', truncated: false } }) }),
            }
            return resolvedThenable()
          },
          get(name) { return name === 'shell' ? instance : serviceGet(name) },
        },
        async dispose() { scope.disposed += 1 },
      }
      return scope
    }
    const scopeEffects = []
    const directEntries = []
    const scopeTools = {
      register(definition) {
        directRegisterCalls++
        const entry = { definition, live: true }
        directEntries.push(entry)
        registrations.push(entry)
        return () => { entry.live = false }
      },
      get: (name) => registry.get(name, agent),
      getAll: () => registry.getAll(agent),
    }
    const scopeCtx = {
      loader,
      tools: scopeTools,
      systemPrompt,
      shellEnv,
      get: (name) => name === 'tools' ? scopeTools : serviceGet(name),
      effect(fn) { const off = fn(); scopeEffects.push(off); return off },
      plugin(impl) {
        if (shouldFailMount) { shouldFailMount = false; throw new Error('injected mount failure') }
        impl.apply(scopeCtx, {})
        return { then: (res, rej) => Promise.resolve().then(res, rej), async dispose() { await scope.dispose() } }
      },
    }
    const scope = {
      ctx: scopeCtx,
      fiber: Promise.resolve(),
      state: { disposed: 0 },
      async dispose() {
        if (scope.state.disposed) return
        scope.state.disposed += 1
        for (const off of scopeEffects.splice(0).reverse()) { try { await off?.() } catch {} }
        for (const entry of directEntries.splice(0)) entry.live = false
      },
    }
    return scope
  }

  const mountPromise = import('../src/inline-tools.js').then(async ({ mountInlineTools }) => {
    const { prepareToolOwnership } = await import('../src/tool-ownership.js')
    await prepareToolOwnership(rootCtx)
    mountInlineTools(rootCtx, {
      tools: () => registry,
      agents: () => ({ list: () => [agent] }),
      createScope,
      pwshEnabled: () => false,
      experimentalEnabled: () => true,
      log: (message) => logs.push(message),
      warn: (message) => warnings.push(message),
    })
  })

  const emitCreated = async () => { for (const cb of listeners.get('agent/created') ?? []) await cb({ agent }) }
  const emitDisposed = async () => { for (const cb of listeners.get('agent/disposed') ?? []) await cb({ agent }) }
  const emitSelected = (preset) => { for (const cb of listeners.get('agent-preset/selected') ?? []) cb(agent.session.id, preset) }
  const currentBash = () => registry.getRegistration('bash', agent)
  const execArgs = () => ({ agent, signal: new AbortController().signal, callId: 'call-1' })
  // Mirrors PTC declaredBindings + binding(): pinned object identity or UNKNOWN_TOOL.
  const pinStep = () => {
    const pinned = new Map(registry.getAll(agent).map(d => [d.name, d]))
    return {
      bashDefinition: pinned.get('bash'),
      call: (args) => {
        const current = currentBash()
        if (!current || pinned.get('bash') !== current) throw Object.assign(new Error('unknown tool "bash"'), { code: 'UNKNOWN_TOOL' })
        return current.execute(args, execArgs())
      },
    }
  }
  const disposeRoot = async () => {
    for (const off of rootEffects.splice(0).reverse()) await off?.()
  }
  return {
    ready: mountPromise, agent, warnings, logs,
    emitCreated, emitDisposed, emitSelected, currentBash, pinStep, execArgs, disposeRoot,
    setJobs: (value) => { jobs = value },
    setBaseFace: (names) => { baseFace = [...names] },
    setPresetScope: (scope) => { agent.presetScope = scope },
    liveBashCount: () => liveForAgent().filter(entry => entry.definition.name === 'bash').length,
    slotRegisterCalls: () => slotRegisterCalls,
    directRegisterCalls: () => directRegisterCalls,
  }
}
const commandArgs = (command, extra = {}) => ({ command, description: 'run test command', ...extra })

test('issue #68: one bash definition object survives jobs changes and preset switches that keep bash', async () => {
  const f = createHarness()
  await f.ready
  await f.emitCreated(f.agent)
  await flush()

  const def0 = f.currentBash()
  assert.ok(def0, 'bash slot registered on agent/created')
  assert.equal(f.liveBashCount(), 1, 'exactly one live bash registration')
  assert.equal(f.directRegisterCalls(), 0, 'module mount never falls back to registerForMount alongside a slot')
  assert.equal(f.slotRegisterCalls(), 1, 'slot definition registered once')
  assert.ok(def0.parameters.run_in_background, 'run_in_background advertised in static schema')

  // Pin a model step BEFORE any jobs change or preset reselect.
  const pinned = f.pinStep()
  assert.equal(pinned.bashDefinition, def0)

  // Jobs arrives AFTER pin -> same object, background accepted via dynamic jobs lookup.
  const admitted = []
  f.setJobs({ start(spec) { admitted.push(spec); return 'job-1' } })
  await flush()
  assert.equal(f.currentBash(), def0, 'jobs arrival never replaces bash definition')
  const bg = await pinned.call(commandArgs('printf bg', { run_in_background: true }))
  assert.equal(bg.kind, 'background')
  assert.equal(admitted.length, 1)

  // Jobs unloads AFTER pin -> same object, pinned step still runs foreground bash.
  f.setJobs(undefined)
  await flush()
  assert.equal(f.currentBash(), def0, 'jobs unload never replaces bash definition')
  const fg = await pinned.call(commandArgs('printf pinned-no-jobs'))
  assert.match(fg.stdout.text, /OUT:printf pinned-no-jobs/)
  await assert.rejects(pinned.call(commandArgs('printf bg2', { run_in_background: true })), /background jobs unavailable/)

  // Preset reselect with a new revision that still carries pwsh -> SAME slot object reused.
  f.setPresetScope({ id: 'preset-2' })
  f.emitSelected('ptc')
  assert.equal(f.currentBash(), def0, 'slot definition reused synchronously on preset switch')
  await flush()
  assert.equal(f.currentBash(), def0, 'slot definition unchanged after new mount settles')
  assert.equal(f.liveBashCount(), 1, 'never two live bash registrations during remount')
  assert.equal(f.slotRegisterCalls(), 1, 'no second slot registration on compatible preset switch')
  assert.equal(f.directRegisterCalls(), 0, 'still no direct registerForMount fallback')
  // Call from the step pinned BEFORE the switch: slot.impl now routes to the LIVE scope.
  const afterSwitch = await pinned.call(commandArgs('printf after-preset-switch'))
  assert.match(afterSwitch.stdout.text, /OUT:printf after-preset-switch/, 'old impl (aborted mountSignal) was replaced by new impl')

  // Switch to a face without pwsh (chat / preset mask): withdraw slot immediately.
  f.setBaseFace(['web_fetch'])
  f.setPresetScope({ id: 'chat' })
  f.emitSelected('chat')
  assert.equal(f.currentBash(), undefined, 'bash withdrawn synchronously on pwsh-less face')
  assert.equal(f.liveBashCount(), 0)
  await assert.rejects(def0.execute(commandArgs('printf stale'), f.execArgs()), /withdrawn|disposed/, 'withdrawn slot definition rejects stale calls')

  // Switch back to standard: bash returns synchronously and executes.
  f.setBaseFace(['pwsh', 'read'])
  f.setPresetScope({ id: 'standard-again' })
  f.emitSelected('standard')
  assert.ok(f.currentBash(), 'bash slot restored synchronously on return to shell face')
  await flush()
  const back = await f.currentBash().execute(commandArgs('printf back'), f.execArgs())
  assert.match(back.stdout.text, /OUT:printf back/)
  assert.equal(f.liveBashCount(), 1)

  await f.emitDisposed(f.agent)
  assert.equal(f.liveBashCount(), 0, 'agent dispose withdraws bash registration')
  await f.disposeRoot()
})

test('issue #68: a failed module mount disposes its slot instead of leaving a ghost bash', async () => {
  const f = createHarness({ failMount: true })
  await f.ready
  await f.emitCreated(f.agent)
  await flush()
  assert.equal(f.currentBash(), undefined, 'failed mount withdraws slot definition')
  assert.equal(f.liveBashCount(), 0)
  assert.ok(f.warnings.some(message => message.includes('injected mount failure')), 'mount failure was reported through warn')
  await f.disposeRoot()
})

test('issue #68 source guard: bash-tool never re-registers from a jobs inject callback', () => {
  const source = readFileSync(new URL('../src/bash-tool.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.doesNotMatch(source, /ctx\.inject\(\['jobs'\]/, 'jobs changes must not drive ctx.tools.register/unregister churn')
  assert.doesNotMatch(source, /foregroundOnly/, 'foreground-only schema swap path retired')
})
