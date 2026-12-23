import { applyToolRouting, stepRoutingHintFor } from './tool-routing.js'
import { registerForMount } from './agent-mount.js'
import { createEnvironmentBashRunners, withEscalationHint as environmentEscalationHint } from './environment-bash.js'
import { createExecHostBashRunners, withEscalationHint as execHostEscalationHint } from './exec-host-bash.js'
import { remoteBinding } from './tool-face.js'
/**
 * dsh-gitbash-shell/bash-tool — the plugin's OWN bash tool (v0.39.0, route B).
 *
 * WHY AN OWN TOOL. Until v0.38.5 the plugin replaced the host `ctx.shell`
 * executor (patch: disable `pwsh-sandbox`, insert a Git Bash executor) and
 * mounted the OFFICIAL `@deepseek-ai/dsh-tool-bash` module per agent, so the
 * model's `bash` tool ran Git Bash through the replaced service. The DSH-Store
 * catalog gate forbids bundle patches that disable official components — and
 * honestly so: replacing the shell executor IS overriding an official
 * component. Route B keeps the official executor exactly where it is and
 * instead ships an OWN tool:
 *
 *   - the executor is a private `GitBashSandboxExecutor` instance constructed
 *     through cordis's own plugin path in a `shell`-isolated scope (never
 *     registered as the ROOT `ctx.shell`, which stays PowerShell); it inherits
 *     the shipped bash-sandbox semantics (deadline, output capture, argv
 *     execution) and points them at Git for Windows' bash.exe;
 *   - the tool definition mirrors `@deepseek-ai/dsh-tool-bash` call-for-call
 *     (schema, output union, background jobs, sandbox escalation), with
 *     `executor.resolve/execute` in place of `ctx.shell.resolve/execute`.
 *     Terminal status comes from the process facts projected for replay;
 *   - the official `pwsh` tool keeps working against the official executor —
 *     it is REAL PowerShell on this host again, so the fake-tool denial
 *     retires with the executor swap (the tool is merely HIDDEN by default,
 *     a pure product choice driven by the row switch).
 *
 * The module is mounted per agent through cordis's own plugin path
 * (`agent.ctx.plugin(mod)` — the inject declaration must ride the module
 * object, v0.38.4) inside an agent-owned scope, exactly like the official
 * module it replaces, so every registration reverts at agent disposal.
 *
 * Host-package dependencies (`@deepseek-ai/dsh-tools` for `defineTool`,
 * `@deepseek-ai/dsh-sandbox` for the escalation helpers) resolve through the
 * host's own loader channel and are required on dsh >=0.2.2-rc.1.
 *
 * @module dsh-gitbash-shell/bash-tool
 */

import { resolveSessionCwd } from './session-workdir.js'
import {
  ESCALATION_TARGETS,
  bashPresentationMeta,
  terminalResult,
  renderBackground,
  renderJobRead,
  renderPromoted,
  renderResult,
  processJob,
  processOutcome,
  processSources,
  ringDelta,
} from './bash-render.js'

/** The official abort code (`@deepseek-ai/dsh-tools` TOOL_ABORTED). */
const TOOL_ABORTED = 'ABORTED'

/** Marks a registry refusal proved to happen before the job starter ran. */
const PRODUCER_NOT_STARTED = Symbol('bash producer not started')

/** Official DSH_* managed-environment prefix (subprocess types.ts:13). */
const DSH_ENV_PREFIX = 'DSH'

/**
 * Resolve a host package through the two proven channels (v0.38.1): the
 * host's own loader first (it reaches inside the desktop app.asar), a plain
 * createRequire second. Mirrors inline-tools' former resolveToolBashEntry.
 * @param {object|undefined} ctx - any host context carrying `loader`/`baseUrl`.
 * @param {string} name - the package to resolve.
 * @returns {Promise<object|undefined>} the module, or undefined when absent.
 */
export async function resolveHostModule(ctx, name) {
  try {
    const internal = ctx?.loader?.internal
    if (internal && typeof internal.import === 'function') {
      const mod = await internal.import(name, ctx?.baseUrl, {})
      if (mod) return mod
    }
  } catch { /* fall through */ }
  try {
    const { createRequire } = await import('node:module')
    const { pathToFileURL } = await import('node:url')
    const req = createRequire(ctx?.baseUrl ?? import.meta.url)
    const href = pathToFileURL(req.resolve(name)).href
    return await import(href)
  } catch {
    return undefined
  }
}

