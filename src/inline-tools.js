import { hasProgramEntry, listedTools, listedToolNames } from './tool-face.js'
import { summarizeAgents } from './diagnostics.js'
import { AgentMount } from './agent-mount.js'
import { presetScope, toolNameOccupied } from './tool-ownership.js'
import { canMountPlugin, mountPlugin } from './cordis-mount.js'
/**
 * dsh-gitbash-shell/inline-tools — runtime shell-tool patching for the OFFICIAL
 * presets on Windows (v0.35.0; route B since v0.39.0).
 *
 * WHY THIS EXISTS. The official preset rows compose their tool set at boot
 * (`tool-bash` disabled on win32, `tool-pwsh` enabled), and the patch layer
 * CANNOT reach them: `applyEntryPatches`' id map only descends into rows that
 * carry `group: true` (vendor/include/src/index.ts buildMap), while a preset
 * declaration is a plain row whose `config.plugins` is opaque data. Rewriting
 * the declaration's whole `config` would freeze the official row list at our
 * restatement instant. So the fix runs at the tool layer, where the official
 * contract explicitly invites per-agent variants:
 *
 *   - the tools registry REJECTS same-scope duplicate names but points at this
 *     exact path for variants ("for a per-agent variant, register through that
 *     agent's `agent.ctx` instead", packages/core/tools/src/index.ts);
 *   - `agent/created` fires once per agent with the composed tool face
 *     reachable through `ctx.get('tools').getAll(agent)`. A PTC
 *     root lists only run_code, so the shell rows come from the live preset
 *     inventory (`agentPresets.inspectCompositions`).
 *
 * ROUTE B (v0.39.0, the DSH-Store-compliant architecture). The plugin no
 * longer replaces the host `ctx.shell` executor, so the OFFICIAL tool-bash
 * module — whose every execution goes through `ctx.shell`, i.e. PowerShell
 * here — is OFF the table. Instead one reconcile per agent reads the face and
 * acts on three facts:
 *
 *   1. `pwsh` present + `bash` absent  -> register the plugin's OWN `bash`
 *      tool (src/bash-tool.js) in an agent-owned scope. It executes through a
 *      PRIVATE GitBashSandboxExecutor instance (constructed once per process
 *      in a shell-isolated cordis scope, never registered as the ROOT shell), and mirrors
 *      the official tool's schema, background jobs, escalation and rendering
 *      call-for-call.
 *   2. `pwshTool` switch OFF (the default) -> the REAL host `pwsh` tool is
 *      hidden per agent (`tools.restrict`) and denied at the call layer. With
 *      route B the host pwsh is REAL PowerShell again — hiding it is a pure
 *      product choice (bash-first host), not a safety denial, and flipping
 *      the switch surfaces it unchanged.
 *
 * Everything here is Windows-only by caller gate; on other hosts the module
 * loads but mounts nothing.
 */

export const TOOL_OUTPUT_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    content: { type: 'array', items: {} },
    structuredContent: {},
  },
  required: ['content'],
  additionalProperties: false,
})

/**
 * Render the `{ content: [...] }` execute value into text blocks. Non-text
 * blocks and non-string text fields are skipped; empty content renders as one
 * empty text block rather than an empty array, so the card never loses its
 * placeholder.
 */
export function renderTextContent(value) {
  const blocks = Array.isArray(value?.content) ? value.content : []
  const text = blocks
    .map((block) => (typeof block?.text === 'string' ? block.text : ''))
    .filter((line) => line !== '')
    .join('\n')
  return [{ type: 'text', text }]
}

/**
 * Answer for one observed tool face. Pure.
 * @param {string[]|undefined} names - the agent's composed tool names.
 * @param {{ pwshVisible?: boolean }} [options] - whether the row switch shows
 *   the (real) host pwsh tool; defaults to hidden.
 */
export function inlineNeeds(names, { pwshVisible } = {}) {
  const set = new Set(Array.isArray(names) ? names : [])
  const has = (name) => set.has(name)
  return {
    // A pwsh tool without a bash tool is the official win32 composition on
    // this host: our own bash tool must be patched in.
    needsBash: has('pwsh') && !has('bash'),
    // The real pwsh tool is hidden while the row switch is off (the default):
    // the product answer is bash-first.
    hidePwsh: has('pwsh') && pwshVisible !== true,
  }
}

