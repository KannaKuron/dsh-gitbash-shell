import manifest from '../package.json' with { type: 'json' }
import { problemLog } from './log.js'
import { fenceToolRequest } from './tool-runner.js'
import { hasProgramEntry, usesBindingView } from './tool-face.js'

const OWN = ['bash', 'gitbash_native', 'gitbash_to_native_path']
const ROOT = [...OWN, 'pwsh']
const MODES = ['read-only', 'workspace-write', 'danger-full-access']
const STORAGE = ['active', 'reservedBytes', 'storedBytes', 'quotaBytes', 'retentionHours',
  'protected', 'expired', 'reclaimableBytes', 'limited']

// Missing services and throwing providers are unknown. Never include their
// exceptions in the report: error messages can contain paths or user input.
function observe(read) {
  try { return read() } catch { return undefined }
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

function version(value) {
  return typeof value === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value) ? value : null
}

function counters(keys, source) {
  return Object.fromEntries(keys.map(key => [key, count(observe(() => source?.[key]))]))
}

function rootFace(agent) {
  const tools = agent.ctx.get('tools')
  // Legacy definitions/schemas are program bindings. Only the last committed
  // request header exposes the actual root declarations on that generation.
  // Never assemble a prompt, activate tools or call a private executor here.
  const rows = usesBindingView(tools)
    ? agent.session.requestHeader()?.tools
    : tools?.getAll?.(agent)
  if (!Array.isArray(rows) || rows.some(row => typeof row?.name !== 'string')) return
  return {
    ptc: hasProgramEntry(rows.map(row => row.name)),
    visible: ROOT.filter(name => rows.some(row => row.name === name)),
  }
}

function jobCounts(tracked) {
  if (!tracked.size) return
  let running = 0, finished = 0, includeUnowned = true
  for (const agent of tracked.keys()) {
    // list(owner) includes the registry's shared, unowned bucket. Count it
    // once. No job identifiers, output, progress or labels are needed.
    const owner = agent.id
    if (typeof owner !== 'string' || !owner) return
    const rows = agent.ctx.get('jobs')?.list?.(owner)
    if (!Array.isArray(rows)) return
    for (const row of rows) {
      // Foreground calls are attached until promoted; job_list exposes only
      // detached background jobs.
      if (row.attached === true) continue
      if (row.owner === undefined ? !includeUnowned : row.owner !== owner) continue
      if (row.status === 'running' || row.status === 'stopping') running++
      else if (['completed', 'killed', 'failed'].includes(row.status)) finished++
      else return
    }
    includeUnowned = false
  }
  return { running, finished }
}

/** Synchronous, on-demand projection. No second agent registry or subscriptions. */
export function summarizeAgents(tracked) {
  const registered = Object.fromEntries(OWN.map(name => [name, 0]))
  let visible = Object.fromEntries(ROOT.map(name => [name, 0]))
  let ptc = 0
  const modes = new Set()
  for (const [agent, state] of tracked) {
    for (const name of OWN) {
      const eager = name === 'gitbash_native' && state.native && !state.native.disposed
      if (eager || (state.scope && state.registered?.[name])) registered[name]++
    }
    const root = observe(() => rootFace(agent))
    if (!root) {
      visible = null
      ptc = null
    } else if (visible) {
      for (const name of root.visible) visible[name]++
      if (root.ptc) ptc++
    }
    const mode = observe(() => agent.session && agent.ctx.get('sandboxPolicy')?.resolve({ session: agent.session })?.mode)
    modes.add(MODES.includes(mode) ? mode : null)
  }
  const policy = !modes.size || modes.has(null) ? null : modes.size > 1 ? 'mixed' : modes.values().next().value
  return { agents: tracked.size, registered, visible, ptc, policy, jobs: observe(() => jobCounts(tracked)) }
}

function report({ readBashResolution, readAgents, readStorage }) {
  const ok = observe(() => readBashResolution()?.ok)
  const summary = observe(readAgents)
  const policy = observe(() => summary?.policy)
  return {
    version: version(manifest.version),
    node: version(process.versions.node),
    bashAvailable: typeof ok === 'boolean' ? ok : null,
    agents: count(observe(() => summary?.agents)),
    registered: counters(OWN, observe(() => summary?.registered)),
    visible: counters(ROOT, observe(() => summary?.visible)),
    ptc: count(observe(() => summary?.ptc)),
    policy: MODES.includes(policy) || policy === 'mixed' ? policy : null,
    jobs: counters(['running', 'finished'], observe(() => summary?.jobs)),
    storage: counters(STORAGE, observe(readStorage)),
  }
}

export function mountDiagnostics(ctx, { readBashResolution, readAgents, readStorage } = {}) {
  const path = '/dsh-gitbash-shell/api/diagnostics'
  const handler = (req, res) => {
    const send = (code, data) => {
      const body = JSON.stringify(data)
      res.writeHead(code, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'content-length': Buffer.byteLength(body),
        ...(code === 405 ? { allow: 'GET' } : {}),
      })
      res.end(body)
    }
    if (!fenceToolRequest(req).ok) return send(403, { error: 'forbidden' })
    if (req.method !== 'GET') return send(405, { error: 'method-not-allowed' })
    send(200, report({ readBashResolution, readAgents, readStorage }))
  }
  try {
    ctx.inject(['webServer'], web => {
      try {
        web.effect(() => web.webServer.register({ kind: 'exact', path, handler }), 'dsh-gitbash-shell: diagnostics route')
      } catch { problemLog('[dsh-gitbash-shell] diagnostics route unavailable') }
    })
  } catch { problemLog('[dsh-gitbash-shell] diagnostics wiring unavailable') }
}
