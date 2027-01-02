import { GIT_BASH_DOWNLOAD_URL, resolveGitBashCached } from './bash-path.js'
import {
  cancelToolJob, clearToolJob, currentToolJob, defaultRunnerIo, fenceToolRequest,
  probeToolchain, readJsonBody, startToolJob,
} from './tool-runner.js'
import { debugLog, problemLog } from './log.js'

const TAG = '[gitbash-shell]'

function send(res, code, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

function statusHandler(readConfiguredBashPath) {
  // 常规读取复用缓存；用户显式复查时绕过缓存。
  const read = (fresh = false) => {
    const resolution = resolveGitBashCached({ configured: readConfiguredBashPath(), fresh })
    return {
      ok: resolution.ok,
      platform: process.platform,
      resolved: resolution.path,
      root: resolution.root,
      source: resolution.source,
      configured: resolution.configured,
      tried: resolution.tried,
      downloadUrl: GIT_BASH_DOWNLOAD_URL,
      settingsHint: 'Settings -> Plugins -> dsh-gitbash-shell -> "Git Bash path"',
    }
  }
  return (req, res) => {
    let fresh = false
    try { fresh = new URL(req.url, 'http://localhost').searchParams.get('fresh') === '1' } catch {}
    send(res, 200, read(fresh))
  }
}

// 安装有副作用：请求须先过本机同源检查，软件 ID 只能来自内置目录。
function toolsHandler() {
  const io = defaultRunnerIo()
  const snapshot = () => {
    const job = currentToolJob()
    if (!job) return null
    return {
      id: job.id, action: job.action, total: job.total, done: job.done,
      current: job.current, finished: job.finished, results: job.results.slice(),
      // v0.43.0 (issue #35): elapsed time, the freshest winget line,
      // and the cancelled state, so the card can show them.
      startedAt: job.startedAt, currentSince: job.currentSince,
      lastOutput: job.lastOutput, cancelled: job.cancelled === true,
    }
  }
  return async (req, res) => {
    const fence = fenceToolRequest(req)
    if (!fence.ok) {
      problemLog(TAG + ' toolchain request refused (' + fence.reason + ')')
      send(res, 403, { error: 'forbidden', reason: fence.reason })
      return
    }
    let query = new URLSearchParams()
    try { query = new URL(req.url || '/', 'http://localhost').searchParams } catch { /* keep empty */ }
    const method = String(req.method || 'GET').toUpperCase()
    try {
      if (method === 'POST') {
        const action = query.get('action') || ''
        if (action === 'cancel') {
          // v0.43.0 (issue #35): kill the in-flight tree, mark the rest
          // skipped. The cancelled job stays current until finished so
          // the card can show what happened; `clear` then forgets it.
          cancelToolJob('')
          send(res, 200, { ok: true, job: snapshot() })
          return
        }
        if (action === 'clear') {
          clearToolJob('')
          send(res, 200, { ok: true, job: null })
          return
        }
        if (action !== 'run') { send(res, 400, { error: 'bad-action', action }); return }
        const body = await readJsonBody(req)
        if (!body) { send(res, 400, { error: 'bad-request' }); return }
        const started = startToolJob(io, body)
        if (!started.started) {
          send(res, 409, { error: 'busy', job: snapshot() })
          return
        }
        send(res, 202, { ok: true, job: snapshot() })
        return
      }
      // The cheap poll: while a job runs the card only needs its progress,
      // not another three winget invocations.
      if (query.get('job') === '1') { send(res, 200, { job: snapshot() }); return }
      const status = await probeToolchain(io)
      send(res, 200, { ...status, job: snapshot() })
    } catch (error) {
      send(res, 500, { error: 'internal', detail: String((error && error.message) || error) })
    }
  }
}

export function mountWebRoutes(ctx, readConfiguredBashPath) {
  try {
    ctx.inject(['webServer'], (wctx) => {
      // 两条路由独立注册和释放，一条失败不影响另一条。
      const mount = (route, createHandler) => {
        try {
          const handler = createHandler()
          const dispose = wctx.webServer.register({ kind: 'prefix', path: route, handler })
          wctx.effect(() => dispose, 'dsh-gitbash-shell: ' + route)
          debugLog(TAG + ' route active at ' + route)
        } catch (error) {
          problemLog(TAG + ' route ' + route + ' failed: ' + (error?.message ?? error))
        }
      }
      mount('/dsh-gitbash-shell/api/status', () => statusHandler(readConfiguredBashPath))
      mount('/dsh-gitbash-shell/api/tools', toolsHandler)
    })
  } catch (error) {
    problemLog(TAG + ' route wiring failed: ' + (error?.message ?? error))
  }
}
