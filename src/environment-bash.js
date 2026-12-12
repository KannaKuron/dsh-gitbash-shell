/**
 * dsh-gitbash-shell/environment-bash — the plugin's bash tool in a non-local
 * execution environment. This is the LEGACY-generation surface (0.2.2-rc.5 /
 * 0.2.3-alpha.4 `ctx.environments` API); 0.3.0-rc.1's `ctx.execHosts` port
 * lives in ./exec-host-bash.js and bash-tool.js picks by the exec binding.
 *
 * The official `@deepseek-ai/dsh-tool-bash` receives `exec.environment` for a
 * call that targets an SSH/remote Environment and runs its environment-side
 * function there. This module ports that path for the plugin's own bash tool:
 * the function is sent as source text (no host closures), runs under the
 * daemon's file guard, and reports the same `exited/workdir/platform` union.
 *
 * The host package `@deepseek-ai/dsh-tool-bash` does not re-export its
 * environment runner, so this is a deliberate port of `environment.ts` from
 * dsh 0.2.2-rc.5 / 0.2.3-alpha.4. Keep it aligned when the official file changes.
 *
 * @module dsh-gitbash-shell/environment-bash
 */

import { posix } from 'node:path'
import { processOutcome } from './bash-render.js'

/** The environment's rejection of a run whose cancellation it confirmed. */
const ENVIRONMENT_RUN_STOPPED = 'ENVIRONMENT_RUN_STOPPED'
/** The environment's rejection of a run whose connection ended before an answer. */
const ENVIRONMENT_OUTCOME_UNKNOWN = 'ENVIRONMENT_OUTCOME_UNKNOWN'

/** The same-turn escalation hint for an environment that cannot confine a command. */
const UNCONFINABLE_HINT = '[sandbox: no confined mode can run commands in this environment — retry this exact command once with '
  + 'sandbox_permissions: danger-full-access + justification; the approval prompt asks the user]'

/**
 * The environment-side command function. Sent as source text, so it may only
 * reference its parameters and the daemon's globals. Mirrors
 * `environment.ts` `environmentBash` in dsh 0.2.2-rc.5 / 0.2.3-alpha.4.
 * @param {{ command: string, cwd: string|undefined, workdir: string|undefined, maxBytes: number }} request
 * @param {object} env - the daemon EnvironmentContext.
 * @returns {Promise<object>}
 */
async function environmentBash(request, env) {
  if (env.platform === 'win32') return { kind: 'platform', platform: env.platform }
  const base = request.cwd ?? env.cwd
  const cwd = request.workdir === undefined ? base : env.path.resolve(base, request.workdir)
  let directory = false
  try {
    directory = (await env.fs.stat(cwd)).isDirectory()
  } catch (_missing) {
    // A missing or unreadable directory is reported as an unusable workdir below.
  }
  if (!directory) return { kind: 'workdir', cwd }
  // A string result counts at most two bytes per UTF-16 code unit, and a code unit never exceeds its UTF-8 bytes; the
  // result also carries `cwd`, whose length is the caller's.
  const budget = Math.max(0, Math.min(request.maxBytes, Math.floor((env.limits.maxMessageBytes - 4096 - 2 * cwd.length) / 4)))
  const tail = (text, discarded) => {
    const bytes = Buffer.from(text, 'utf8')
    if (bytes.length <= budget) return { text, truncated: discarded }
    let start = bytes.length - budget
    // Start at a character boundary: skip UTF-8 continuation bytes.
    while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++
    return { text: bytes.subarray(start).toString('utf8'), truncated: true }
  }
  const result = await env.exec(['/usr/bin/env', 'bash', '-c', request.command], { cwd })
  const { sandbox } = result
  return {
    kind: 'exited',
    cwd,
    exitCode: result.exitCode,
    signal: result.signal,
    stdout: tail(result.stdout, result.stdoutTruncated),
    stderr: tail(result.stderr, result.stderrTruncated),
    ...sandbox === undefined ? {} : { sandbox },
  }
}

/**
 * A minimal runtime validator for the environment function's result. The
 * registry only calls `options.result.safeParse(value)`; using our own
 * validator avoids adding a zod dependency to this plugin.
 * @param {unknown} value
 * @returns {{ success: true, data: any } | { success: false, error: { message: string } }}
 */