/**
 * Read an agent's composed tool face through the public getAll surface.
 *
 * The native root answers getAll(agent) with every visible tool. PTC roots
 * expose their run tool but not the program bindings; the official root uses
 * run_code, while third-party code-mode presets may use code_run (for example
 * @eddyskywalker/dsh-chatgpt-subscription). The shell rows are read from the
 * live composition inventory: inspectCompositions() lists every ACTIVE,
 * non-group module of the agent's mounted preset.
 *
 * Fail closed: when the inventory cannot be read, the caller sees the raw
 * run-tool face and the reconcile retry gives up instead of patching a shell
 * into an unknown composition.
 */
export function observeToolFace(ctx, registry, agent, { onUnavailable } = {}) {
  let names
  try { names = listedToolNames(registry, agent) } catch { return [] }
  if (names === undefined) return []
  // A PTC root may add a native whitelist beside its run tool, and third-party
  // code-mode implementations may name that tool code_run. Accept either name
  // anywhere in the visible face; an already-visible native shell means this
  // face does not need our private bash and must not be probed further.
  const hasNativeShell = names.some(name => ['bash', 'pwsh', 'win_bash', 'fl_bash'].includes(name))
  if (!hasProgramEntry(names) || hasNativeShell) return names

  let compositions
  try {
    const presets = ctx?.get?.('agentPresets')
    if (!presets || typeof presets.inspectCompositions !== 'function') {
      onUnavailable?.()
      return names
    }
    compositions = presets.inspectCompositions(agent?.ctx ?? agent)
  } catch {
    onUnavailable?.()
    return names
  }

  const modules = new Set()
  for (const inspection of Array.isArray(compositions) ? compositions : []) {
    for (const module of Array.isArray(inspection?.modules) ? inspection.modules : []) {
      if (typeof module?.moduleName === 'string') modules.add(module.moduleName)
    }
  }
  if (modules.size === 0) {
    onUnavailable?.()
    return names
  }

  const out = new Set(names)
  if (modules.has('@deepseek-ai/dsh-tool-bash')) out.add('bash')
  if (modules.has('@deepseek-ai/dsh-tool-pwsh')) out.add('pwsh')
  return [...out]
}

/**
 * The deny reason for a hidden pwsh call (route B wording): the tool is REAL
 * PowerShell on this host, just hidden by the row switch — the sentence says
 * so and points at the switch instead of calling the tool a lie.
 */
export function hiddenPwshDenyReason() {
  return 'the pwsh tool is hidden on this host by the dsh-gitbash-shell settings (pwsh tool switch, off by default). Use the bash tool for commands. If you need Windows-native work (registry, services, WMI), ask the user to enable the pwsh tool on the dsh-gitbash-shell settings card.'
}

/** The host packages the own bash tool consumes, resolved once per process. */
const HOST_MODULES = [
  ['toolsModule', '@deepseek-ai/dsh-tools'],
  ['sandboxModule', '@deepseek-ai/dsh-sandbox'],
  ['llmModule', '@deepseek-ai/dsh-llm'],
]

/** Short per-process definition id for debug tracing of object replacements (issue #68). */
const definitionIds = new WeakMap()
let nextDefinitionId = 1
const definitionTag = (definition) => {
  if (!definition || (typeof definition !== 'object' && typeof definition !== 'function')) return 'none'
  let id = definitionIds.get(definition)
  if (!id) { id = nextDefinitionId++; definitionIds.set(definition, id) }
  return `#${id}`
}

/**
 * Mount the executor through the host class-plugin path. A plugin fiber owns
 * effects, but does NOT create a service namespace: ShellExecutor's constructor
 * still provides `shell`. Isolate ONLY that service, retaining the host's
 * subprocess/sandbox/policy dependencies and leaving the official shell intact.
 *
 * The empty scope does not inject shell, so read its active provider through
 * get(), not the property-access path that requires an inject declaration.
 */
