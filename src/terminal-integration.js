import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { adoptTerminalShell, terminalAdoptReport } from './terminal-shell.js'
import { adoptTerminalBundlePatch, detectTerminalBundle, detectTerminalPanelState, terminalBundleReport, terminalDialect } from './terminal-bundle.js'
import { resolveHostModule } from './bash-tool.js'
import { debugLog, problemLog } from './log.js'
const TAG = '[gitbash-shell]'

// ── dsh-better-sidebar shell cooperation ───────────────────────────────────
//
// dsh-better-sidebar (v0.15.2+) resolves its terminal shell PER OPEN: a
// settings-page `terminalShell` value wins over the yaml/plugin default
// (their own words: "values here win for terminals opened afterwards").
// So this plugin adopts that official runtime seam — zero upstream change,
// no restart needed — and points the sidebar's UI terminal tabs AND the
// model-facing terminal_* tools at Git Bash on Windows. The plugin TAKES
// OVER the pref unconditionally while installed (a value set elsewhere is
// overwritten at every boot — that is the contract); the previous value is
// captured and restored on disposal (reload/update/uninstall), so removing
// this plugin returns the sidebar to what it was before.

// The settings namespace is the row id in dsh-better-sidebar's own bundle
// patch (`- id: better-sidebar`; verified against the published 0.25.0
// tarball) — NOT the npm package name. Using the package name made
// settings.describe() never match and every takeover silently no-op with one
// "unavailable" log line (issue #25, Bug 3).
const SIDEBAR_NS = 'better-sidebar'
const SIDEBAR_TRIES = 12
const SIDEBAR_RETRY_MS = 1500

/**
 * Reconcile the better-sidebar `terminalShell` takeover with the adoptSidebar
 * setting (v0.15.0, default ON). ON writes our bashPath (remembering what was
 * there before); OFF restores that previous value — but only while the current
 * value is still ours, so a user's manual choice is never clobbered. The
 * polling keeps the original ready-wait behavior: at boot the settings
 * service may not be provided yet when this row's apply runs. Never throws.
 *
 * `readAdopt` is apply()'s live gate getter (`() => liveSettings.
 * adoptSidebar()`), passed in because this module-level helper cannot see
 * that scope-local reader itself (v0.24.2 regression fix — referencing
 * `liveSettings` here threw `ReferenceError: liveSettings is not defined`
 * from `run()` and aborted the whole plugin mount).
 */