function validateOutcome(value) {
  const fail = (message) => ({ success: false, error: { message } })
  if (value === null || typeof value !== 'object') return fail('expected an object')
  const outcome = value
  if (outcome.kind === 'exited') {
    if (typeof outcome.cwd !== 'string') return fail('exited.cwd must be a string')
    if (outcome.exitCode !== null && !Number.isInteger(outcome.exitCode)) return fail('exited.exitCode must be an integer or null')
    if (outcome.signal !== null && typeof outcome.signal !== 'string') return fail('exited.signal must be a string or null')
    for (const stream of ['stdout', 'stderr']) {
      const part = outcome[stream]
      if (part === null || typeof part !== 'object' || typeof part.text !== 'string' || typeof part.truncated !== 'boolean') {
        return fail(`exited.${stream} must be { text: string, truncated: boolean }`)
      }
    }
    if (outcome.sandbox !== undefined) {
      const sandbox = outcome.sandbox
      if (sandbox === null || typeof sandbox !== 'object') return fail('exited.sandbox must be an object')
      if (!['read-only', 'workspace-write', 'danger-full-access'].includes(sandbox.mode)) return fail('exited.sandbox.mode is invalid')
      if (typeof sandbox.denied !== 'boolean') return fail('exited.sandbox.denied must be boolean')
      if (sandbox.enforcement !== undefined && !['full', 'none'].includes(sandbox.enforcement)) return fail('exited.sandbox.enforcement is invalid')
    }
    return { success: true, data: outcome }
  }
  if (outcome.kind === 'workdir') {
    return typeof outcome.cwd === 'string' ? { success: true, data: outcome } : fail('workdir.cwd must be a string')
  }
  if (outcome.kind === 'platform') {
    return typeof outcome.platform === 'string' ? { success: true, data: outcome } : fail('platform.platform must be a string')
  }
  return fail('expected kind exited, workdir, or platform')
}

/** The error a foreground refusal throws. */
function refusal(outcome, environment, toolsModule, llmModule) {
  if (outcome.kind === 'workdir') {
    const ToolArgsError = toolsModule?.ToolArgsError
    if (typeof ToolArgsError === 'function') return new ToolArgsError([`workdir "${outcome.cwd}" is not a directory in environment "${environment}"`])
    return new Error(`workdir "${outcome.cwd}" is not a directory in environment "${environment}"`)
  }
  const message = `bash runs only in POSIX environments; environment "${environment}" runs on ${outcome.platform}`
  const HarnessError = llmModule?.HarnessError
  if (typeof HarnessError === 'function') return new HarnessError(message, 'REMOTE_SHELL_UNSUPPORTED')
  const error = new Error(message)
  error.code = 'REMOTE_SHELL_UNSUPPORTED'
  return error
}

/** Map a background run's rejection onto the job outcome vocabulary. */
function rejectedOutcome(error, signal, environment, llmModule) {
  const HarnessError = llmModule?.HarnessError
  const code = typeof HarnessError === 'function' && error instanceof HarnessError ? error.code : error?.code
  if (code === ENVIRONMENT_RUN_STOPPED || (signal.aborted && error === signal.reason)) {
    return { status: 'killed', detail: `stopped in environment "${environment}"` }
  }
  const message = error?.message ?? String(error)
  if (code !== ENVIRONMENT_OUTCOME_UNKNOWN) return { status: 'failed', detail: message }
  const ended = signal.aborted ? 'before it confirmed that the command stopped' : 'before the command finished'
  return {
    status: 'failed',
    detail: `the connection to environment "${environment}" ended ${ended}, so whether the command still runs there is unknown: ${message}`,
  }
}

/** Add the environment escalation hint to a SANDBOX_UNAVAILABLE refusal. */
export function withEscalationHint(error, escalationModes, llmModule) {
  const HarnessError = llmModule?.HarnessError
  const code = typeof HarnessError === 'function' && error instanceof HarnessError ? error.code : error?.code
  if (!escalationModes.includes('danger-full-access') || code !== 'SANDBOX_UNAVAILABLE') return error
  const message = `${error.message}\n${UNCONFINABLE_HINT}`
  if (typeof HarnessError !== 'function') return error
  const hinted = new HarnessError(message, error.code, { cause: error })
  hinted.name = error.name
  return hinted
}

/** The sandbox facts one result reports, with the remote marker. */
function sandboxFacts(policy, report) {
  if (policy === undefined) return undefined
  if (report === undefined) return { mode: policy.mode, denied: false, remote: true }
  return {
    mode: report.mode,
    denied: report.denied,
    remote: true,
    ...report.enforcement === 'full' ? { enforcement: 'full' } : {},
  }
}

/** The directory a command runs in, as this host names it before the run. */
function requestedDirectory(target, workdir) {
  if (workdir === undefined) return target.cwd ?? '.'
  return posix.isAbsolute(workdir) || target.cwd === undefined ? workdir : posix.join(target.cwd, workdir)
}

/**
 * Build the environment command runners for one plugin context.
 * @param {{ ctx: object, toolsModule?: object, sandboxModule?: object, llmModule?: object, escalationModes: string[], warn: (message: string) => void }} options
 * @returns {{ run: Function, start: Function, escalationEnvironment: Function }}
 */
