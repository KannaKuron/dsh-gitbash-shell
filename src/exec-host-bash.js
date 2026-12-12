/**
 * dsh-gitbash-shell/exec-host-bash — the plugin's bash tool on a non-local
 * execution HOST (dsh 0.3.0-rc.1 exec-host API).
 *
 * dsh 0.3.0-rc.1 renamed the remote execution surface: environments became
 * execution hosts (`ctx.execHosts`), the tool execution binding moved from
 * `exec.environment` to `exec.host`, and tool-bash's port moved from
 * `environment.ts` to `exec-host.ts`. The plugin keeps BOTH generations at
 * runtime (0.2.2-rc.5 / 0.2.3-alpha.4 keep the old surface; 0.3.0-rc.1 is the
 * new one), so this module is a deliberate port of the official
 * `exec-host.ts` and `environment-bash.js` is its predecessor.
 *
 * The official host package does not re-export its exec-host runner, so keep
 * this file aligned when `packages/shell/tool-bash/src/exec-host.ts` changes.
 *
 * @module dsh-gitbash-shell/exec-host-bash
 */

import { posix } from 'node:path'
import { processOutcome } from './bash-render.js'

/** The host's rejection of a run whose cancellation it confirmed. */
const EXEC_HOST_RUN_STOPPED = 'EXEC_HOST_RUN_STOPPED'
/** The host's rejection of a run whose connection ended before an answer. */
const EXEC_HOST_OUTCOME_UNKNOWN = 'EXEC_HOST_OUTCOME_UNKNOWN'

/** The same-turn escalation hint for a host that cannot confine a command. */
const UNCONFINABLE_HINT = '[sandbox: no confined mode can run commands on this host — retry this exact command once with '
  + 'sandbox_permissions: danger-full-access + justification; the approval prompt asks the user]'

/**
 * The host-side command function. Mirrors `exec-host.ts` `execHostBash` in
 * dsh 0.3.0-rc.1: sends the command over the host's exec surface and reports
 * the same `exited/workdir/platform` union.
 * @param {{ command: string, cwd: string|undefined, workdir: string|undefined, maxBytes: number }} request
 * @param {object} host - the host ExecHostContext.
 * @returns {Promise<object>}
 */
