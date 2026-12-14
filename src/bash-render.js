/**
 * dsh-gitbash-shell/bash-render — model-facing rendering for the own bash tool.
 *
 * v0.39.0 (route B): the plugin no longer replaces the host `ctx.shell`
 * executor, so it can no longer mount the OFFICIAL `@deepseek-ai/dsh-tool-bash`
 * module (its every execution goes through `ctx.shell`, which stays PowerShell
 * here). Instead the plugin ships its OWN bash tool whose executor is a private
 * `GitBashSandboxExecutor` instance (never registered as a service), and this
 * file follows `render.ts` of `@deepseek-ai/dsh-tool-bash` for result,
 * promoted and job-read text. The terminal card uses projected process facts
 * because arbitrary command output can end in a convincing status line.
 *
 * The sandbox markers are inlined as the exact strings the official
 * `@deepseek-ai/dsh-sandbox` emits (`packages/sandbox/sandbox/src/escalation.ts`).
 * Inlining is deliberate: the markers are stable display text, and pulling a
 * host package at render time would make the model-facing contract depend on a
 * resolution channel that can be absent on exotic layouts. Drift risk is
 * recorded in the smoke suite (marker-format assertions).
 *
 * @module dsh-gitbash-shell/bash-render
 */

/** The official sandbox-denial marker (escalation.ts:71). */
export function sandboxDenialMarker(mode) {
  return `[sandbox: file access denied under ${mode} mode]`
}

/** A capability warning, not a denial or permission to bypass another denial. */
export function sandboxUnconfinedMarker(mode) {
  return `[sandbox: Git Bash is unconfined on Windows — shell file-write restrictions are NOT enforced (requested mode: ${mode}); official file-tool write/edit policy still applies; never bypass its denial through shell]`
}

/** Include the planned execution boundary even before the job has spawned. */
export function renderBackground(jobId, sandbox) {
  const notes = sandboxNotes(sandbox, [])
  return `started background job ${jobId}${notes.length ? '\n' + notes.join('\n') : ''}`
}

/** The official same-turn escalation hint (escalation.ts:84). */
export function escalationHintMarker(subject) {
  return `[sandbox: escalation available — retry this exact ${subject} once with sandbox_permissions (the narrowest wider mode that suffices) + justification; the approval prompt asks the user]`
}

/** The official escalation targets (escalation.ts:41). */
export const ESCALATION_TARGETS = Object.freeze(['workspace-write', 'danger-full-access'])

/** Append the truncation notice (with the full-output spill path) to a stream's text. */
function streamText(output) {
  if (!output || output.truncated !== true) return output ? output.text : ''
  return `${output.text}\n[output truncated; full output: ${output.spillPath ?? '(unavailable)'}]`
}

/** Everything that must survive in the terminal body, including warnings. */
function foregroundBody(result, escalationModes) {
  const out = streamText(result.stdout)
  const err = streamText(result.stderr)

  let body = out
  if (err.length > 0) {
    // Single newline between sections (stdout usually ends with one already).
    if (body.length > 0 && !body.endsWith('\n')) body += '\n'
    body += `[stderr]\n${err}`
  }
  if (body.length === 0) body = '(no output)'

  const markers = sandboxNotes(result.sandbox, escalationModes)
  // A command may trap SIGTERM and exit 0 after timeout; still report interruption.
  if (result.timedOut) markers.push(`[timed out after ${result.timeoutMs}ms]`)
  if (result.aborted) markers.push('[aborted]')
  // A kill from outside the call (the human stopping its job) is not a
  // command failure: the reason tells the model not to retry.
  if (result.stopped !== undefined) markers.push(`[stopped: ${result.stopped}]`)
  if (markers.length === 0) return body

  if (!body.endsWith('\n')) body += '\n'
  return body + markers.join('\n')
}