export function createEnvironmentBashRunners({ ctx, toolsModule, sandboxModule, llmModule, escalationModes, warn }) {
  const remoteSandboxPolicy = sandboxModule?.remoteSandboxPolicy
  const EnvironmentUnavailableError = toolsModule?.EnvironmentUnavailableError
  /** @type {{ environments: object, run: Function } | undefined} */
  let defined

  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['environments'], (scoped) => {
        const environments = scoped?.environments
        if (environments === undefined || typeof environments.define !== 'function') return
        defined = {
          environments,
          run: environments.define(environmentBash, { result: { safeParse: validateOutcome } }),
        }
        if (typeof scoped.effect === 'function') scoped.effect(() => () => { defined = undefined })
      })
    } catch (error) {
      warn(`bash environment runner unavailable: ${error?.message ?? error}`)
    }
  }

  const registered = (target) => {
    if (defined !== undefined) return defined
    const id = target?.id ?? 'unknown'
    if (typeof EnvironmentUnavailableError === 'function') throw new EnvironmentUnavailableError(id)
    const error = new Error(`no execution environment registry is loaded for environment "${id}"`)
    error.code = 'ENVIRONMENT_UNAVAILABLE'
    throw error
  }

  const execute = async (definition, target, signal, command, awaitStop) => {
    if (typeof remoteSandboxPolicy !== 'function') {
      const error = new Error('remote sandbox policy helper is unavailable; refusing to run a policy-carrying command')
      error.code = 'ENVIRONMENT_UNAVAILABLE'
      throw error
    }
    const handle = definition.environments.handle(target.id)
    const sandbox = await remoteSandboxPolicy(
      command.sandboxPolicy,
      target.cwd,
      async () => (await definition.environments.capabilities(handle, { signal })).cwd,
    )
    return definition.run(handle, {
      command: command.command,
      cwd: target.cwd,
      workdir: command.workdir,
      maxBytes: command.maxBytes,
    }, { signal, awaitStop, ...sandbox === undefined ? {} : { sandbox } })
  }

  return {
    async escalationEnvironment(target, signal) {
      const { environments } = registered(target)
      const handle = environments.handle(target.id)
      const directory = target.cwd ?? (await environments.capabilities(handle, { signal })).cwd
      return { name: environments.get(handle).displayName, directory }
    },

    async run(target, signal, call) {
      const definition = registered(target)
      const timeout = new AbortController()
      const timer = setTimeout(() => { timeout.abort(new Error(`timed out after ${call.timeoutMs}ms`)) }, call.timeoutMs)
      let outcome
      try {
        outcome = await execute(definition, target, AbortSignal.any([signal, timeout.signal]), call, false)
      } catch (error) {
        if (signal.aborted || !timeout.signal.aborted) throw error
        const sandbox = sandboxFacts(call.sandboxPolicy, undefined)
        return {
          kind: 'foreground', cwd: requestedDirectory(target, call.workdir), exitCode: null, signal: null,
          timedOut: true, aborted: false, timeoutMs: call.timeoutMs,
          stdout: { text: '', truncated: true }, stderr: { text: '', truncated: false },
          ...sandbox !== undefined ? { sandbox } : {},
        }
      } finally {
        clearTimeout(timer)
      }
      if (outcome.kind !== 'exited') throw refusal(outcome, target.id, toolsModule, llmModule)
      const { sandbox: report, ...exited } = outcome
      const sandbox = sandboxFacts(call.sandboxPolicy, report)
      return {
        ...exited, kind: 'foreground', timedOut: false, aborted: false, timeoutMs: call.timeoutMs,
        ...sandbox !== undefined ? { sandbox } : {},
      }
    },

    start(target, command) {
      return {
        cwd: requestedDirectory(target, command.workdir),
        run: (job) => {
          const definition = registered(target)
          const controller = new AbortController()
          const done = (async () => {
            let outcome
            try {
              outcome = await execute(definition, target, controller.signal, command, true)
            } catch (error) {
              return rejectedOutcome(withEscalationHint(error, escalationModes, llmModule), controller.signal, target.id, llmModule)
            }
            if (outcome.kind !== 'exited') return { status: 'failed', detail: refusal(outcome, target.id, toolsModule, llmModule).message }
            const append = (stream, channel) => {
              job.append(stream.text, { channel, ...stream.truncated ? { gapBefore: true } : {} })
            }
            append(outcome.stdout, 'stdout')
            append(outcome.stderr, 'stderr')
            const sandbox = sandboxFacts(command.sandboxPolicy, outcome.sandbox)
            return processOutcome({
              status: outcome.exitCode === null ? 'killed' : 'completed',
              exitCode: outcome.exitCode,
              signal: outcome.signal,
              ...sandbox !== undefined ? { sandbox } : {},
            }, escalationModes)
          })()
          return { cancel: () => { controller.abort(new Error('the background job was stopped')) }, done }
        },
      }
    },
  }
}