export function adoptSidebarShell(ctx, bashPath, readAdopt) {
  let adopted = false
  let previous = ''
  let tried = 0
  let timer = null
  let closed = false
  let serial = Promise.resolve()
  /* better-sidebar 0.32 dropped `terminalShell` from its row Config; its
     terminal now takes the shell from the terminal service's browser-local
     preference. Writing the retired field makes the loader reject the update
     ("Config field terminalShell is not volatile") on every boot. Probe the
     live schema first: no field means there is nothing to adopt host-side, so
     the client half owns the new channel and this helper stays silent. */
  const legacySidebarShellSupported = () => {
    const settings = ctx.get('settings')
    if (!settings || typeof settings.describe !== 'function') return null
    try {
      const entry = settings.describe().find((row) => row && row.ns === SIDEBAR_NS)
      if (!entry) return false
      const fields = entry.schema && entry.schema.dict
      if (fields && typeof fields === 'object') return Object.prototype.hasOwnProperty.call(fields, 'terminalShell')
      return !!entry.value && typeof entry.value === 'object' && Object.prototype.hasOwnProperty.call(entry.value, 'terminalShell')
    } catch { return null }
  }
  const readShell = () => {
    const settings = ctx.get('settings')
    if (!settings || typeof settings.update !== 'function') return null
    try {
      if (typeof settings.describe !== 'function') return null
      const entry = settings.describe().find((row) => row && row.ns === SIDEBAR_NS)
      const value = entry?.value
      return value && typeof value.terminalShell === 'string' ? value.terminalShell : ''
    } catch { return null }
  }
  const restore = async () => {
    if (!adopted) return
    const now = readShell()
    if (now === null) return
    // The user may have selected another shell since our takeover.
    if (now === bashPath) {
      await ctx.get('settings').update(SIDEBAR_NS, { terminalShell: previous })
      debugLog(TAG + " better-sidebar shell restored ('" + previous + "')")
    }
    adopted = false
  }
  const reconcileSidebar = async (desired) => {
    const current = readShell()
    if (current === null) return false
    if (!desired) { await restore(); return true }
    if (adopted || current === bashPath) return true
    previous = current
    await ctx.get('settings').update(SIDEBAR_NS, { terminalShell: bashPath })
    adopted = true
    debugLog(TAG + ' dsh-better-sidebar terminal shell -> Git Bash (' + bashPath + ')')
    return true
  }
  const run = () => {
    if (closed) return serial
    if (legacySidebarShellSupported() === false) {
      if (readAdopt() === true) debugLog(TAG + ' better-sidebar has no terminalShell field (0.32+); the terminal service preference is used instead')
      return serial
    }
    if (timer) { clearTimeout(timer); timer = null }
    serial = serial.then(async () => {
      if (closed) return
      tried += 1
      const ok = await reconcileSidebar(readAdopt())
      if (ok || closed) return
      if (tried < SIDEBAR_TRIES) timer = setTimeout(run, SIDEBAR_RETRY_MS)
      else problemLog(TAG + ' better-sidebar shell adoption skipped: settings unavailable')
    }).catch((error) => {
      problemLog(TAG + ' better-sidebar shell adoption unavailable: ' + (error?.message ?? error))
    })
    return serial
  }
  try {
    ctx.on('loader/volatile-update', (paths) => {
      if (!Array.isArray(paths) || !paths.some((path) => Array.isArray(path) && path[0] === 'adoptSidebar')) return
      tried = 0
      void run()
    })
  } catch { /* a diagnostic context may have no event service */ }
  ctx.effect(() => async () => {
    closed = true
    if (timer) clearTimeout(timer)
    await serial
    await restore()
  }, 'dsh-gitbash-shell: sidebar shell revert')
  return run()
}

export function mountTerminalEditor(ctx, liveSettings, readBashResolution) {
  // ── OFFICIAL sidebar terminal adoption (v0.29.0, task-25) ──────────────
  // User report: dsh's own "new terminal" started WSL, because
  // `terminal-controller` falls back to the execution environment's default
  // shell and on that machine PATH's `bash` is the System32 WSL launcher.
  // The settings service CANNOT be used here (measured: `shell` is not a
  // volatile field, and there is no `terminal` configurable entry), so this
  // goes through `configEditor.edit()` — the API the official settings UI
  // persists through — and it only ever writes when the terminal has no shell
  // of its own. See src/terminal-shell.js for the full rationale.
  if (process.platform === 'win32') {
    try {
      ctx.inject(['configEditor'], (editorCtx) => {
        // The terminal row may activate after this plugin; retry a few times
        // (bounded) instead of silently giving up, and never spam the log.
        let attempts = 0
        let retry
        let disposed = false
        editorCtx.effect(() => () => { disposed = true; clearTimeout(retry) })
        const run = async () => {
          if (disposed) return
          attempts += 1
          let result
          try {
            // LAZY re-read per attempt (issue #13): the first try may run
            // before the loader store holds the executor row, when the
            // resolution legitimately still reads ''.
            const resolution = readBashResolution()
            result = await adoptTerminalShell(editorCtx.configEditor, {
              platform: process.platform,
              enabled: liveSettings.autoTerminalShell(),
              resolved: resolution.ok ? resolution.path : '',
            })
          } catch (error) {
            // adoptTerminalShell reports expected conditions itself; reaching
            // here means something unexpected — say so instead of swallowing it.
            problemLog(`${TAG} official sidebar terminal adoption crashed: ${error?.message ?? error}`)
            return
          }
          if (!disposed && result.status === 'skip-row-absent' && attempts < 6) {
            retry = setTimeout(() => { run().catch((error) => problemLog(`${TAG} official sidebar terminal adoption retry failed: ${error?.message ?? error}`)) }, 3000)
            return
          }
          debugLog(`${TAG} ${terminalAdoptReport(result)}`)
        }
        run().catch((error) => problemLog(`${TAG} official sidebar terminal adoption failed: ${error?.message ?? error}`))
      })
    } catch (error) {
      problemLog(`${TAG} official sidebar terminal adoption wiring failed: ${error?.message ?? error}`)
    }
  }
}

