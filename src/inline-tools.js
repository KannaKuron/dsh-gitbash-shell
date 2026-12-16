import { hasProgramEntry, listedToolNames } from './tool-face.js'
import { mountProgramRouting } from './tool-routing.js'
import { summarizeAgents } from './diagnostics.js'
import { AgentMount } from './agent-mount.js'
import { presetScope, toolNameOccupied } from './tool-ownership.js'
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
 *     reachable through `ctx.get('tools').getAll(agent)` (alpha.3). A PTC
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
 *   2. `ops_*` tools present (dsh-ops installed) -> our FastCtx bridge stands
 *      down, the pwsh hiding stands down (dsh-ops owns the host-pwsh story),
 *      and a bash tool they already publish means ours is not registered.
 *   3. `pwshTool` switch OFF (the default) -> the REAL host `pwsh` tool is
 *      hidden per agent (`tools.restrict`) and denied at the call layer. With
 *      route B the host pwsh is REAL PowerShell again — hiding it is a pure
 *      product choice (bash-first host), not a safety denial, and flipping
 *      the switch surfaces it unchanged.
 *
 * Everything here is Windows-only by caller gate; on other hosts the module
 * loads but mounts nothing.
 */

/** FastCtx-bridge shared output contract (unchanged since v0.35.0). */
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
    // the product answer is bash-first. dsh-ops co-install hands the whole
    // host-shell story over to dsh-ops (checked by the caller).
    hidePwsh: has('pwsh') && pwshVisible !== true,
    // dsh-ops publishes file/search tools under the ops_ prefix. When they are
    // here, our FastCtx bridge would be a duplicate.
    opsPresent: has('ops_inspect_local_file') || has('ops_grep') || has('ops_bash'),
  }
}

/**
 * The dsh-ops shell pair (v0.41.0, owner decision): while this plugin's own
 * bash owns a session, those two names are DENIED for the agent. The list is
 * dsh-ops's own published surface - lib/policy.js builds every public name as
 * TOOL_PREFIX + raw with TOOL_PREFIX = "ops_", and the shell-class raw names
 * are "run" (one-shot shell) and "bash" (in-process shell). Their file/search
 * (ops_inspect_local_file, ops_grep, ops_glob, ops_replace), background-job
 * (ops_run_background, ops_job_*) and batch surfaces stay untouched - the
 * owner's call: installing dsh-ops buys its enhancements, not a second bash.
 */
export const OPS_SHELL_TOOLS = Object.freeze(['ops_bash', 'ops_run'])

/**
 * Read an agent's composed tool face through the alpha.3 public surface.
 *
 * The native root answers getAll(agent) with every visible tool. PTC roots
 * expose their run tool but not the program bindings; the official root uses
 * run_code, while third-party code-mode presets may use code_run (for example
 * @eddyskywalker/dsh-chatgpt-subscription). The shell rows are read from the
 * live composition inventory: inspectCompositions() lists every ACTIVE,
 * non-group module of the agent's mounted preset. dsh-ops is treated as owning
 * the shell: it publishes its own bash (global.bash default true) and the
 * ops_* file tools.
 *
 * Fail closed: when the inventory cannot be read, the caller sees the raw
 * run-tool face and the reconcile retry gives up instead of patching a shell
 * into an unknown composition.
 */
export function observeToolFace(ctx, registry, agent, { onUnavailable } = {}) {
  let names
  try { names = listedToolNames(registry, agent) } catch { return [] }
  if (names === undefined) return []
  // dsh 0.3.0-rc.1 answers getAll(agent); 0.2.2-rc.5 has no getAll and the
  // shared observer falls back to its definitions(agent) view.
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
  for (const moduleName of modules) {
    if (moduleName === 'dsh-ops' || moduleName.startsWith('dsh-ops/')) {
      out.add('bash')
      out.add('ops_inspect_local_file')
      out.add('ops_grep')
      out.add('ops_bash')
      out.add('ops_run')
    }
  }
  return [...out]
}

/**
 * The deny reason for an ops shell call on an agent our bash owns (route B
 * wording): the tool exists, the host just routes shells elsewhere - the
 * sentence names the owner and keeps the agent inside the offered face.
 */
export function deniedOpsShellReason() {
  return 'the dsh-ops shell tools are denied on this host: dsh-gitbash-shell owns the shell (its own Git Bash bash tool). Use the bash tool for commands; the other ops_* tools (files, search, background jobs) are unaffected.'
}

