import { registerExperimentalTool } from './experimental-tools.js'
import { nativeChoice } from './tool-routing.js'
import { createNativeExecutor } from './native-executor.js'
import { OUTPUT_TERMINATIONS } from './native-output.js'
import { processJob, processSources, ringDelta, renderJobRead } from './bash-render.js'

/** The stable model-facing name shared by the eager slot and the real module. */
export const NATIVE_TOOL_NAME = 'gitbash_native'

/** The model-facing description shared by the eager slot and the real module. */
export const NATIVE_TOOL_DESCRIPTION = `Choose this tool BEFORE execution for a Windows .exe needing ${nativeChoice}. `
  + 'Direct managed execution. Pass typed arguments, never a shell command. Use an offered shell for pipelines, expansion and redirection. No user env, implicit scripts or .cmd/.bat wrappers. '
  + 'Prefer producer UTF-8. Declare gbk or utf16le only when known. In PTC use the offered SDK binding inside run_code. '
  + 'Requires resolved danger-full-access. Stop on denial. Preserve producer exit on decoding or storage errors and never blindly repeat side effects.'

const typedPath = () => ({ type: 'object', additionalProperties: false, properties: {
  kind: { type: 'string', const: 'path', required: true }, value: { type: 'string', required: true },
} })

/** defineTool's AUTHOR property-map, not a raw object-root JSON schema. */
export function nativeParameters({ background = false, promote = false } = {}) {
  return {
    description: { type: 'string', required: true, description: 'Short description of the intended native operation.' },
    executable: { ...typedPath(), required: true, description: 'Absolute native .exe path. MSYS paths translate only in kind:path values. Bare commands, scripts, .cmd and .bat are unsupported.' },
    argv: { type: 'array', required: true, items: { type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', enum: ['literal', 'path'], required: true }, value: { type: 'string', required: true },
    } }, description: 'Each literal is passed unchanged (including /all, /c, quotes and empty strings); each path must be absolute and is explicitly translated to native Windows spelling. No shell expansion.' },
    cwd: { ...typedPath(), description: 'Absolute typed working directory; omitted means the agent workspace.' },
    entrypoint: { type: 'string', enum: ['native', 'interpreter'], description: 'Default native. Known interpreters require explicit interpreter. Their own command language/quoting is not made safe by direct argv; no automatic script wrapper.' },
    timeoutMs: { type: 'number', description: promote ? 'Foreground wait deadline, default 120000ms, capped at 600000ms; expiry promotes the managed process to a job. Not accepted with run_in_background.' : 'Kill deadline, default 120000ms, capped at 600000ms. Not accepted with run_in_background.' },
    ...(background ? { run_in_background: { type: 'boolean', description: 'Use existing managed Jobs; collect with job_output, stop with job_kill. No tool deadline. Requires an attached job controller.' } } : {}),
    stdoutEncoding: { type: 'string', enum: ['utf8', 'gbk', 'utf16le', 'raw'], description: 'Known producer stdout encoding, default utf8. raw preserves unknown/mixed bytes without claiming reliable text. No auto detection.' },
    stderrEncoding: { type: 'string', enum: ['utf8', 'gbk', 'utf16le', 'raw'], description: 'Known producer stderr encoding, independently selected; default utf8.' },
    errors: { type: 'string', enum: ['replace', 'strict'], description: 'Default replace; strict records decoding failures separately from actual command exit. Never rerun a side-effecting command merely because output decoding failed.' },
  }
}