// The model normally sees a marker only for a failure. Disambiguate a final
// status-looking line printed by a successful command without changing it.
function exitSuffix({ exitCode, signal }, body) {
  const separator = body.endsWith('\n') ? '' : '\n'
  if (signal != null) return `${separator}[killed by signal: ${signal}]`
  if (exitCode === undefined) return ''
  if (exitCode === 0 && !/(?:^|\n)\[(?:exit code: (?:-?\d+|null)|killed by signal: [^\]\r\n]+)\]$/.test(body.trimEnd())) return ''
  return `${separator}[exit code: ${exitCode}]`
}

/** Model-facing foreground text. A non-zero exit is still a tool result. */
export function renderResult(result, escalationModes = []) {
  const body = foregroundBody(result, escalationModes)
  return body + exitSuffix(result, body)
}

/** Keep the original boundary in JS string units, never a second copy of output. */
export function bashPresentationMeta(value, escalationModes = []) {
  const meta = {}
  for (const key of ['kind', 'cwd']) if (value[key] !== undefined) meta[key] = value[key]
  if (value.kind !== 'foreground') {
    if (value.jobId !== undefined) meta.jobId = value.jobId
    return meta
  }
  for (const key of ['exitCode', 'signal', 'timedOut', 'aborted', 'stopped']) {
    if (value[key] !== undefined) meta[key] = value[key]
  }
  if (value.sandbox?.denied) meta.denied = true
  if (value.sandbox?.runnerFailed) meta.runnerFailed = true
  meta.bodyLength = foregroundBody(value, escalationModes).length
  return meta
}

/** Only remove a suffix at the projected boundary and matching the process
 * facts exactly. Older records or rewritten content retain their full text. */
export function terminalResult(text, meta) {
  if (meta?.kind !== 'foreground' || meta.timedOut !== false || meta.aborted !== false ||
      meta.stopped !== undefined || meta.denied || meta.runnerFailed) return undefined
  const { exitCode, signal, bodyLength } = meta
  if (!Number.isSafeInteger(bodyLength) || bodyLength <= 0 || bodyLength > text.length) return undefined
  const killed = typeof signal === 'string' && signal.length > 0 && exitCode === null
  if (!killed && !(signal === null && Number.isInteger(exitCode))) return undefined
  const output = text.slice(0, bodyLength)
  if (text.slice(bodyLength) !== exitSuffix(meta, output)) return undefined
  return { card: 'terminal', output, ...(killed ? { signal } : { exitCode }) }
}

/**
 * Shape a foreground call that stopped waiting into the text the model sees.
 * Mirrors the official `renderPromoted` (tool-bash render.ts:77) as of dsh
 * 0.2.2-alpha.2: the marker alone — the follow-up guidance now lives in the
 * shared `tool:jobs` system-prompt section, so the older "read newer output
 * with job_output, stop it with job_kill" sentence would duplicate it
 * (upstream simplified this in 0.2.2-alpha.2).
 * @param {{ jobId: string, timeoutMs: number, output: string, sandbox?: object }} promoted
 * @param {string[]} [escalationModes]
 * @returns {string}
 */
export function renderPromoted(promoted, escalationModes = []) {
  const body = promoted.output.length > 0
    ? (promoted.output.endsWith('\n') ? promoted.output : `${promoted.output}\n`)
    : ''
  const text = `${body}[still running after ${promoted.timeoutMs}ms; moved to background job ${promoted.jobId}]`
  const notes = sandboxNotes(promoted.sandbox, escalationModes)
  return notes.length > 0 ? `${text}\n${notes.join('\n')}` : text
}

/**
 * Sandbox facts worth the terminal detail: a runner that never ran the
 * command, or a denial (with the escalation hint this composition offers).
 * Mirrors background.ts:21 `sandboxNotes`.
 */
function sandboxNotes(sandbox, escalationModes) {
  if (sandbox && sandbox.runnerFailed) {
    return [`[sandbox: the sandbox runner itself failed under ${sandbox.mode} mode — the command did not run; this is a sandbox problem, not a command failure]`]
  }
  if (sandbox && sandbox.denied) {
    const notes = [sandboxDenialMarker(sandbox.mode)]
    if (escalationModes.length > 0) notes.push(escalationHintMarker('command'))
    return notes
  }
  if (sandbox?.enforcement === 'unconfined') return [sandboxUnconfinedMarker(sandbox.mode)]
  return []
}