/**
 * The official bash description plus unavoidable Git for Windows boundaries.
 * @returns {string}
 */
export function bashDescription() {
  return 'Execute a bash command (`bash -c`) in a fresh shell. Supply description before command and use workdir instead of cd. '
    + `See $${DSH_ENV_PREFIX}* for harness facts. Long stdout/stderr returns a tail and a full-output path when available. `
    + 'Before any delete or move, verify the resolved absolute target. Guard path variables with `${VAR:?}`. '
    + 'MSYS may convert ipconfig /all and cmd /c. Use ipconfig //all or cmd //c, or per-command MSYS2_ARG_CONV_EXCL. '
    + 'Exclusions are prefixes (/c affects /c/... too), so do not disable conversion globally. Verify the expected effect as well as the exit code. '
    + 'Output is decoded as UTF-8. Prefer producer UTF-8 over CP936/GBK. Convert only known encodings, since mixed streams cannot safely be guessed. '
    + 'Windows experimentalNative (default on) requires explicitly resolved danger-full-access policy. A read-only/workspace-write or unresolved policy is refused before launch. Opt-out means unconfined Bash. File policy remains separate. Do not switch tools or permissions automatically to bypass a refusal.'
}

/** The official foreground/present call view (index.ts:108). */
function presentBashCall(args) {
  if (args.run_in_background === true) {
    return {
      card: 'generic',
      title: args.command,
      kind: 'execute',
      rawInput: args.command,
      ...(args.description !== undefined ? { content: [{ type: 'text', text: args.description }] } : {}),
    }
  }
  return {
    card: 'terminal',
    title: args.command,
    ...(args.description !== undefined ? { description: args.description } : {}),
    ...(args.workdir !== undefined ? { cwd: args.workdir } : {}),
  }
}

/** Both host generations pass only content, isError and optional meta here. */
function presentBashResult(args, result) {
  const block = result.content.length === 1 ? result.content[0] : undefined
  if (block === undefined || block.type !== 'text') return undefined
  const { meta } = result
  if (!result.isError && args?.run_in_background !== true) {
    const terminal = terminalResult(block.text, meta)
    if (terminal) return terminal
  }
  const job = !result.isError && (meta?.kind === 'background' || meta?.kind === 'promoted') && meta.jobId
  const hint = job ? `\nRead with job_output (job_id: ${job}).` : ''
  const raw = block.text
  const text = `\`\`\`console\n${raw}${raw.endsWith('\n') ? '' : '\n'}\`\`\`${hint}`
  return { card: 'generic', content: [{ type: 'text', text }] }
}

/** The official relative-workdir resolution (index.ts:146). */
function resolveWorkdir(modelWorkdir, sessionCwd) {
  if (modelWorkdir === undefined) return sessionCwd
  if (sessionCwd !== undefined && !modelWorkdir.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(modelWorkdir) && !modelWorkdir.startsWith('\\\\')) {
    return `${sessionCwd}/${modelWorkdir}`
  }
  return modelWorkdir
}

/** Detach the executor DTO into plain JSON data (index.ts:155). */
function canonicalBashResult(result, cwd) {
  const output = (stream) => ({
    text: stream.text,
    truncated: stream.truncated,
    ...(stream.spillPath !== undefined ? { spillPath: stream.spillPath } : {}),
  })
  return {
    cwd,
    exitCode: result.exitCode,
    signal: result.signal,
    timedOut: result.timedOut,
    aborted: result.aborted,
    timeoutMs: result.timeoutMs,
    stdout: output(result.stdout),
    stderr: output(result.stderr),
    ...(result.sandbox !== undefined ? {
      sandbox: {
        mode: result.sandbox.mode,
        denied: result.sandbox.denied,
        ...(result.sandbox.enforcement !== undefined ? { enforcement: result.sandbox.enforcement } : {}),
        ...(result.sandbox.runnerFailed !== undefined ? { runnerFailed: result.sandbox.runnerFailed } : {}),
      },
    } : {}),
  }
}