const streamSchema = { type: 'object', additionalProperties: false, properties: {
  text: { type: 'string', required: true }, truncated: { type: 'boolean', required: true }, spillPath: { type: 'string' },
} }
// Core's author DSL supports integer, not numeric minimum keywords; the
// adapter owns non-negative counters and budget validation before execution.
const byteCount = () => ({ type: 'integer', required: true })
const factBoolean = () => ({ type: 'boolean', required: true })
const outputErrorSchema = { type: 'object', additionalProperties: false, properties: {
  code: { type: 'string', required: true }, message: { type: 'string', required: true },
} }
const normalizedEncoding = ['utf-8', 'gbk', 'utf-16le', 'raw']
const artifactSchema = kind => ({ type: 'object', additionalProperties: false, properties: {
  kind: { type: 'string', const: kind, required: true },
  encoding: { type: 'string', ...(kind === 'decoded' ? { const: 'utf-8' } : { enum: normalizedEncoding }), required: true },
  path: { type: 'string' }, bytes: byteCount(), complete: factBoolean(), capReached: factBoolean(), error: outputErrorSchema,
} })
const streamFactsSchema = { type: 'object', additionalProperties: false, properties: {
  encoding: { type: 'string', enum: normalizedEncoding, required: true },
  errors: { type: 'string', enum: ['replace', 'strict'], required: true },
  rawBytes: byteCount(), decodedUtf8Bytes: byteCount(), rawCursor: byteCount(), decodedCursor: byteCount(),
  reliableText: factBoolean(), lossy: factBoolean(), complete: factBoolean(), sourceComplete: factBoolean(),
  aborted: factBoolean(), settled: factBoolean(),
  termination: { type: 'string', enum: OUTPUT_TERMINATIONS },
  decodeError: outputErrorSchema, streamError: outputErrorSchema, storageError: outputErrorSchema,
  artifact: { type: 'object', additionalProperties: false, required: true, properties: {
    raw: artifactSchema('raw'), decoded: artifactSchema('decoded'),
  } },
  retainedMaxBytes: byteCount(),
} }
// Explicit current adapter DTO, including the two executor-owned degradation
// branches. Optional undefined projection never admits arbitrary output fields.
export const NATIVE_OUTPUT_FACTS_SCHEMA = { oneOf: [
  { type: 'object', additionalProperties: false, properties: {
    stdout: { ...streamFactsSchema, required: true }, stderr: { ...streamFactsSchema, required: true },
    budget: { type: 'object', additionalProperties: false, required: true, properties: {
      maxTotalBytes: byteCount(), reservedMemoryBytes: byteCount(), artifactBytes: byteCount(), maxArtifactBytes: byteCount(),
    } },
  } },
  { type: 'object', additionalProperties: false, properties: { unavailable: { type: 'boolean', const: true, required: true } } },
  { type: 'object', additionalProperties: false, properties: {
    projectionError: { type: 'string', required: true }, reliableText: { type: 'boolean', const: false, required: true },
  } },
] }
const sandboxSchema = { type: 'object', additionalProperties: false, properties: {
  mode: { type: 'string', const: 'danger-full-access', required: true }, denied: { type: 'boolean', const: false, required: true },
} }
const encodingSchema = { type: 'object', additionalProperties: false, properties: {
  stdoutEncoding: { type: 'string', enum: ['utf8', 'gbk', 'utf16le', 'raw'], required: true },
  stderrEncoding: { type: 'string', enum: ['utf8', 'gbk', 'utf16le', 'raw'], required: true },
  errors: { type: 'string', enum: ['replace', 'strict'], required: true },
} }
export const NATIVE_OUTPUT_SCHEMA = {
  oneOf: [
    { type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', const: 'foreground', required: true }, cwd: { type: 'string', required: true },
      status: { type: 'string', enum: ['running', 'completed', 'killed'], required: true }, exitCode: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
      signal: { required: true, oneOf: [{ type: 'string' }, { type: 'null' }] },
      timedOut: { type: 'boolean', required: true }, aborted: { type: 'boolean', required: true }, timeoutMs: { type: 'number', required: true },
      stdout: { ...streamSchema, required: true }, stderr: { ...streamSchema, required: true },
      sandbox: { ...sandboxSchema, required: true }, outputFacts: { ...NATIVE_OUTPUT_FACTS_SCHEMA, required: true },
    } },
    { type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', enum: ['background', 'promoted'], required: true }, cwd: { type: 'string', required: true },
      jobId: { type: 'string', required: true }, timeoutMs: { type: 'number' }, output: { type: 'string' },
      encoding: { ...encodingSchema, required: true },
    } },
  ],
}

/** The present-call card shared by the eager slot and the real module. */
export function presentNativeCall(args) {
  return { card: 'generic', title: args.description, kind: 'execute', content: [{ type: 'text', text: args.executable.value }] }
}

/**
 * Build one full tool definition through the HOST's own defineTool. Both the
 * eager slot (agent/created) and the real native module use this exact
 * builder, so their name/description/parameters/output stay byte-identical.
 * @param {{ toolsModule: object, background: boolean, execute: Function }} options
 */
export function nativeToolDefinition({ toolsModule, background = false, execute }) {
  if (typeof toolsModule?.defineTool !== 'function') throw new Error('gitbash_native: host defineTool capability unavailable')
  return toolsModule.defineTool({
    name: NATIVE_TOOL_NAME,
    description: NATIVE_TOOL_DESCRIPTION,
    parameters: nativeParameters({ background, promote: background }),
    output: { schema: NATIVE_OUTPUT_SCHEMA, render: (_args, value) => [{ type: 'text', text: renderNativeResult(value) }], presentationMeta: (_args, value) => ({ cwd: value.cwd }) },
    execute,
    presentCall: presentNativeCall,
  })
}