export { GITBASH_ROUTE_ADDENDUM, GITBASH_ROUTE_ADDENDUM_NO_PWSH, GITBASH_MSYS_ADDENDUM, toolRoutingHintFor, applyToolRouting } from './tool-routing.js'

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
        const fiber = executorScope.ctx.plugin(GitBashSandboxExecutor)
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
 * time for every ALREADY-LIVE agent (the dsh-ops-proven shape): this row can
 * activate long after agents exist. A second, INDEPENDENT layer guards the
 * call itself through `tools/pre-execute`: visibility restriction can lose a
 * race.
 */
export function mountInlineTools(ctx, deps) {
  const { tools, agents, createScope, pwshEnabled, log, warn = log } = deps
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
  const routingFor = (agent, state) => ({
    scope: agent,
    options: (caller = agent) => ({ pwshVisible: state.toolFace.pwshVisible, ...deps.routingOptions?.(caller) }),
  })
  // Cordis scopes without an explicit tools injection reject property access.
  // Keep this lookup on the agent, never on the plugin's global context.
  const agentTools = agent => agent.ctx?.get?.('tools') ?? agent.ctx?.tools
  ctx.inject?.(['tools', 'systemPrompt'], scoped => {
    mountProgramRouting(scoped, agent => deps.routingOptions?.(agent) ?? {})
  })
  const hidePwsh = (agent, state) => {
    if (state.hidePwsh || !isLive(agent, state)) return
    const needs = inlineNeeds(state.toolFace.names, state.toolFace)
    if (!needs.hidePwsh || needs.opsPresent) return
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
        const extraModules = []
        if (typeof deps.translatePath === 'function') {
          const { createPathToolModule, buildPathToolDefinition, PATH_TOOL_NAME } = await untilDisposed(import('./path-tool.js'), controller.signal)
          const pathOptions = scope => ({
            toolsModule: hostModules.toolsModule, translate: deps.translatePath, experimentalEnabled,
            pathToolEnabled: deps.pathToolEnabled, log, warn, scope,
          })
          extraModules.push({ name: PATH_TOOL_NAME,
            definition: scope => buildPathToolDefinition(pathOptions(scope)),
            create: (scope, onRegistrationChange, mountSignal, registrationSlot) => createPathToolModule({
              ...pathOptions(scope), onRegistrationChange, mountSignal, registrationSlot,
            }) })
          try {
            const localBashModule = await untilDisposed(resolveHostModule(ctx, '@deepseek-ai/dsh-bash-local'), controller.signal)
            const outputModule = await untilDisposed(resolveHostModule(ctx, '@deepseek-ai/dsh-subprocess-local/output'), controller.signal)
            if (typeof localBashModule?.LocalBashExecutor !== 'function'
              || typeof outputModule?.OutputCollector !== 'function') {
              throw new Error('public native executor/OutputCollector capability unavailable')
            }
            const { createNativeOutputAdapter } = await untilDisposed(import('./native-output.js'), controller.signal)
            const { createNativeToolModule, nativeToolDefinition } = await untilDisposed(import('./native-tool.js'), controller.signal)
            extraModules.push({ name: 'gitbash_native',
              definition: (scope, background, execute) => nativeToolDefinition({ toolsModule: hostModules.toolsModule, background, execute }),
              create: (scope, onRegistrationChange, mountSignal, registrationSlot) => createNativeToolModule({
                onRegistrationChange, mountSignal, registrationSlot,
                toolsModule: hostModules.toolsModule, sandboxModule: hostModules.sandboxModule,
                localBashModule, createScope, translateMsysPath: deps.translatePath,
                createNativeOutputAdapter, outputOptions: { OutputCollector: outputModule?.OutputCollector, artifactStore: deps.artifactStore },
                createArtifactDirectory: deps.createArtifactDirectory, experimentalEnabled, log, warn, scope,
                slot: tracked.get(scope)?.native,
              }) })
          } catch (error) {
            if (controller.signal.aborted) throw error
            warn(`native tool capability unavailable; bash/path tools remain available: ${error?.message ?? error}`)
          }
        }
        prepared = { executor: mounted.executor, executorScope, module, extraModules }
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
      const { executor, module, extraModules } = await untilDisposed(bashOncePromise(), state.controller.signal)
      if (!isLive(agent, state)) return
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
      if (!registry || typeof scope.ctx.plugin !== 'function') throw new Error('agent tool registry or plugin scope unavailable')
      /* alpha.3 PTC roots hide program bindings from ctx.tools, so a registry
         read-back can no longer prove registration. The module reports the
         successful register() call from inside apply() instead; waiting for
         that signal keeps the issue #27 false-positive guard (an INACTIVE
         fiber resolves its await() without ever running apply()). */
      const { promise: waitRegistered, resolve: onRegistered } = Promise.withResolvers()
      const fiber = scope.ctx.plugin({ ...module, apply(toolCtx, config) {
        toolCtx.effect?.(() => () => { registered.bash = false })
        return module.apply(toolCtx, { ...config, mountSignal: state.controller.signal, slot: state.slots.bash,
          onRegistered() { registered.bash = true; onRegistered() }, routing: routingFor(agent, state) })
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
      for (const extra of extraModules ?? []) {
        let extraFiber
        try {
          let applied = false
          const module = extra.create(agent, active => { registered[extra.name] = active }, state.controller.signal, state.slots[extra.name])
          extraFiber = scope.ctx.plugin({ ...module, async apply(extraCtx, config) {
            await module.apply(extraCtx, config)
            applied = true
          } })
          await untilDisposed(extraFiber, state.controller.signal)
          if (!isLive(agent, state)) return
          if (!applied) {
            throw new Error(`${extra.name} scope inactive (a required service may be missing)`)
          }
          // Registration/stand-down is reported by the shared live registrar.
          log(`${extra.name} scope ready; registration follows experimentalNative/pathTool and existing owners`)
        } catch (error) {
          if (!isLive(agent, state)) return
          await extraFiber?.dispose()
          state.slots[extra.name]?.dispose()
          warn(`${extra.name} activation failed; bash remains available: ${error?.message ?? error}`)
          // A failed native mount must not leave the eager slot behind: the
          // tool would be visible but unusable for the agent's whole life.
          if (extra.name === 'gitbash_native') failNativeSlot(state, error)
        }
      }
      if (!isLive(agent, state) || state.scope !== scope) return
      // The eager registration can precede the module capability probe. Do
      // not leave callers waiting on a slot with no implementation to load.
      if (state.native && !extraModules?.some(extra => extra.name === 'gitbash_native')) {
        failNativeSlot(state, 'native execution capability unavailable')
      }
      // v0.41.0 (owner decision): while OUR bash owns the session, the ops
      // shell pair is denied by name - installing dsh-ops buys its file,
      // search and background enhancements, not a second bash. Through the
      // AGENT's scoped context, the exact shape the pwsh hide uses (issue
      // #18: the root context throws "requires a scoped context"). Only the
      // names actually in the face are listed, so a future dsh-ops rename
      // degrades to "no denial", never to a wrong deny list. On failure the
      // ops tools stay - our bash remains the routing answer either way.
      const opsShell = faceNames(agent).filter((name) => OPS_SHELL_TOOLS.includes(name))
      if (opsShell.length > 0) {
        try {
          const deny = agentTools(agent)?.restrict?.({ deny: [...opsShell] })
          if (typeof deny === 'function') {
            state.denyOpsShell = deny
            log('ops shell tools denied for this agent (' + opsShell.join(', ') + '): this host\'s bash is ours; their file/search/background tools stay')
          }
        } catch (error) {
          warn('ops shell denial failed (their shell tools stay available): ' + (error?.message ?? error))
        }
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
        // The eager slot advertised the native tool before this mount. If the
        // mount itself failed, withdraw it instead of keeping a ghost.
        failNativeSlot(state, error)
      }
    } finally {
      if (scope && !retained && state.scope === scope) {
        state.scope = undefined
        await scope.dispose()
      }
    }
  }

  /**
   * EAGER STABLE SLOT (issue #38). The native tool used to be registered only
   * after an async module mount, so step 1 of every turn saw one tool fewer
   * than step 2 and the provider prompt prefix was invalidated. This registers
   * the real host definition synchronously at agent/created; the real native
   * module later installs its executor UNDER THE SAME REGISTRATION. The name,
   * schema and description are produced by the same nativeToolDefinition()
   * builder in both places, so the model-facing face never changes.
   *
   * Only created when the host already exposes the jobs service: the
   * background surface must be fixed before step 1, and re-registering later
   * is exactly the churn this fixes. If native capability is missing we
   * advertise nothing.
   */
  const SLOT_WAIT_MS = 15000
  const waitForSlot = (slot, signal) => new Promise((resolve, reject) => {
    if (slot.impl) return resolve()
    if (slot.error) return reject(slot.error)
    if (signal?.aborted) return reject(signal.reason ?? new Error('tool call aborted'))
    let settled = false
    let timer
    const onAbort = () => fail(signal.reason ?? new Error('tool call aborted'))
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
    }
    const fail = (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    timer = setTimeout(() => fail(new Error(`${slot.definition.name} is still initializing; retry after this step`)), SLOT_WAIT_MS)
    timer.unref?.()
    signal?.addEventListener?.('abort', onAbort, { once: true })
    slot.ready.then(() => {
      if (settled) return
      settled = true
      cleanup()
      resolve()
    }, fail)
  })

  const registerSlot = (agent, name, build, background) => {
    if (toolNameOccupied(tools(ctx), name, agent)) return
    const { promise: ready, resolve: resolveReady, reject: rejectReady } = Promise.withResolvers()
    ready.catch(() => { /* a slot nobody calls must not become an unhandled rejection */ })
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
      definition, background, impl: null, error: null, installed: false, disposed: false, ready,
      get waiting() { return !slot.disposed && !slot.installed },
      install(realDefinition) {
        if (!slot.waiting) return
        const realExecute = realDefinition?.execute
        if (typeof realExecute !== 'function') {
          throw new Error(`${name} real executor definition is invalid`)
        }
        slot.impl = realExecute
        slot.installed = true
        resolveReady()
        return () => slot.dispose()
      },
      fail(error) {
        if (slot.disposed || slot.error) return
        slot.error = error instanceof Error ? error : new Error(String(error))
        rejectReady(slot.error)
      },
      dispose() {
        if (slot.disposed) return
        slot.disposed = true
        slot.error ??= new Error(`${name} was withdrawn from this session`)
        slot.impl = null
        slot.definition = undefined
        try { disposer() } catch { /* registration already gone */ }
        rejectReady(slot.error)
      },
    }
    disposer = agentTools(agent).register(definition)
    if (typeof disposer !== 'function') throw new Error('tools.register returned no disposer')
    return slot
  }

  const ensureNativeSlot = (agent, state) => {
    if (state.native || state.nativeFailed || !deps.nativeContract || state.toolFace?.experimental === false) return
    try {
      if (!agent.ctx?.get?.('jobs')) return
      state.native = registerSlot(agent, 'gitbash_native', execute => deps.nativeContract({ background: true, execute }), true)
      if (state.native) log('gitbash_native eager slot registered for this agent (stable from step 1; the real executor installs behind it)')
    } catch (error) {
      state.nativeFailed = true
      warn('gitbash_native eager slot skipped: ' + (error?.message ?? error))
    }
  }

  // Selection is a broadcast. Register from the already loaded module builders
  // in this stack, and let the new agent fibers supply the actual executors.
  const restoreSlots = (agent, state) => {
    if (!prepared || !agent.ctx.get('shellEnv') || !agent.ctx.get('systemPrompt')) return
    const jobs = agent.ctx.get('jobs')
    const config = { routing: routingFor(agent, state) }
    const reserve = (name, build) => {
      try {
        const slot = registerSlot(agent, name, build, !!jobs)
        if (slot) state.slots[name] = slot
      } catch (error) { warn(`${name} first-step registration skipped: ${error?.message ?? error}`) }
    }
    reserve('bash', execute => prepared.module.buildBash(agent.ctx, config)(jobs, execute))
    if (!state.slots.bash) return
    hidePwsh(agent, state)
    if (!experimentalEnabled()) return
    for (const extra of prepared.extraModules) {
      if (extra.name === 'gitbash_native' && (state.native || !agent.ctx.get('subprocess'))) continue
      if (extra.name === 'gitbash_to_native_path' && deps.pathToolEnabled?.() === false) continue
      reserve(extra.name, execute => ({ ...extra.definition(agent, !!jobs, execute), execute }))
    }
  }

  const disposeNativeSlot = (state) => {
    const slot = state.native
    if (!slot) return
    state.native = undefined
    slot.dispose()
  }

  /** A broken native mount must never leave a ghost tool in the face. */
  const failNativeSlot = (state, reason) => {
    const slot = state.native
    if (!slot) return
    state.native = undefined
    state.nativeFailed = true
    const error = reason instanceof Error ? reason : new Error(String(reason))
    slot.fail(error)
    slot.dispose()
    warn('gitbash_native eager slot withdrawn: ' + error.message)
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
      experimental: deps.experimentalEnabled?.() !== false,
      names: [],
    }
    state.toolFace.names = names.slice()
    const pwshVisible = state.toolFace.pwshVisible === true
    const needs = inlineNeeds(names, { pwshVisible })
    // Leave the original tool in place until we have a working replacement.
    // This is a per-agent presentation choice, never a retry of a denied call.
    state.hidePwsh = false
    if (names.includes('bash') || (state.scope && !state.pending)) hidePwsh(agent, state)
    // A face WITHOUT pwsh is not the official win32 composition: something
    // masked the host tool away, and the only such mask in the wild is a
    // preset gate (`tools.restrict({ allow })`, e.g. the pure-chat preset).
    // Our bash lives in an AGENT-OWNED scope, and scoped registrations stay
    // visible through masks by contract — so a registration made while the
    // face was still settling would leak a shell into that preset for the
    // rest of the agent's life. `names` above is the PRE-MASK observation
    // (our own deny was lifted first), so it is authoritative: stand down.
    if (names.length > 0 && !names.includes('pwsh') && state.scope) {
      const withdrawn = state.scope
      state.scope = undefined
      if (state.denyOpsShell) { state.denyOpsShell(); state.denyOpsShell = undefined }
      void Promise.resolve(withdrawn.dispose()).catch((error) => warn(`own bash withdrawal failed: ${error?.message ?? error}`))
      log('own bash tool withdrawn for this agent (the tool face carries no pwsh: a preset mask owns the tool set)')
    }
    // Eager native slot: create it while the agent is still settling, so the
    // tool exists before step 1 assembles its face. Once created it is kept
    // stable for the agent's lifetime; a face that no longer needs our bash
    // withdraws it.
    const nativeWanted = state.toolFace?.experimental !== false && (needs.needsBash || state.scope !== undefined || state.pending !== undefined)
    if (!nativeWanted) disposeNativeSlot(state)
    else if (!state.native && !state.nativeFailed) ensureNativeSlot(agent, state)
    if (needs.needsBash && !state.scope) {
      if (selected) restoreSlots(agent, state)
      startBash(agent, state)
    }
    // v0.41.0: keep the ops shell denial attached while our bash owns the
    // agent. The mask was undone above for observation; an agent that is
    // already owned (state.scope, including one still mounting - provideBash
    // claims the scope before its asynchronous stages) gets the denial
    // re-attached here, so a reconcile fired by a switch flip or a re-show
    // never leaves the pair visible.
    if ((state.scope || state.slots.bash) && !state.denyOpsShell) {
      const opsShell = names.filter((name) => OPS_SHELL_TOOLS.includes(name))
      if (opsShell.length > 0) {
        try {
          const deny = agentTools(agent)?.restrict?.({ deny: [...opsShell] })
          if (typeof deny === 'function') {
            state.denyOpsShell = deny
            log('ops shell tools denied for this agent (' + opsShell.join(', ') + ')')
          }
        } catch (error) {
          warn('ops shell denial failed (their shell tools stay available): ' + (error?.message ?? error))
        }
      }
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
        .filter((path) => Array.isArray(path) && ['pwshTool', 'experimentalNative', 'pathTool'].includes(path[0]))
        .map((path) => path[0])
      if (flipped.length === 0) return
      log(`tool-face switch changed (${flipped.join(', ')}): running agents keep their tool face; a new session or a DSH restart applies the new value`)
    })
    // MOUNT-TIME SWEEP (v0.35.2): agents that already exist when this row
    // mounts never fire agent/created. Same shape the proven dsh-ops denial
    // uses.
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
        // The per-agent decision already includes the frozen switch and any
        // dsh-ops stand-down. Never consult live settings on the call path.
        if (exec?.name === 'pwsh' && lazyState?.hidePwsh) {
          return { kind: 'deny', reason: hiddenPwshDenyReason() }
        }
        // v0.41.0, second independent layer for the ops shell pair: while our
        // bash owns this agent, a call that slips past the visibility
        // restriction is denied by name - same reasoning as the pwsh guard
        // above.
        if (OPS_SHELL_TOOLS.includes(exec?.name) && tracked.get(exec?.agent)?.scope) {
          return { kind: 'deny', reason: deniedOpsShellReason() }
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