export async function mountPrivateExecutor(ctx, GitBashSandboxExecutor, createScope, { timeoutMs = 8000 } = {}) {
  const executorScope = createScope(ctx.isolate('shell'))
  let timer
  try {
    const mountTimeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('executor scope mount timed out (a required service may be absent in this composition)')), timeoutMs)
    })
    const executor = await Promise.race([
      (async () => {
        if (executorScope.fiber) await executorScope.fiber
        const fiber = mountPlugin(executorScope.ctx, GitBashSandboxExecutor)
        await fiber
        const executor = executorScope.ctx.get('shell')
        const sandboxModule = await resolveHostModule(executorScope.ctx, '@deepseek-ai/dsh-sandbox')
        if (typeof sandboxModule?.SandboxUnavailableError === 'function') {
          executor.unavailableErrorType = sandboxModule.SandboxUnavailableError
        }
        return executor
      })(),
      mountTimeout,
    ])
    if (!executor || typeof executor.resolve !== 'function' || typeof executor.execute !== 'function') {
      throw new Error('executor instance did not expose resolve()/execute()')
    }
    return { executor, executorScope }
  } catch (error) {
    await executorScope.dispose()
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Mount the per-agent reconcile. `deps`:
 *   - tools(ctx)       -> the host tool registry (or undefined)
 *   - agents(ctx)      -> the host agents service (or undefined)
 *   - createScope(fn)  -> cordis createScope
 *   - pwshEnabled()    -> the row switch; TRUE shows the real host pwsh tool,
 *                         false/undefined (default) hides it
 *   - log(message)     -> informational logger (debug-gated by the wiring)
 *   - warn(message)    -> problem logger (always visible)
 *
 * Registration decisions re-run on EVERY agent creation AND once at mount
 * time for every ALREADY-LIVE agent: this row can
 * activate long after agents exist. A second, INDEPENDENT layer guards the
 * call itself through `tools/pre-execute`: visibility restriction can lose a
 * race.
 */
export function mountInlineTools(ctx, deps) {
  const { tools, agents, createScope, pwshEnabled, log, warn = log } = deps
  const debug = (message) => log?.(message)
  /** Per-agent mounts, masks and cancellation; `agents` above is the host service. */
  const tracked = new Map()
  const pending = new Set()
  const controller = new AbortController()
  let closed = false
  const isLive = (agent, state) => !closed && tracked.get(agent) === state && !state.controller.signal.aborted
  // toolFace freezes the switch values this agent was created under, so a live
  // settings edit cannot reshape a running face.
  const experimentalEnabled = () => deps.experimentalEnabled?.() !== false
  // Loader imports cannot be cancelled, but no continuation may outlive its
  // owner. Join our cancelled continuations without waiting on a stuck loader.
  const untilDisposed = async (promise, signal) => {
    signal.throwIfAborted()
    let abort
    const cancelled = new Promise((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
    })
    try { return await Promise.race([promise, cancelled]) }
    finally { signal.removeEventListener('abort', abort) }
  }
  /** Resolved once per process: { executor, executorScope, module }. */
  let bashOnce
  let prepared
  // Cordis scopes without an explicit tools injection reject property access.
  // Keep this lookup on the agent, never on the plugin's global context.
  const agentTools = agent => agent.ctx?.get?.('tools') ?? agent.ctx?.tools
  const hidePwsh = (agent, state) => {
    if (state.hidePwsh || !isLive(agent, state)) return
    const needs = inlineNeeds(state.toolFace.names, state.toolFace)
    if (!needs.hidePwsh) return
    state.hidePwsh = true
    try {
      const deny = agentTools(agent)?.restrict?.({ deny: ['pwsh'] })
      if (typeof deny === 'function') state.denyPwsh = deny
    } catch (error) {
      warn(`pwsh hide failed: ${error?.message ?? error}`)
    }
  }
  /** One warning per mount when the PTC composition inventory is unreadable. */
  let ptcFaceWarned = false
  const warnPtcFaceOnce = () => {
    if (ptcFaceWarned) return
    ptcFaceWarned = true
    warn('PTC root detected but agentPresets.inspectCompositions is unavailable/empty; the shell face cannot be observed, so no inline bash is patched in (fail-closed)')
  }

  const faceNames = (agent) => {
    try {
      const registry = tools(ctx)
      return observeToolFace(ctx, registry, agent, { onUnavailable: warnPtcFaceOnce })
    } catch {
      return []
    }
  }

  /**
   * Construct the private executor and the own bash-tool module ONCE per
   * process. The executor mounts through cordis's own class-plugin path in a
   * PRIVATE scope (`ctx.plugin(class)` honours the static inject/Config
   * declarations — the §4k schemastery semantics come for free), so it never
   * touches the root `ctx.shell` service slot the official pwsh executor
   * owns. The executor scope lives for the plugin's lifetime and is disposed
   * by the ownership effect registered before lifecycle wiring.
   */
  const bashOncePromise = async () => {
    controller.signal.throwIfAborted()
    if (bashOnce) return bashOnce
    const mounting = (async () => {
      let executorScope
      try {
        const { GitBashSandboxExecutor } = await untilDisposed(import('./shell.js'), controller.signal)
        if (!GitBashSandboxExecutor) throw new Error('executor class unavailable')
        if (!GitBashSandboxExecutor.Config) {
          throw new Error('executor Config unavailable (schemastery unresolved; see the schemastery log lines above)')
        }
        if (typeof createScope !== 'function') throw new Error('no createScope seam')
        controller.signal.throwIfAborted()
        const mounted = await mountPrivateExecutor(ctx, GitBashSandboxExecutor, createScope)
        mounted.executor.experimentalEnabled = experimentalEnabled
        executorScope = mounted.executorScope
        controller.signal.throwIfAborted()
        const hostModules = {}
        for (const [key, name] of HOST_MODULES) {
          hostModules[key] = await untilDisposed(resolveHostModule(ctx, name), controller.signal)
        }
        const { createBashToolModule } = await untilDisposed(import('./bash-tool.js'), controller.signal)
        const module = createBashToolModule({ executor: mounted.executor, log, warn, ...hostModules })
        prepared = { executor: mounted.executor, executorScope, module }
        return prepared
      } catch (error) {
        if (executorScope) await executorScope.dispose()
        throw error
      }
    })()
    bashOnce = mounting
    mounting.catch(() => { if (bashOnce === mounting) bashOnce = undefined })
    return mounting
  }

  /** Register the own bash tool inside one agent-owned scope. */
  const provideBash = async (agent, state) => {
    let scope
    let retained = false
    try {
      const { executor, module } = await untilDisposed(bashOncePromise(), state.controller.signal)
      if (!isLive(agent, state)) return
      // Once the real builders exist, always route through one slot on
      // agent.ctx so `bash` has a single ToolDefinition object for its whole
      // face lifetime (issue #68), including on cold first agent/created.
      if (!state.slots.bash || state.slots.bash.disposed) restoreSlots(agent, state)
      log(`own bash tool ready (private Git Bash executor at ${executor.bashPath || '(unresolved)'}; official pwsh executor untouched)`)
      scope = createScope(agent.ctx)
      state.scope = scope // Own the scope BEFORE either asynchronous mount.
      // Callbacks only touch this generation. A late teardown cannot clear
      // registration facts belonging to a replacement scope on the same agent.
      const registered = state.registered = Object.create(null)
      // Same asynchronous-fiber shape the official module needed: wait for
      // the apply callback to capture scope.ctx before touching its tools.
      if (scope.fiber) await untilDisposed(scope.fiber, state.controller.signal)
      if (!isLive(agent, state)) return
      const registry = scope.ctx?.get('tools')
      if (!registry || !canMountPlugin(scope.ctx)) throw new Error('agent tool registry or plugin scope unavailable')
      /* PTC roots hide program bindings from ctx.tools, so a registry
         read-back cannot prove registration. The module reports its
         successful registration from inside apply() via onRegistered;
         waiting for that signal keeps the issue #27 false-positive guard
         (an INACTIVE fiber resolves its await() without running apply()). */
      const { promise: waitRegistered, resolve: onRegistered } = Promise.withResolvers()
      const fiber = mountPlugin(scope.ctx, { ...module, apply(toolCtx, config) {
        toolCtx.effect?.(() => () => { registered.bash = false })
        return module.apply(toolCtx, { ...config, mountSignal: state.controller.signal, slot: state.slots.bash,
          mountLabel: `agent=${agent?.id ?? agent?.session?.id ?? 'unknown'}`,
          onRegistered() { registered.bash = true; onRegistered() } })
      } })
      await untilDisposed(fiber, state.controller.signal)
      if (!isLive(agent, state)) return
      let timer
      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('bash tool did not register for this agent (inactive module or missing service, issue #27)')), 1000)
        })
        await untilDisposed(Promise.race([waitRegistered, timeout]), state.controller.signal)
      } finally {
        clearTimeout(timer)
      }
      if (!isLive(agent, state) || state.scope !== scope) return
      retained = true
      hidePwsh(agent, state)
      state.visible = new Set(faceNames(agent))
      log('own bash tool activated for this agent (Git Bash execution; official pwsh tool real but hidden by default)')
    } catch (error) {
      if (isLive(agent, state)) {
        state.mountFailed = true
        state.releaseSlots()
        state.releaseMasks(warn)
        warn(`own bash tool activation failed for this agent: ${error?.message ?? error}`)
      }
    } finally {
      if (scope && !retained && state.scope === scope) {
        state.scope = undefined
        await scope.dispose()
      }
    }
  }

  /** Keep the Bash tool face stable while its private executor mounts. */
  const SLOT_WAIT_MS = 15000
  const waitForSlot = (slot, signal) => new Promise((resolve, reject) => {
    if (slot.impl) return resolve()
    if (slot.error) return reject(slot.error)
    if (signal?.aborted) return reject(signal.reason ?? new Error('tool call aborted'))
    let settled = false
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
      slot.waiters.delete(waiter)
    }
    const waiter = {
      resolve() {
        if (settled) return
        settled = true
        cleanup()
        resolve()
      },
      reject(error) {
        if (settled) return
        settled = true
        cleanup()
        reject(error)
      },
    }
    const onAbort = () => waiter.reject(signal.reason ?? new Error('tool call aborted'))
    const timer = setTimeout(() => waiter.reject(new Error(`${slot.name} is still initializing; retry after this step`)), SLOT_WAIT_MS)
    timer.unref?.()
    signal?.addEventListener?.('abort', onAbort, { once: true })
    slot.waiters.add(waiter)
  })

  const registerSlot = (agent, name, build, background, reason = 'initial') => {
    const toolsApi = agentTools(agent)
    if (typeof toolsApi?.register !== 'function') return
    if (toolNameOccupied(tools(ctx), name, agent)) return
    const waiters = new Set()
    const settleWaiters = (error) => {
      for (const waiter of [...waiters]) {
        if (error) waiter.reject(error)
        else waiter.resolve()
      }
    }
    let slot
    const execute = async (args, exec) => {
      if (slot.error) throw slot.error
      if (!slot.impl) await waitForSlot(slot, exec?.signal)
      if (slot.error) throw slot.error
      if (!slot.impl) throw new Error(`${name} is not ready in this session`)
      return slot.impl(args, exec)
    }
    const definition = build(execute)
    let disposer
    slot = {
      name, definition, background: background !== false, impl: null, error: null, installed: false, disposed: false, waiters,
      get waiting() { return !slot.disposed && !slot.installed },
      install(realDefinition) {
        if (slot.disposed || slot.error) return () => {}
        const realExecute = realDefinition?.execute
        if (typeof realExecute !== 'function') {
          throw new Error(`${name} real executor definition is invalid`)
        }
        // Every install gets a unique wrapper identity so an old scope's late
        // teardown cannot clear a newer generation's impl, and re-installs are
        // ALWAYS allowed (never fall back to a second tools.register).
        const generationExecute = (args, exec) => realExecute(args, exec)
        slot.impl = generationExecute
        slot.installed = true
        debug(`${name} slot impl installed for agent ${agent?.id ?? agent?.session?.id ?? 'unknown'} (${reason}; slot definition ${definitionTag(slot.definition)} routes to module definition ${definitionTag(realDefinition)}; no re-register)`)
        settleWaiters(null)
        return () => {
          if (slot.impl === generationExecute) {
            slot.impl = null
            slot.installed = false
            debug(`${name} slot impl released for agent ${agent?.id ?? agent?.session?.id ?? 'unknown'} (module definition ${definitionTag(realDefinition)} unmounted; slot definition ${definitionTag(slot.definition)} kept registered)`)
          }
        }
      },
      fail(error) {
        if (slot.disposed || slot.error) return
        slot.error = error instanceof Error ? error : new Error(String(error))
        settleWaiters(slot.error)
      },
      dispose() {
        if (slot.disposed) return
        slot.disposed = true
        slot.error ??= new Error(`${name} was withdrawn from this session`)
        slot.impl = null
        slot.installed = false
        try { disposer() } catch { /* registration already gone */ }
        debug(`${name} slot unregistered for agent ${agent?.id ?? agent?.session?.id ?? 'unknown'} (${reason}; slot definition ${definitionTag(definition)} withdrawn)`)
        settleWaiters(slot.error)
      },
    }
    disposer = agentTools(agent).register(definition)
    if (typeof disposer !== 'function') throw new Error('tools.register returned no disposer')
    debug(`${name} slot registered for agent ${agent?.id ?? agent?.session?.id ?? 'unknown'} (${reason}; slot definition ${definitionTag(definition)}, background=${slot.background})`)
    return slot
  }

  // Selection is a broadcast. Register from the already loaded module builders
  // in this stack, and let the new agent fibers supply the actual executors.
  const restoreSlots = (agent, state) => {
    if (!prepared || !agent?.ctx?.get) return
    if (state.slots.bash && !state.slots.bash.disposed) return // always reuse one slot per face
    try {
      if (!agent.ctx.get('shellEnv') || !agent.ctx.get('systemPrompt')) return
    } catch { return }
    const config = {}
    const reserve = (name, build) => {
      try {
        const slot = registerSlot(agent, name, build, true, 'restoreSlots')
        if (slot) state.slots[name] = slot
      } catch (error) { warn(`${name} first-step registration skipped: ${error?.message ?? error}`) }
    }
    reserve('bash', execute => prepared.module.buildBash(agent.ctx, config)(execute))
    if (!state.slots.bash) return
    hidePwsh(agent, state)
  }

  const startBash = (agent, state) => {
    if (state.scope || state.pending || !isLive(agent, state)) return
    state.mountFailed = false
    const task = provideBash(agent, state)
    state.pending = task
    pending.add(task)
    void task.finally(() => {
      pending.delete(task)
      if (state.pending === task) state.pending = undefined
    }).catch((error) => warn(`own bash tool cleanup failed: ${error?.message ?? error}`))
  }

  const reconcile = (agent, { attempt = 0, selected = false } = {}) => {
    if (closed || !agent?.ctx) return
    // Undo ONLY our mask before observing the face. getAll() reflects the
    // agent's restriction mask, so the previous deny must be lifted first.
    const state = tracked.get(agent) ?? new AgentMount()
    state.parent = presetScope(agent)
    tracked.set(agent, state)
    state.releaseMasks(warn)
    const names = faceNames(agent)
    const interrupted = state.detachRetry()
    // The composed face may not be wired yet at created-time. Retry bounded:
    // a face with NEITHER tool carries no verdict. Five tries at 250ms, then
    // give up quietly — a slower composition simply gets no inline patch.
    if (attempt < 5 && !names.includes('bash') && !names.includes('pwsh')) {
      // Hand the retry chain back to the caller. `agent/created` is SERIAL and
      // awaits whatever the listener returns, so a bare `return` admitted the
      // agent against a face that was not wired yet (review P2). Resolve only
      // after the retried reconcile settles, so the chain is awaited end to end.
      const waiting = state.waitForFace(() => reconcile(agent, { attempt: attempt + 1 }))
      return state.follow(interrupted, waiting)
    }
    // Freeze the face-shaping switches at this agent's first observation. They
    // are volatile row fields, so the host hands an edit to the LIVE row;
    // re-reading them here reshaped faces that were already in use (turning the
    // pwsh switch off withdrew the own bash tool). The frozen value lasts for this
    // agent's whole life; the settings card asks for a restart.
    if (state.toolFace === undefined) state.toolFace = {
      pwshVisible: deps.pwshEnabled?.() === true,
      names: [],
    }
    // Our own slot on agent.ctx is part of `names`. Judge whether the PRESET
    // needs our bash from the face WITHOUT our own slot's bash, so keeping the
    // slot does not mask the preset's `pwsh` and cause a spurious withdrawal.
    const ownBashInFace = (() => {
      const slot = state.slots.bash
      if (!slot || slot.disposed || !names.includes('bash')) return false
      const registry = tools(ctx)
      try {
        if (typeof registry?.getRegistration === 'function') return registry.getRegistration('bash', agent) === slot.definition
      } catch { /* fall through to listed definitions */ }
      const listed = listedTools(registry, agent)
      return Array.isArray(listed) && listed.includes(slot.definition)
    })()
    const decisionNames = ownBashInFace ? names.filter((name) => name !== 'bash') : names
    state.toolFace.names = decisionNames.slice()
    const pwshVisible = state.toolFace.pwshVisible === true
    const needs = inlineNeeds(decisionNames, { pwshVisible })
    // Leave the original tool in place until we have a working replacement.
    // This is a per-agent presentation choice, never a retry of a denied call.
    state.hidePwsh = false
    if (names.includes('bash') || (state.scope && !state.pending)) hidePwsh(agent, state)
    // A face that does not need our bash (no `pwsh` — e.g. the pure-chat
    // preset mask — or already carrying its own `bash`) owns its tool set.
    // Withdraw our slot AND scope synchronously before the selection
    // broadcast returns so bash never leaks into such a preset. When the new
    // face still has `pwsh` and no native `bash`, the slot (and its pinned
    // ToolDefinition object) is KEPT and only its impl is re-pointed (#68).
    if (decisionNames.length > 0 && !needs.needsBash && (state.slots.bash || state.scope)) {
      if (state.slots.bash) {
        const withdrawnSlot = state.slots.bash
        delete state.slots.bash
        try { withdrawnSlot.dispose() } catch (error) { warn(`bash slot release failed: ${error?.message ?? error}`) }
      }
      if (state.scope) {
        const withdrawn = state.scope
        state.scope = undefined
        void Promise.resolve(withdrawn.dispose()).catch((error) => warn(`own bash withdrawal failed: ${error?.message ?? error}`))
      }
      debug(`own bash tool withdrawn for agent ${agent?.id ?? agent?.session?.id ?? 'unknown'} (face no longer needs our bash: [${decisionNames.join(', ')}])`)
    }
    if (needs.needsBash && !state.scope) {
      restoreSlots(agent, state)
      startBash(agent, state)
    }
    // The own bash mount is ASYNCHRONOUS (private executor import, class-plugin
    // mount in the agent scope, registry read-back). Hand the in-flight task
    // back so the SERIAL `agent/created` emission can WAIT for it: the global
    // PTC executor resolves its SDK right after creation, and a listener that
    // returned nothing let that first admission see a face without bash (step
    // 1 missing, step 2 present). When a scope is already owned (or no bash is
    // wanted) there is nothing to wait for.
    return state.follow(interrupted, state.pending)
  }

  const teardown = async (agent) => {
    const state = tracked.get(agent)
    if (!state) return
    tracked.delete(agent)
    await state.dispose(warn)
  }

  // Register ownership before the sweep starts asynchronous work. A cancelled
  // loader continuation and every per-agent mount must settle before disposal.
  ctx.effect(() => async () => {
    closed = true
    const mounting = bashOnce
    controller.abort(new Error('inline bash plugin disposed'))
    await Promise.all([
      ...[...tracked.keys()].map(teardown),
      ...pending,
      mounting?.then(({ executorScope }) => executorScope.dispose(), () => {}),
    ])
    tracked.clear()
    bashOnce = undefined
  }, 'dsh-gitbash-shell: inline tool patching')

  try {
    // RETURN the reconcile promise. DSH announces a new agent through the
    // SERIAL `agent/created` event (`@deepseek-ai/dsh-agent` announce() awaits
    // `ctx.serial(carrier, 'agent/created', …)`), so the returned promise makes
    // `agents.create()` wait for this agent's own bash registration. Without
    // it the global PTC executor resolved its SDK on a face that did not carry
    // bash yet (step 1 missing, step 2 present).
    ctx.on('agent/created', ({ agent } = {}) => {
      try {
        let pending = reconcile(agent)
        const state = tracked.get(agent)
        if (state?.parent && !prepared && !state.pending) {
          // An agent may start on a restricted preset. Prepare the shared
          // builders during serial creation without registering any tools.
          const warm = untilDisposed(bashOncePromise(), state.controller.signal)
          pending = Promise.allSettled([pending, warm])
        }
        // Wait for the registration, but never turn a registration failure
        // into a failed `agents.create()`: provideBash already logs its own
        // failures, and the host's serial emission rejects the whole
        // announcement when a listener rejects.
        return pending && typeof pending.then === 'function' ? pending.catch(() => {}) : pending
      } catch { /* never break agent creation */ }
    })
    ctx.on('agent/disposed', ({ agent } = {}) => teardown(agent).catch((error) => {
      warn(`agent bash tool cleanup failed: ${error?.message ?? error}`)
    }))
    // tools/change is global and also fires for our own registrations. Wait for
    // the committed selection, which identifies the one session that rebound.
    ctx.on('agent-preset/selected', (sessionId, agentPreset) => {
      if (closed || !sessionId || !agentPreset) return
      for (const [agent, previous] of tracked) {
        if ((agent.session?.id ?? agent.id) !== sessionId) continue
        const parent = presetScope(agent)
        if (parent && parent === previous.parent && previous.visible) {
          const names = faceNames(agent)
          if (names.length === previous.visible.size && names.every(name => previous.visible.has(name))) continue
        }
        const state = new AgentMount()
        if (previous.toolFace) state.toolFace = { ...previous.toolFace, names: [] }
        // Hand the live slot to the new generation BEFORE disposing the old
        // generation: slot.install only swaps impl and slot.dispose is the
        // ONLY thing that unregisters the definition. A PTC step pinned before
        // this broadcast therefore still dispatches to the same bash object.
        if (previous.slots.bash && !previous.slots.bash.disposed) {
          state.slots.bash = previous.slots.bash
          delete previous.slots.bash
        }
        debug(`agent-preset/selected refresh for agent ${agent?.id ?? sessionId} (preset=${agentPreset}): slot ${state.slots.bash ? `reused, definition ${definitionTag(state.slots.bash.definition)}` : 'none'}`)
        tracked.set(agent, state)
        const task = previous.dispose(warn).catch(error => warn(`preset cleanup failed: ${error?.message ?? error}`))
        pending.add(task)
        void task.finally(() => pending.delete(task))
        // dispose() has already withdrawn the old registrations and masks.
        // The new composition is committed, so skip the boot retry.
        if (!isLive(agent, state)) continue
        try { reconcile(agent, { attempt: 5, selected: true }) }
        catch (error) { warn(`preset tool refresh failed: ${error?.message ?? error}`) }
      }
    })
    // A tool-face switch edit arrives as a volatile update on the LIVE row.
    // Re-reconciling every tracked agent from here reshaped faces that were
    // already in use (it could withdraw the own bash tool). Keep the face an
    // agent was created with and say what applies a new one.
    ctx.on('loader/volatile-update', (paths) => {
      if (!Array.isArray(paths)) return
      const flipped = paths
         .filter((path) => Array.isArray(path) && ['pwshTool', 'experimentalNative'].includes(path[0]))
        .map((path) => path[0])
      if (flipped.length === 0) return
      log(`tool-face switch changed (${flipped.join(', ')}): running agents keep their tool face; a new session or a DSH restart applies the new value`)
    })
    // MOUNT-TIME SWEEP (v0.35.2): agents that already exist when this row
    // mounts never fire agent/created.
    for (const agent of agents?.(ctx)?.list?.() ?? []) {
      try { reconcile(agent) } catch { /* one broken agent never blocks the rest */ }
    }
    // CALL-LAYER GUARD (v0.35.2, second independent layer; route B wording):
    // while the row switch hides the real pwsh tool, a `pwsh` call that slips
    // past a visibility race is denied with the switch named. With the switch
    // ON the REAL tool answers for itself.
    ctx.on('tools/pre-execute', (exec, next) => {
      try {
        // THE FACE CAN SETTLE AFTER `agent/created` (Unreleased). Preset rows
        // and plugin tools keep registering while the Loader walks the tree,
        // so on a slow boot the bounded retry above can burn through its five
        // 250ms attempts on an empty face and be FINAL: the agent then never
        // gets its bash and keeps a visible (but denied) pwsh. The first tool
        // call is the first moment the face is guaranteed to be settled, so
        // re-run the decision there while this agent still owns no bash scope.
        // Idempotent: once the scope exists this branch never fires again.
        const lazyAgent = exec?.agent
        const lazyState = lazyAgent ? tracked.get(lazyAgent) : undefined
        if (lazyState && !lazyState.scope && !lazyState.pending && !lazyState.mountFailed) {
          try { reconcile(lazyAgent) } catch (error) { warn(`lazy re-reconcile failed: ${error?.message ?? error}`) }
        }
        // The per-agent decision already includes the frozen switch. Never
        // consult live settings on the call path.
        if (exec?.name === 'pwsh' && lazyState?.hidePwsh) {
          return { kind: 'deny', reason: hiddenPwshDenyReason() }
        }
      } catch { /* never block the waterfall */ }
      return next()
    })
  } catch (error) {
    warn(`agent lifecycle wiring failed: ${error?.message ?? error}`)
    return
  }
  return () => closed ? undefined : summarizeAgents(tracked)
}

// The host-package resolution channel lives in bash-tool.js; import it for
// local use AND re-export it so the host half (and the tests) see ONE
// implementation.
import { resolveHostModule } from './bash-tool.js'
export { resolveHostModule }