function streamDetail(name, stream, facts, includeFiles) {
  const notes = []
  const { raw, decoded } = facts?.artifact ?? {}
  const error = issue => `${issue.code}: ${issue.message}`
  if (facts?.encoding === 'raw') notes.push(`raw (${facts.rawBytes} bytes)`)
  if (facts?.decodeError) {
    const action = facts.errors === 'strict' ? 'strict decoding failed' : 'invalid bytes replaced'
    notes.push(`${facts.encoding} ${action} (${error(facts.decodeError)})`)
  }
  if (facts?.storageError) notes.push(`storage failed (${error(facts.storageError)})`)
  if (facts?.streamError) notes.push(`stream failed (${error(facts.streamError)})`)
  if (facts?.aborted) notes.push('capture aborted')
  if (facts?.termination && facts.termination !== 'end') notes.push(facts.termination)
  // Core maps every lossy read to truncated, including raw and decode errors.
  // Report additional tail loss only when decoded bytes were actually omitted.
  if ((stream.truncated || facts?.lossy) && (!notes.length || facts?.decodedUtf8Bytes > Buffer.byteLength(stream.text))) notes.push('truncated')
  if (!notes.length && (facts?.complete === false || facts?.reliableText === false)) notes.push('incomplete output')
  if (decoded?.capReached) notes.push('decoded file limit reached')
  if (raw?.capReached) notes.push('raw file limit reached')
  const warning = notes.length > 0
  if (!warning && !includeFiles) return
  const fullText = decoded && !decoded.complete ? undefined : stream.spillPath ?? decoded?.path
  if (fullText && raw?.path === fullText) notes.push(`full output and original bytes share one file: ${fullText}`)
  else {
    if (fullText) notes.push(`full output: ${fullText}`)
    else if (decoded?.path) notes.push(`partial text: ${decoded.path}`)
    if (raw?.path) notes.push(`${raw.complete ? 'full' : 'partial'} raw: ${raw.path}`)
  }
  if (!notes.length) return
  if (!fullText && !(raw?.complete && raw.path)) notes.push('full output unavailable')
  return { text: `${name}: ${notes.join('; ')}`, warning }
}

// Both foreground rendering and job_output use the producer's actual outcome.
// Keep the full structured facts on the SDK value, independent of this summary.
function nativeDetail(value, includeFiles = false) {
  const parts = [value.status === 'running' ? 'running' : `exit code: ${value.exitCode ?? 'unknown'}`]
  if (value.status === 'killed') parts.push('killed')
  if (value.signal) parts.push(`signal: ${value.signal}`)
  if (value.timedOut) parts.push(`timed out after ${value.timeoutMs}ms`)
  if (value.aborted) parts.push('aborted')
  const facts = value.outputFacts
  const diagnostics = [], saved = []
  if (facts?.projectionError !== undefined) diagnostics.push(`output facts unavailable: ${facts.projectionError}`)
  else if (!facts || facts.unavailable) diagnostics.push('output facts unavailable')
  for (const name of ['stdout', 'stderr']) {
    const note = streamDetail(name, value[name], facts?.[name], includeFiles)
    if (!note) continue
    if (note.warning) diagnostics.push(note.text)
    else saved.push(note.text)
  }
  parts.push(...diagnostics, ...saved)
  if (diagnostics.length) parts.push('do not blindly retry the command')
  return parts.join('; ').replace(/[\r\n]+/g, ' ')
}

export function renderNativeResult(value) {
  if (value.kind !== 'foreground') {
    const state = value.kind === 'promoted' ? `continues after ${value.timeoutMs}ms wait` : 'admitted to managed Jobs'
    const header = `Native command ${state}; job id: ${value.jobId}. Collect with job_output, stop with job_kill.`
    return value.output ? `${header}\n${value.output}` : header
  }
  let body = value.stdout.text
  if (value.stderr.text) body += `${body && !body.endsWith('\n') ? '\n' : ''}[stderr]\n${value.stderr.text}`
  return `${body}${body && !body.endsWith('\n') ? '\n' : ''}[${nativeDetail(value)}]`
}

