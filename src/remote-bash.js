/** Shared remote protocol. The daemon receives remoteBash as source, so it must have no free module bindings. */
import { posix } from 'node:path'
import { processOutcome } from './bash-render.js'

async function remoteBash(request, host) {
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

/** Both registries consume the same safeParse result union. */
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

export function escalationHint(error, escalationModes, llmModule, where) {
  const UNCONFINABLE_HINT = '[sandbox: no confined mode can run commands ' + where + ' — retry this exact command once with '
  + 'sandbox_permissions: danger-full-access + justification; the approval prompt asks the user]'
  const HarnessError = llmModule?.HarnessError
  const code = error?.code
  if (!escalationModes.includes('danger-full-access') || code !== 'SANDBOX_UNAVAILABLE') return error
  const message = `${error.message}\n${UNCONFINABLE_HINT}`
  if (typeof HarnessError !== 'function') return error
  const hinted = new HarnessError(message, error.code, { cause: error })
  hinted.name = error.name
  return hinted
}

export function remoteRunners({ ctx, toolsModule, sandboxModule, llmModule, escalationModes, warn }, adapter) {
  const { service, unavailable, unavailableCode, label, location, platform, stopped, unknown, escalation, withEscalationHint } = adapter
  const remoteSandboxPolicy = sandboxModule?.remoteSandboxPolicy
  let defined
  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject([service], scoped => {
        const registry = scoped?.[service]
        if (typeof registry?.define !== 'function') return
        const binding = { registry, run: registry.define(remoteBash, { result: { safeParse: validateOutcome } }) }
        defined = binding
        if (typeof scoped.effect === 'function') scoped.effect(() => () => { if (defined === binding) defined = undefined })
      })
    } catch (error) { warn(`bash ${label} runner unavailable: ${error?.message ?? error}`) }
  }

  function registered(target) {
    if (defined) return defined
    const id = target?.id ?? 'unknown'
    const Unavailable = toolsModule?.[unavailable]
    if (typeof Unavailable === 'function') throw new Unavailable(id)
    const error = new Error(`no execution ${label} registry is loaded for ${label} "${id}"`)
    error.code = unavailableCode
    throw error
  }

  function refusal(outcome, id) {
    if (outcome.kind === 'workdir') {
      const message = `workdir "${outcome.cwd}" is not a directory ${location} "${id}"`
      const ToolArgsError = toolsModule?.ToolArgsError
      return typeof ToolArgsError === 'function' ? new ToolArgsError([message]) : new Error(message)
    }
    const message = `bash runs only ${platform}; ${label} "${id}" runs on ${outcome.platform}`
    const HarnessError = llmModule?.HarnessError
    if (typeof HarnessError === 'function') return new HarnessError(message, 'REMOTE_SHELL_UNSUPPORTED')
    const error = new Error(message)
    error.code = 'REMOTE_SHELL_UNSUPPORTED'
    return error
  }

  function rejectedOutcome(error, signal, id) {
    const code = error?.code
    if (code === stopped || (signal.aborted && error === signal.reason)) {
      return { status: 'killed', detail: `stopped ${location} "${id}"` }
    }
    const message = error?.message ?? String(error)
    if (code !== unknown) return { status: 'failed', detail: message }
    const ended = signal.aborted ? 'before it confirmed that the command stopped' : 'before the command finished'
    return {
      status: 'failed',
      detail: `the connection to ${label} "${id}" ended ${ended}, so whether the command still runs there is unknown: ${message}`,
    }
  }

  const execute = async (definition, target, signal, command, awaitStop) => {
    if (typeof remoteSandboxPolicy !== 'function') {
      const error = new Error('remote sandbox policy helper is unavailable; refusing to run a policy-carrying command')
      error.code = unavailableCode
      throw error
    }
    const handle = definition.registry.handle(target.id)
    const sandbox = await remoteSandboxPolicy(
      command.sandboxPolicy,
      target.cwd,
      async () => (await definition.registry.capabilities(handle, { signal })).cwd,
    )
    return definition.run(handle, {
      command: command.command,
      cwd: target.cwd,
      workdir: command.workdir,
      maxBytes: command.maxBytes,
    }, { signal, awaitStop, ...sandbox === undefined ? {} : { sandbox } })
  }

  return {
    async [escalation](target, signal) {
      const { registry } = registered(target)
      const handle = registry.handle(target.id)
      const directory = target.cwd ?? (await registry.capabilities(handle, { signal })).cwd
      return { name: registry.get(handle).displayName, directory }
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
      if (outcome.kind !== 'exited') throw refusal(outcome, target.id)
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
              return rejectedOutcome(withEscalationHint(error, escalationModes, llmModule), controller.signal, target.id)
            }
            if (outcome.kind !== 'exited') return { status: 'failed', detail: refusal(outcome, target.id).message }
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