/** The structured abort the foreground paths throw when the caller cancels the call. */
function toolAborted(HarnessError) {
  if (typeof HarnessError === 'function') {
    const error = new HarnessError('tool call aborted', TOOL_ABORTED)
    error.name = 'AbortError'
    return error
  }
  const error = new Error('tool call aborted')
  error.code = TOOL_ABORTED
  error.name = 'AbortError'
  return error
}

/** Canonical background-handle properties (index.ts:196). */
const BACKGROUND_OUTPUT_PROPERTIES = {
  kind: { type: 'string', required: true, const: 'background' },
  jobId: { type: 'string', required: true },
  cwd: { type: 'string', required: true },
  sandbox: {
    type: 'object', additionalProperties: false,
    properties: {
      mode: { type: 'string', required: true },
      denied: { type: 'boolean', required: true },
      enforcement: { type: 'string' },
      remote: { type: 'boolean' },
    },
  },
}

/** The official output union, with optional background sandbox facts. */
function outputSchemaSpec() {
  return {
    oneOf: [
      { type: 'object', additionalProperties: false, properties: { ...BACKGROUND_OUTPUT_PROPERTIES } },
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string', required: true, const: 'promoted' },
          cwd: { type: 'string', required: true },
          jobId: { type: 'string', required: true },
          timeoutMs: { type: 'number', required: true },
          output: { type: 'string', required: true },
          sandbox: {
            ...BACKGROUND_OUTPUT_PROPERTIES.sandbox,
            properties: { ...BACKGROUND_OUTPUT_PROPERTIES.sandbox.properties, runnerFailed: { type: 'boolean' } },
          },
        },
      },
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string', required: true, const: 'foreground' },
          cwd: { type: 'string', required: true },
          exitCode: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
          signal: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
          timedOut: { type: 'boolean', required: true },
          aborted: { type: 'boolean', required: true },
          stopped: { type: 'string' },
          timeoutMs: { type: 'number', required: true },
          stdout: {
            type: 'object', additionalProperties: false, required: true,
            properties: {
              text: { type: 'string', required: true },
              truncated: { type: 'boolean', required: true },
              spillPath: { type: 'string' },
            },
          },
          stderr: {
            type: 'object', additionalProperties: false, required: true,
            properties: {
              text: { type: 'string', required: true },
              truncated: { type: 'boolean', required: true },
              spillPath: { type: 'string' },
            },
          },
          sandbox: {
            type: 'object', additionalProperties: false,
            properties: {
              mode: { type: 'string', required: true },
              denied: { type: 'boolean', required: true },
              enforcement: { type: 'string' },
              runnerFailed: { type: 'boolean' },
              remote: { type: 'boolean' },
            },
          },
        },
      },
    ],
  }
}

/** The official args validation (index.ts:73). */
function validateBashArgs(args, effectiveMode, validateEscalation) {
  if (typeof args.command !== 'string' || args.command.trim().length === 0) {
    throw new Error('invalid command: expected a non-empty string')
  }
  if (args.description !== undefined && (typeof args.description !== 'string' || args.description.trim().length === 0)) {
    throw new Error('invalid description: expected a non-empty string')
  }
  if (args.timeoutMs !== undefined && (!Number.isFinite(args.timeoutMs) || args.timeoutMs <= 0)) {
    throw new Error(`invalid timeoutMs: expected a positive number, got ${JSON.stringify(args.timeoutMs)}`)
  }
  if (args.sandbox_permissions !== undefined && args.sandbox_permissions === effectiveMode) return
  const justification = args.sandbox_permissions === undefined && args.justification !== undefined && args.justification.trim() === ''
    ? undefined
    : args.justification
  if (typeof validateEscalation === 'function') {
    validateEscalation(args.sandbox_permissions, justification)
  } else if (args.sandbox_permissions !== undefined) {
    throw new Error('sandbox_permissions is not available in this composition (no sandbox helper)')
  }
}

/**
 * Build the module object for one agent scope. The executor instance is
 * constructed ONCE per process (private scope) and shared read-only; the
 * host-package modules are resolved once per process too.
 * @param {object} options
 * @param {object} options.executor - the private GitBashSandboxExecutor instance.
 * @param {object} options.toolsModule - `@deepseek-ai/dsh-tools` (defineTool, required).
 * @param {object|undefined} [options.sandboxModule] - `@deepseek-ai/dsh-sandbox` (escalation helpers), when resolvable.
 * @param {object|undefined} [options.llmModule] - `@deepseek-ai/dsh-llm` (HarnessError), when resolvable.
 * @param {(message: string) => void} options.log
 * @returns {{ inject: string[], apply: (ctx: object, config?: object) => void }}
 */