async function execHostBash(request, host) {
  if (host.platform === 'win32') return { kind: 'platform', platform: host.platform }
  const base = request.cwd ?? host.cwd
  const cwd = request.workdir === undefined ? base : host.path.resolve(base, request.workdir)
  let directory = false
  try {
    directory = (await host.fs.stat(cwd)).isDirectory()
  } catch (_missing) {
    // A missing or unreadable directory is reported as an unusable workdir below.
  }
  if (!directory) return { kind: 'workdir', cwd }
  // A string result counts at most two bytes per UTF-16 code unit, and a code unit never exceeds its UTF-8 bytes; the
  // result also carries `cwd`, whose length is the caller's.
  const budget = Math.max(0, Math.min(request.maxBytes, Math.floor((host.limits.maxMessageBytes - 4096 - 2 * cwd.length) / 4)))
  const tail = (text, discarded) => {
    const bytes = Buffer.from(text, 'utf8')
    if (bytes.length <= budget) return { text, truncated: discarded }
    let start = bytes.length - budget
    // Start at a character boundary: skip UTF-8 continuation bytes.
    while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++
    return { text: bytes.subarray(start).toString('utf8'), truncated: true }
  }
  const result = await host.exec(['/usr/bin/env', 'bash', '-c', request.command], { cwd })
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
 * A minimal runtime validator for the host function's result. The registry
 * only calls `options.result.safeParse(value)`; using our own validator avoids
 * adding a zod dependency to this plugin. The rc.1 outcome union and sandbox
 * object are identical to the alpha.4 environment union this plugin already
 * validated.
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
function refusal(outcome, host, toolsModule, llmModule) {
  if (outcome.kind === 'workdir') {
    const ToolArgsError = toolsModule?.ToolArgsError
    if (typeof ToolArgsError === 'function') return new ToolArgsError([`workdir "${outcome.cwd}" is not a directory on host "${host}"`])
    return new Error(`workdir "${outcome.cwd}" is not a directory on host "${host}"`)
  }
  const message = `bash runs only on POSIX hosts; host "${host}" runs on ${outcome.platform}`
  const HarnessError = llmModule?.HarnessError
  if (typeof HarnessError === 'function') return new HarnessError(message, 'REMOTE_SHELL_UNSUPPORTED')
  const error = new Error(message)
  error.code = 'REMOTE_SHELL_UNSUPPORTED'
  return error
}

/** Map a background run's rejection onto the job outcome vocabulary. */
function rejectedOutcome(error, signal, host, llmModule) {
  const HarnessError = llmModule?.HarnessError
  const code = typeof HarnessError === 'function' && error instanceof HarnessError ? error.code : error?.code
  if (code === EXEC_HOST_RUN_STOPPED || (signal.aborted && error === signal.reason)) {
    return { status: 'killed', detail: `stopped on host "${host}"` }
  }
  const message = error?.message ?? String(error)
  if (code !== EXEC_HOST_OUTCOME_UNKNOWN) return { status: 'failed', detail: message }
  const ended = signal.aborted ? 'before it confirmed that the command stopped' : 'before the command finished'
  return {
    status: 'failed',
    detail: `the connection to host "${host}" ended ${ended}, so whether the command still runs there is unknown: ${message}`,
  }
}

/** Add the host escalation hint to a SANDBOX_UNAVAILABLE refusal. */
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
 * Build the exec-host command runners for one plugin context.
 *
 * Deliberately mirrors `execHostBashRunners(ctx, escalationModes)` from dsh
 * 0.3.0-rc.1; the only extra inputs are the host modules this plugin resolves
 * itself (the official file imports them statically).
 * @param {{ ctx: object, toolsModule?: object, sandboxModule?: object, llmModule?: object, escalationModes: string[], warn: (message: string) => void }} options
 * @returns {{ run: Function, start: Function, escalationHost: Function }}
 */
export function createExecHostBashRunners({ ctx, toolsModule, sandboxModule, llmModule, escalationModes, warn }) {
  const remoteSandboxPolicy = sandboxModule?.remoteSandboxPolicy
  const HostUnavailableError = toolsModule?.HostUnavailableError
  /** @type {{ execHosts: object, run: Function } | undefined} */
  let defined

  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['execHosts'], (scoped) => {
        const execHosts = scoped?.execHosts
        if (execHosts === undefined || typeof execHosts.define !== 'function') return
        defined = {
          execHosts,
          run: execHosts.define(execHostBash, { result: { safeParse: validateOutcome } }),
        }
        if (typeof scoped.effect === 'function') scoped.effect(() => () => { defined = undefined })
      })
    } catch (error) {
      warn(`bash exec-host runner unavailable: ${error?.message ?? error}`)
    }
  }

  const registered = (target) => {
    if (defined !== undefined) return defined
    const id = target?.id ?? 'unknown'
    if (typeof HostUnavailableError === 'function') throw new HostUnavailableError(id)
    const error = new Error(`no execution host registry is loaded for host "${id}"`)
    error.code = 'HOST_UNAVAILABLE'
    throw error
  }

  const execute = async (definition, target, signal, command, awaitStop) => {
    if (typeof remoteSandboxPolicy !== 'function') {
      const error = new Error('remote sandbox policy helper is unavailable; refusing to run a policy-carrying command')
      error.code = 'HOST_UNAVAILABLE'
      throw error
    }
    const handle = definition.execHosts.handle(target.id)
    const sandbox = await remoteSandboxPolicy(
      command.sandboxPolicy,
      target.cwd,
      async () => (await definition.execHosts.capabilities(handle, { signal })).cwd,
    )
    return definition.run(handle, {
      command: command.command,
      cwd: target.cwd,
      workdir: command.workdir,
      maxBytes: command.maxBytes,
    }, { signal, awaitStop, ...sandbox === undefined ? {} : { sandbox } })
  }

  return {
    async escalationHost(target, signal) {
      const { execHosts } = registered(target)
      const handle = execHosts.handle(target.id)
      const directory = target.cwd ?? (await execHosts.capabilities(handle, { signal })).cwd
      return { name: execHosts.get(handle).displayName, directory }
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