/** One per-agent module. Host packages and the shared path translator are injected. */
export function createNativeToolModule(deps) {
  if (typeof deps.toolsModule?.defineTool !== 'function') throw new Error('gitbash_native: host defineTool capability unavailable')
  return {
    inject: ['tools', 'subprocess', 'shellEnv'],
    apply(ctx) {
      const executor = createNativeExecutor(ctx, deps)
      // No Config gates here: this module is mounted by hand in an agent scope
      // (`scope.ctx.plugin({...module})`), so row/executor Config fields are
      // unreachable and would read as permanently-on dead switches. Background
      // follows the job registry's presence alone; the user-level kill switch
      // is experimentalNative (the official tool-bash keeps its own live
      // enableRunInBackground/promoteOnTimeout on its row).
      const definition = (background) => {
        // In eager-slot mode the schema was fixed at agent/created; the real
        // module must keep the exact same background surface instead of
        // re-deriving it from a jobs service that may have arrived later.
        const startJob = (jobs, request, exec, attached = false) => {
          let proc
          const delivery = { background: request.run_in_background === true }
          const jobContract = typeof jobs.detach === 'function'
          const id = jobs.start({ kind: 'gitbash-native', label: request.description,
            ...(jobContract ? { description: request.description } : {}),
            ...(jobContract && exec.callId !== undefined ? { toolCall: { callId: exec.callId, rootCallId: exec.rootCallId } } : {}),
            ...(attached && jobContract ? { attached: true } : {}),
            ...(exec.agent ? { owner: exec.agent.id } : {}), output: processSources(() => proc),
            run: () => processJob(async signal => {
              proc = await executor.execute(request, exec, { signal, onExpiry: 'none', delivery })
              return proc
            }, async started => {
              // done has already sealed decoding and released this operation's scope.
              const result = await started.result()
              // job_output includes terminal detail even after consuming the ring.
              return { status: result.status === 'killed' ? 'killed' : 'completed', detail: nativeDetail(result, delivery.background) }
            }),
          })
          return { id, process: () => proc, delivery }
        }
        const execute = async (args, exec) => {
          // prepare resolves policy BEFORE ensure/path/env/artifact work.
          const request = await executor.prepare(args, exec)
          exec.signal?.throwIfAborted()
          if (request.run_in_background && !background) throw new Error('run_in_background is unavailable or disabled; this request was not executed')
          // Resolve exactly once at admission, not at registration. Keep this
          // instance for every subsequent wait/read/kill, even across reloads.
          const jobs = background ? ctx.get('jobs') : undefined
          if (background && !jobs) throw new Error('background jobs unavailable: Jobs service missing; this request was not executed')
          if (request.run_in_background) {
            const attached = startJob(jobs, request, exec)
            return { kind: 'background', jobId: attached.id, cwd: request.cwd, encoding: request.output }
          }
          if (background) {
            // No retry/fallback around admission: a host throwing after starting a
            // producer must not cause a second execution of a side-effecting call.
            const attached = startJob(jobs, request, exec, true)
            const owner = exec.agent?.id
            const release = (settled) => {
              if (settled.status !== 'running' && settled.status !== 'stopping') jobs.remove(attached.id, owner)
              else if (typeof jobs.detach === 'function') jobs.detach(attached.id, owner)
            }
            let view
            try { view = await jobs.wait(attached.id, executor.waitBudget(request), owner, exec.signal) }
            catch (error) {
              jobs.kill(attached.id, owner, 'tool call aborted')
              release(await jobs.wait(attached.id, 10000, owner))
              throw error
            }
            if (view.status === 'running' || view.status === 'stopping') {
              if (!attached.process()) {
                jobs.kill(attached.id, owner, 'timed out during native preparation')
                release(await jobs.wait(attached.id, 10000, owner))
                throw new Error(`native preparation timed out; job ${attached.id} was cancelled, inspect job_output before retrying`)
              }
              if (typeof jobs.detach === 'function') jobs.detach(attached.id, owner)
              attached.delivery.background = true
              const read = jobs.read(attached.id, owner)
              // A ring eviction can report gapBefore even when its pull source
              // was lossless. This consuming read must preserve both loss facts.
              const lostOutput = read.lossy || read.chunks.some(chunk => chunk.gapBefore)
              return { kind: 'promoted', jobId: attached.id, cwd: request.cwd, timeoutMs: request.timeoutMs,
                output: renderJobRead(ringDelta(read.chunks), lostOutput, read.job?.output?.spillPaths), encoding: request.output }
            }
            jobs.remove(attached.id, owner)
            if (!attached.process()) throw new Error(view.detail ?? 'native preparation failed before a process handle was available')
            return { kind: 'foreground', ...await attached.process().result() }
          }
          const proc = await executor.execute(request, exec)
          return { kind: 'foreground', ...await proc.result() }
        }
        return nativeToolDefinition({ toolsModule: deps.toolsModule, background, execute })
      }
      const slot = deps.slot
      if (slot) {
        // EAGER SLOT (issue #38): the stable registration already exists from
        // agent/created. Never register a second definition; install the real
        // executor behind the same name/schema/description so the model-facing
        // tool face does not change between steps.
        slot.install(definition(slot.background))
        return
      }
      let currentJobs
      const refresh = registerExperimentalTool(ctx, () => definition(currentJobs !== undefined), deps.experimentalEnabled, {
        registrationSlot: deps.registrationSlot,
        scope: deps.scope, log: deps.log, warn: deps.warn, onRegistrationChange: deps.onRegistrationChange, mountSignal: deps.mountSignal,
      })
      ctx.inject(['jobs'], jobCtx => {
        const binding = currentJobs = jobCtx.jobs
        refresh()
        jobCtx.effect(() => () => {
          if (currentJobs !== binding) return
          currentJobs = undefined
          if (ctx.fiber?.state === 2) refresh()
        })
      })
    },
  }
}