export function createBashToolModule({ executor, toolsModule, sandboxModule, llmModule, log, warn = log }) {
  if (!executor || typeof executor.resolve !== 'function' || typeof executor.execute !== 'function') {
    throw new Error('bash-tool: an executor with resolve()/execute() is required')
  }
  const defineTool = typeof toolsModule?.defineTool === 'function' ? toolsModule.defineTool : undefined
  // The remote execution binding field follows the host's own generation:
  // dsh 0.3.0-rc.1 renamed `environment` to `host` (with the matching error
  // class). 0.2.2-rc.5 has no remote binding at all; an unknown key is ignored
  // by its defineTool, so the local Git Bash path simply stays in charge.
  const remoteBindingField = typeof toolsModule?.HostUnavailableError === 'function'
    ? 'host'
    : typeof toolsModule?.EnvironmentUnavailableError === 'function'
      ? 'environment'
      : undefined
  const approveEscalation = typeof sandboxModule?.approveEscalation === 'function' ? sandboxModule.approveEscalation : undefined
  const validateEscalationArgs = typeof sandboxModule?.validateEscalationArgs === 'function' ? sandboxModule.validateEscalationArgs : undefined
  const sandboxPermissionsDescription = typeof sandboxModule?.sandboxPermissionsDescription === 'function'
    ? sandboxModule.sandboxPermissionsDescription
    : (subject) => `The narrowest wider sandbox mode for a one-shot retry of the exact ${subject} the sandbox just denied; the retry asks the user for approval.`
  const escalationSchemaFields = sandboxModule?.ESCALATION_SCHEMA_FIELDS?.command

  const module = {
    // workingDirectory is NOT a service on every host this plugin claims
    // compatibility with (0.2.0-rc.2 has none — issue #27). A missing hard
    // inject leaves the whole module fiber permanently INACTIVE: apply() never
    // runs, the tool never registers, and cordis logs nothing. Read it
    // optionally at the use site (below) instead of injecting it.
    inject: ['tools', 'systemPrompt', 'shellEnv'],
    apply(ctx, config = {}) {
      const routing = config.routing
      let ownBash
      const onRegistered = typeof config?.onRegistered === 'function' ? config.onRegistered : undefined
      const register = (definition) => {
        const slot = config.slot
        const unregister = slot?.waiting
          ? slot.install(definition)
          : registerForMount(ctx.tools, definition, config.mountSignal, warn)
        ownBash = slot?.definition ?? definition
        onRegistered?.()
        return unregister
      }
      if (routing) ctx.systemPrompt.context?.({ name: 'gitbash-shell:step-routing', order: 127,
        text: context => stepRoutingHintFor(context, ctx.tools, routing, ownBash) })
      const backgroundEnabled = config?.enableRunInBackground ?? true
      const bashTool = module.buildBash(ctx, config)
      if (config.slot) ctx.effect(() => () => config.slot.dispose())
      try {
        ctx.systemPrompt.section({
          name: 'tool:bash',
          order: ctx.systemPrompt.getSectionOrder('TOOL_BASH'),
          text: 'Check the [exit code: N] marker on every bash result; investigate failures before moving on.',
        })
      } catch (error) {
        warn(`bash tool prompt section failed: ${error?.message ?? error}`)
      }

      // The background surface follows the registry (index.ts:536, verbatim).
      if (!backgroundEnabled) {
        register(bashTool(undefined))
        return
      }
      let foregroundOnly = ctx.get('jobs') === undefined ? register(bashTool(undefined)) : undefined
      ctx.inject(['jobs'], (jobCtx) => {
        foregroundOnly?.()
        foregroundOnly = undefined
        const unregister = register(bashTool(jobCtx.jobs))
        jobCtx.effect(() => () => {
          unregister()
          try {
            // Cordis FiberState.ACTIVE is the numeric enum member 2.
            if (ctx.fiber?.state === 2) foregroundOnly = register(bashTool(undefined))
          } catch { /* the scope is going away */ }
        })
      })
    },
    buildBash(ctx, config) {
      const routing = config.routing
      const backgroundEnabled = config?.enableRunInBackground ?? true
      const promoteOnTimeout = (config?.promoteOnTimeout ?? true) && backgroundEnabled
      // The capability fact rides the executor's constructor read of
      // `ctx.sandboxPolicy.defaultMode` — the same source the official
      // tool-bash uses through `ctx.shell.sandboxMode`.
      const defaultMode = executor.sandboxMode
      const escalationReady = defaultMode !== undefined && typeof approveEscalation === 'function'
      const escalationModes = escalationReady ? ESCALATION_TARGETS : []
      // Missing approval helpers narrow escalation, not the session's standing policy.
      const resolveSandboxPolicy = (exec) => {
        if (defaultMode === undefined) return undefined
        const policy = ctx.get('sandboxPolicy')
        if (!policy) return undefined
        const request = {}
        if (exec?.agent !== undefined) request.session = exec.agent.session
        if (exec?.parent?.token !== undefined) request.parent = exec.parent.token
        return policy.resolve(request)
      }

      const approveBashEscalation = async (mode, justification, exec, standingPolicy, host, environment) => {
        if (!escalationReady) {
          throw new Error('sandbox_permissions is not available in this composition (no sandboxing executor to escalate)')
        }
        const effectiveMode = standingPolicy.mode
        return approveEscalation(
          {
            requestedMode: mode, justification, effectiveMode, subject: 'command',
            ...(host !== undefined ? { host } : {}),
            ...(environment !== undefined ? { environment } : {}),
          },
          { approver: ctx.get('approval'), agent: exec.agent, callId: exec.callId, toolName: 'bash', signal: exec.signal },
        )
      }

      // The remote runners ride the official remote-execution service of each
      // host generation: `environments` (0.2.2-rc.5 / 0.2.3-alpha.4) and `execHosts`
      // (0.3.0-rc.1). Both are created even when the service is absent: apply
      // stays robust and a remote call then fails closed with the generation's
      // own UNAVAILABLE code.
      const environmentRunners = createEnvironmentBashRunners({
        ctx, toolsModule, sandboxModule, llmModule, escalationModes, warn,
      })
      const execHostRunners = createExecHostBashRunners({
        ctx, toolsModule, sandboxModule, llmModule, escalationModes, warn,
      })

      /** One registration of the `bash` tool (index.ts:262, shell → executor). */
      return (jobs, execute) => {
        const background = jobs !== undefined
        const promote = background && promoteOnTimeout

        const startJob = (registry, args, exec, spec, attached = false) => {
          let proc
          let stopped
          let runInvoked = false
          const jobContract = typeof registry.detach === 'function'
          let id
          try {
            id = registry.start({
              kind: 'bash',
              label: args.command,
              ...(jobContract && args.description !== undefined ? { description: args.description } : {}),
              ...(jobContract && exec.callId !== undefined ? { toolCall: { callId: exec.callId, rootCallId: exec.rootCallId } } : {}),
              ...(attached && jobContract ? { attached: true } : {}),
              ...(exec.agent ? { owner: exec.agent.id } : {}),
              output: processSources(() => proc),
              run: () => {
                runInvoked = true
                const hooks = processJob(
                  async (signal) => {
                    proc = await executor.execute({ ...spec, signal })
                    return proc
                  },
                  (started) => processOutcome(started, escalationModes),
                )
                return {
                  done: hooks.done,
                  cancel: (reason) => {
                    stopped = reason
                    hooks.cancel(reason)
                  },
                }
              },
            })
          } catch (error) {
            if (!runInvoked && error !== null && (typeof error === 'object' || typeof error === 'function')) {
              try { Object.defineProperty(error, PRODUCER_NOT_STARTED, { value: true }) } catch { /* frozen refusal fails closed */ }
            }
            throw error
          }
          return { id, process: () => proc, stopped: () => stopped }
        }

        const waitOnJob = async (registry, attached, exec, spec) => {
          const owner = exec.agent?.id
          const timeoutMs = spec.timeoutMs
          const stop = async (reason) => {
            registry.kill(attached.id, owner, reason)
            const settled = await registry.wait(attached.id, timeoutMs, owner)
            if (settled.status !== 'running' && settled.status !== 'stopping') registry.remove(attached.id, owner)
            else if (typeof registry.detach === 'function') registry.detach(attached.id, owner)
            return settled
          }
          let view
          try {
            view = await registry.wait(attached.id, timeoutMs, owner, exec.signal)
          } catch {
            await stop('tool call aborted')
            throw toolAborted(llmModule?.HarnessError)
          }
          if ((view.status === 'running' || view.status === 'stopping') && attached.process() === undefined) {
            await stop('timed out during preparation')
            return {
              kind: 'foreground',
              cwd: spec.workdir,
              exitCode: null,
              signal: null,
              timedOut: true,
              aborted: false,
              timeoutMs,
              stdout: { text: '', truncated: false },
              stderr: { text: '', truncated: false },
              ...(spec.sandboxPolicy !== undefined ? { sandbox: { mode: spec.sandboxPolicy.mode, denied: false } } : {}),
            }
          }
          if (view.status === 'running' || view.status === 'stopping') {
            if (typeof registry.detach === 'function') registry.detach(attached.id, owner)
            const read = registry.read(attached.id, owner)
            const sandbox = attached.process()?.sandbox
            return {
              kind: 'promoted',
              cwd: spec.workdir,
              jobId: attached.id,
              timeoutMs,
              // Preserve ring/spill notices; sandbox notes belong to the final renderer.
              output: renderJobRead(
                ringDelta(read.chunks), read.lossy || read.chunks.some(chunk => chunk.gapBefore), read.job.output.spillPaths ?? [], undefined, escalationModes,
              ),
              ...(sandbox === undefined ? {} : { sandbox }),
            }
          }
          registry.remove(attached.id, owner)
          const process = attached.process()
          if (process === undefined) throw new Error(view.detail)
          const result = await process.result()
          const stopped = attached.stopped()
          return { kind: 'foreground', ...canonicalBashResult(result, spec.workdir), ...(stopped !== undefined ? { stopped } : {}) }
        }

        /** The parameter spec in the defineTool dialect (index.ts:370). */
        const parametersSpec = () => ({
          description: {
            type: 'string',
            description: 'Clear, concise description of what this command does in active voice, '
              + '5-10 words (shown in the UI). Examples: "ls" → "List files in current directory"; '
              + '"git status" → "Show working tree status"; "npm install" → "Install package dependencies".',
          },
          command: { type: 'string', required: true, description: 'The bash command to execute.' },
          timeoutMs: {
            type: 'number',
            description: promote
              ? 'Timeout in milliseconds. The executor applies its configured default and cap; on expiry the command moves to the background as a job instead of being killed.'
              : 'Timeout in milliseconds. The executor applies its configured default and cap, and kills the command on expiry.',
          },
          workdir: { type: 'string', description: 'Working directory for this command. Defaults to the session workspace; a relative path is resolved against it.' },
          ...(background ? {
            run_in_background: { type: 'boolean', description: 'Run in the background and return a job id immediately (collect with job_output, stop with job_kill). No timeout applies.' },
          } : {}),
          ...(escalationModes.length > 0 ? (escalationSchemaFields !== undefined ? {
            sandbox_permissions: { ...escalationSchemaFields.sandbox_permissions, enum: [...escalationModes] },
            justification: { ...escalationSchemaFields.justification },
          } : {
            sandbox_permissions: {
              type: 'string',
              enum: [...escalationModes],
              description: sandboxPermissionsDescription('command'),
            },
            justification: {
              type: 'string',
              description: 'Required with sandbox_permissions: one sentence for the user explaining why this exact command needs the wider access. '
                + 'Use the language of the user’s current request.',
            },
          }) : {}),
        })

        /**
         * The remote-bound body — the legacy `ctx.environments` surface
         * (0.2.2-rc.5 / 0.2.3-alpha.4) and 0.3.0-rc.1 execution hosts. The official bash tool ships this path in
         * `environment.ts` then `exec-host.ts`; the host package exports
         * neither runner, so `environment-bash.js` and `exec-host-bash.js` are
         * deliberate ports. Timeout/output limits still come from the official
         * shell service when it is present.
         * @param {object} args - the tool arguments.
         * @param {object} exec - the tool execution context.
         * @param {object} target - `exec.host` / `exec.environment`.
         * @param {'host'|'environment'} remote - which host generation the call
         *   is bound to; selects both the runner and the approval field.
         */
        const executeRemote = async (args, exec, target, remote) => {
          const runners = remote === 'host' ? execHostRunners : environmentRunners
          const escalationHint = remote === 'host' ? execHostEscalationHint : environmentEscalationHint
          const standingPolicy = resolveSandboxPolicy(exec)
          validateBashArgs(args, standingPolicy?.mode, validateEscalationArgs)
          const requestedEscalation = args.sandbox_permissions !== undefined && args.justification !== undefined
          const escalation = requestedEscalation
            ? await (remote === 'host'
              ? execHostRunners.escalationHost(target, exec.signal)
              : environmentRunners.escalationEnvironment(target, exec.signal))
            : undefined
          const approvedMode = requestedEscalation
            ? await approveBashEscalation(args.sandbox_permissions, args.justification, exec, standingPolicy,
              remote === 'host' ? escalation : undefined,
              remote === 'environment' ? escalation : undefined)
            : undefined
          const policy = approvedMode === undefined
            ? standingPolicy
            : { ...standingPolicy, mode: approvedMode }
          const resolveShell = (request) => {
            try {
              return ctx.get('shell')?.resolve?.(request)
            } catch {
              return undefined
            }
          }
          if (args.run_in_background === true) {
            if (!backgroundEnabled) {
              throw new Error('run_in_background is disabled for this deployment (enableRunInBackground: false)')
            }
            if (jobs === undefined) {
              throw new Error('background jobs unavailable: load @deepseek-ai/dsh-jobs and @deepseek-ai/dsh-tool-jobs')
            }
            if (exec.signal.aborted) throw toolAborted(llmModule?.HarnessError)
            const limits = resolveShell({ command: args.command, onExpiry: 'none' })
            const started = await runners.start(target, {
              command: args.command,
              ...(args.workdir !== undefined ? { workdir: args.workdir } : {}),
              maxBytes: limits?.stdoutMaxBytes ?? 1024 * 1024,
              ...(policy !== undefined ? { sandboxPolicy: policy } : {}),
            })
            const jobId = jobs.start({
              kind: 'bash',
              label: args.command,
              ...(args.description !== undefined ? { description: args.description } : {}),
              ...(exec.callId !== undefined ? { toolCall: { callId: exec.callId, rootCallId: exec.rootCallId } } : {}),
              ...(exec.agent ? { owner: exec.agent.id } : {}),
              run: started.run,
            })
            return { kind: 'background', jobId, cwd: started.cwd }
          }
          const limits = resolveShell({
            command: args.command,
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
          })
          try {
            return await runners.run(target, exec.signal, {
              command: args.command,
              ...(args.workdir !== undefined ? { workdir: args.workdir } : {}),
              timeoutMs: limits?.timeoutMs ?? args.timeoutMs ?? 120_000,
              maxBytes: limits?.stdoutMaxBytes ?? 1024 * 1024,
              ...(policy !== undefined ? { sandboxPolicy: policy } : {}),
            })
          } catch (error) {
            if (exec.signal.aborted) throw toolAborted(llmModule?.HarnessError)
            throw escalationHint(error, escalationModes, llmModule)
          }
        }

        /** The execute body, identical across both definition shapes (index.ts:477). */
        const executeBody = async (args, exec) => {
          // A call bound to a remote execution surface runs there, not on this
          // Windows host: executor/private Git Bash is deliberately bypassed.
          // dsh 0.3.0-rc.1 names it `host`; the older generation named it `environment`.
          const binding = remoteBinding(exec)
          if (binding) return executeRemote(args, exec, binding.target, binding.kind)
          const standingPolicy = resolveSandboxPolicy(exec)
          validateBashArgs(args, standingPolicy?.mode, validateEscalationArgs)
          const approvedMode = args.sandbox_permissions !== undefined && args.justification !== undefined
            ? await approveBashEscalation(args.sandbox_permissions, args.justification, exec, standingPolicy)
            : undefined
          const policy = approvedMode === undefined
            ? standingPolicy
            : { ...standingPolicy, mode: approvedMode }
          // Refuse unsupported policy before directory preparation or job admission.
          if (typeof executor.gitBashRoute === 'function') executor.gitBashRoute({ sandboxPolicy: policy })
          // Optional read (issue #27): a hard module inject for a service the
          // host may not serve would leave the tool fiber INACTIVE. Read it at
          // the use site instead; absent, fall back to the session cwd
          // (policy root ?? header) exactly like the official resolveWorkdir.
          const cwd = await resolveSessionCwd(ctx, exec, policy)
          const workdir = resolveWorkdir(args.workdir, cwd)
          const dshEnv = ctx.shellEnv.collect(exec)
          const request = {
            command: args.command,
            ...(workdir !== undefined ? { workdir } : {}),
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
            dshEnv,
            ...(policy !== undefined ? { sandboxPolicy: policy } : {}),
          }
          if (args.run_in_background === true) {
            if (!backgroundEnabled) {
              throw new Error('run_in_background is disabled for this deployment (enableRunInBackground: false)')
            }
            if (jobs === undefined) {
              throw new Error('background jobs unavailable: load @deepseek-ai/dsh-jobs and @deepseek-ai/dsh-tool-jobs')
            }
            if (exec.signal.aborted) throw toolAborted(llmModule?.HarnessError)
            const spec = executor.resolve({ ...request, onExpiry: 'none' })
            // The job may still be preparing: expose the planned route, not a
            // claim that the command has already run or been confined.
            const route = typeof executor.gitBashRoute === 'function' ? executor.gitBashRoute(spec) : undefined
            const sandbox = route === undefined ? undefined : {
              mode: route.mode, denied: false,
              ...(route.unconfined ? { enforcement: 'unconfined' } : {}),
            }
            return { kind: 'background', jobId: startJob(jobs, args, exec, spec).id, cwd: spec.workdir,
              ...(sandbox === undefined ? {} : { sandbox }) }
          }
          if (jobs !== undefined && promote) {
            const spec = executor.resolve({ ...request, onExpiry: 'none' })
            // Admission can fail after run() has started. Never replay a
            // potentially side-effecting producer as a second foreground call.
            let attached
            try {
              attached = startJob(jobs, args, exec, spec, true)
            } catch (error) {
              if (error?.[PRODUCER_NOT_STARTED] !== true) throw error
              warn(`bash: job registration refused, running in foreground with timeout kill: ${String(error)}`)
            }
            if (attached !== undefined) return waitOnJob(jobs, attached, exec, spec)
          }
          const spec = executor.resolve({ ...request, signal: exec.signal })
          const foreground = await executor.execute(spec)
          const result = await foreground.result()
          if (result.aborted) throw toolAborted(llmModule?.HarnessError)
          return { kind: 'foreground', ...canonicalBashResult(result, spec.workdir) }
        }

        if (typeof defineTool !== 'function') {
          throw new Error('bash tool: @deepseek-ai/dsh-tools defineTool is unavailable')
        }
        const definition = defineTool({
          name: 'bash',
          // The tool can run on the remote execution surface bound to the call —
          // dsh 0.3.0-rc.1 spells it `host`, the older generation spelled it
          // `environment` — while the local Git Bash path stays the default.
          // The field is omitted on hosts with no remote binding (0.2.2-rc.5);
          // their defineTool ignores unknown keys, but omitting keeps the
          // definition honest about what that host can route.
          ...(remoteBindingField === undefined ? {} : { [remoteBindingField]: 'bound' }),
          description: bashDescription(),
          parameters: parametersSpec(),
          output: {
            schema: outputSchemaSpec(),
            render: (_args, value) => [{
              type: 'text',
              text: value.kind === 'background'
                ? renderBackground(value.jobId, value.sandbox)
                : value.kind === 'promoted'
                  ? renderPromoted(value, escalationModes)
                  : renderResult(value, escalationModes),
            }],
            presentationMeta: (_args, value) => bashPresentationMeta(value, escalationModes),
          },
          execute: execute ?? (async (args, exec) => {
            config.mountSignal?.throwIfAborted()
            return executeBody(args, exec)
          }),
          presentCall: presentBashCall,
          presentResult: presentBashResult,
        })
        const toolDefinition = {
          ...definition,
          parameters: { ...definition.parameters, required: ['description', 'command'] },
        }
        if (routing) Object.defineProperty(toolDefinition, 'description', { enumerable: true, get() {
          // A getAll wrapper may be projecting this very description (#53).
          // Only the step prompt has a captured tool set for companion hints.
          const own = { name: 'bash', description: bashDescription() }
          applyToolRouting([own], routing.options())
          return own.description
        } })
        return toolDefinition
      }
    },
  }
  return module
}