/**
 * Map a settled background process onto the generic job-outcome vocabulary.
 * Mirrors background.ts:44 `processOutcome`.
 * @param {object} proc - the settled process handle.
 * @param {string[]} [escalationModes]
 * @returns {object} the outcome for the `ctx.jobs` registration.
 */
export function processOutcome(proc, escalationModes = []) {
  const base = proc.status === 'killed'
    ? { status: 'killed', detail: proc.signal !== null && proc.signal !== undefined ? `signal: ${proc.signal}` : 'killed before exit' }
    : { status: 'completed', detail: `exit code: ${proc.exitCode === undefined ? 'unknown' : proc.exitCode}` }
  const notes = sandboxNotes(proc.sandbox, escalationModes)
  return notes.length === 0 ? base : { ...base, detail: `${base.detail}; ${notes.join(' ')}` }
}

/**
 * The process's non-consuming stream readers as registry pull sources; they
 * bind lazily because the process is spawned inside the starter, after the
 * registry admitted the job. Mirrors background.ts:67 `processSources`.
 * @param {() => object|undefined} proc - the settled process accessor.
 * @returns {Array<object>} one source per stream, stdout first.
 */
export function processSources(proc) {
  const source = (channel) => ({
    channel,
    read: (fromByte) => {
      const live = proc()
      return live === undefined || !live.observed
        ? { text: '', nextOffset: fromByte, lossy: false }
        : live.observed[channel].readFrom(fromByte)
    },
  })
  return [source('stdout'), source('stderr')]
}

/**
 * The ring chunks of one consuming registry read as the shell tools render a
 * process read: stdout chunks in order, then every stderr chunk in one
 * `[stderr]` section. Mirrors background.ts:86 `ringDelta`.
 * @param {Array<{ channel: string, text: string }>} chunks
 * @returns {string}
 */
export function ringDelta(chunks) {
  const list = Array.isArray(chunks) ? chunks : []
  const out = list.filter((chunk) => chunk.channel !== 'stderr').map((chunk) => chunk.text).join('')
  const err = list.filter((chunk) => chunk.channel === 'stderr').map((chunk) => chunk.text).join('')
  const separator = out.length > 0 && !out.endsWith('\n') ? '\n' : ''
  return out + (err.length > 0 ? `${separator}[stderr]\n${err}` : '')
}

/**
 * Shape the one consuming registry read a foreground call embeds in its
 * result when it stops waiting. Mirrors render.ts:99 `renderJobRead`.
 */
export function renderJobRead(delta, lossy, spillPaths, sandbox, escalationModes = []) {
  const notices = []
  if (lossy) {
    const paths = Array.isArray(spillPaths) ? spillPaths : []
    notices.push(`[some output was dropped from memory; full output: ${paths.length > 0 ? paths.join(', ') : '(unavailable)'}]`)
  }
  notices.push(...sandboxNotes(sandbox, escalationModes))
  if (notices.length === 0) return delta
  return `${delta}${delta.length > 0 && !delta.endsWith('\n') ? '\n' : ''}${notices.join('\n')}`
}

/**
 * Adapt asynchronous shell preparation after job admission without exposing a
 * partial process. Mirrors background.ts:99 `processJob`.
 * @param {(signal: AbortSignal) => Promise<object>} start
 * @param {(proc: object) => object} outcome
 * @returns {{ cancel: (reason: string) => void, done: Promise<object> }}
 */
export function processJob(start, outcome) {
  const controller = new AbortController()
  let process
  const done = (async () => {
    try {
      process = await start(controller.signal)
      try {
        if (controller.signal.aborted) process.kill()
      } finally {
        await process.done
      }
      return outcome(process)
    } catch (error) {
      return {
        status: controller.signal.aborted && process === undefined ? 'killed' : 'failed',
        detail: error instanceof Error ? error.message : String(error),
      }
    }
  })()
  return {
    cancel: (reason) => {
      if (controller.signal.aborted) return
      controller.abort(reason)
      if (process && typeof process.kill === 'function') process.kill()
    },
    done,
  }
}