export function mountTerminalBundle(ctx, liveSettings, readBashResolution) {
  // ── OFFICIAL persistent-terminal bundle adoption (v0.41.0) ─────────────
  // The experimental terminal bundle mounts its shell backends behind a
  // bundle patch that on Windows enables the pwsh backend and disables the
  // bash one — exactly backwards for a Git Bash house. The fix is a
  // PROFILE-PATCH row edit (the host patch algorithm addresses group
  // children by id, and bundle patches are read before the profile patch
  // file) because configEditor can neither see bundle children nor write a
  // row-level `disabled`. See src/terminal-bundle.js for the full
  // rationale and safety rails. The terminal_* dialect sentence rides the
  // existing routing block once terminalDialect.gitBash turns true.
  if (process.platform === 'win32') {
    try {
      ctx.inject(['profileContext'], (patchCtx) => {
        const run = async () => {
          const patchPath = patchCtx.get('profileContext')?.patchPath
          if (typeof patchPath !== 'string' || patchPath.trim() === '') {
            problemLog(`${TAG} persistent terminal: no profile patch path — nothing to adopt`)
            return
          }
          let mounted = false
          let panel = 'absent'
          try {
            mounted = await detectTerminalBundle(ctx)
            panel = await detectTerminalPanelState(ctx)
          } catch (error) {
            problemLog(`${TAG} persistent terminal: bundle detection failed: ${error?.message ?? error}`)
            return
          }
          const resolution = readBashResolution()
          const atomic = await resolveHostModule(ctx, '@deepseek-ai/dsh-atomic-write')
          if (typeof atomic?.withFileLock !== 'function' || typeof atomic?.writeFileAtomic !== 'function') {
            throw new Error('current host atomic profile-edit capability unavailable')
          }
          const update = () => adoptTerminalBundlePatch(
            {
              readFile: (file) => readFileSync(file, 'utf8'),
              writeFileAtomic: (file, data) => atomic.writeFileAtomic(file, data, { mode: 0o600 }),
              yaml: () => resolveHostModule(ctx, 'yaml'),
            },
            {
              platform: process.platform,
              enabled: liveSettings.autoTerminalShell(),
              mounted,
              panel,
              resolved: resolution.ok ? resolution.path : '',
              patchPath,
            },
          )
          const result = await atomic.withFileLock(join(dirname(patchPath), 'package.json'), update)
          // panelBash is the writer's proof that the terminal will try a bash
          // executable first; a cleanup-only run does not imply it.
          if (result.panelBash === true) {
            terminalDialect.gitBash = true
          }
          debugLog(`${TAG} ${terminalBundleReport(result)}`)
        }
        run().catch((error) => problemLog(`${TAG} persistent terminal adoption failed: ${error?.message ?? error}`))
      })
    } catch (error) {
      problemLog(`${TAG} persistent terminal adoption wiring failed: ${error?.message ?? error}`)
    }
  }
}

export function mountSidebar(ctx, liveSettings, onBashSettled) {
  // ── dsh-better-sidebar terminal adoption (Windows only) ────────────────
  // The sidebar resolves its terminal shell through the settings seam per
  // open; adopt it through that seam (see adoptSidebarShell for rationale).
  // Rides the settle notification (issue #13): a boot-time failure with an
  // empty explicit tier may still settle into a success once the loader rows
  // mount, and the adoption then happens without a restart.
  if (process.platform === 'win32') {
    let sidebarAdopted = false
    onBashSettled((resolution) => {
      if (resolution.ok) {
        if (sidebarAdopted) return
        sidebarAdopted = true
        adoptSidebarShell(ctx, resolution.path, () => liveSettings.adoptSidebar())
        return
      }
      problemLog(TAG + ' sidebar terminal adoption skipped: no Git Bash resolved (nothing is substituted)')
    })
  }
}
