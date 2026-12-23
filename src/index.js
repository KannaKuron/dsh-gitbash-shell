import { prepareToolOwnership } from './tool-ownership.js'
/**
 * dsh-gitbash-shell — host half (route B: the own bash tool + preset variants).
 *
 * Installed as a profile bundle, this plugin gives dsh a Git Bash command
 * channel WITHOUT touching the host's official PowerShell executor (route B,
 * v0.39.0 — the executor instance lives in ./shell.js and is constructed in a
 * private scope for the plugin's own bash tool). On startup it also registers
 * four Git Bash agent preset variants, mirroring how dsh-ptc-cordis-preset
 * ships its 'ptc-cordis' preset:
 *
 *   standard-gitbash — 标准模式 · Git Bash (tool-bash on, tool-pwsh off)
 *   minimal-gitbash  — 极简模式 · Git Bash (persistent Git Bash terminal)
 *   code-gitbash     — PTC 模式 · Git Bash (Code Mode presentation)
 *   cordis-gitbash   — 创造模式 · Git Bash (self-modifying toolset; skills
 *                       copied from the INSTALLED shipped 'cordis' preset so
 *                       the guidance tracks the deployment)
 *
 * Presets are registered declaratively through agentPresets.register(); the
 * composition data lives in src/compositions.js. Earlier releases materialized
 * preset directories with a .plugin-managed.json marker. That path is gone, but
 * cleanupLegacyTrees() still removes an UNMODIFIED tree left behind by an old
 * version — a user-modified or foreign tree is never touched.
 */

import { createHash } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { minimalPluginsFor, pluginsFor, presetMetaFor } from './compositions.js'
import { PRESET_IDS, rowBashPath, makeLiveReader, valueOf } from './row-config.js'
import { isDelegatedAgent, dialectApplies, mountDialect } from './dialect-hooks.js'
import { adoptSidebarShell, mountTerminalEditor, mountTerminalBundle, mountSidebar } from './terminal-integration.js'
export { Config, PRESET_IDS, rowBashPath, makeLiveReader, valueOf } from './row-config.js'
export { isDelegatedAgent, dialectApplies } from './dialect-hooks.js'
import { mountInlineTools } from './inline-tools.js'
import { createArtifactStore } from './native-storage.js'
import { mountDiagnostics } from './diagnostics.js'
import { debugLog, problemLog } from './log.js'
import { terminalDialect } from './terminal-bundle.js'
import { adoptGlobalPtcPatch, globalPtcReport } from './global-ptc.js'
import { resolveHostModule } from './bash-tool.js'
import { rootInterface } from './tool-face.js'
import { mountFastctx } from './fastctx-bridge.js'
import {
  ERROR_CONTENT_TOOLS,
  GIT_MOUNTS,
  buildTranslateEnv,
  driveToMsys,
  msysEcho,
  pathEcho,
  programPrelude,
  rewriteCodePaths,
  rewriteErrorContent,
  rewriteErrorMessage,
  rewriteFailureMessage,
  rewriteResultPaths,
  scanCodeLiterals,
  translateDispatch,
  translateGlobArguments,
  translateMsysPath,
  translatePathArguments,
  windowsToMsys,
} from './path-dialect.js'

export * from './path-dialect.js'

/** Plugin identity for cordis.yml rows. */
export const name = 'dsh-gitbash-shell'

/** The preset roster is a hard dependency: without it there is nothing to do. */
export const inject = ['agentPresets']

const TAG = '[gitbash-shell]'
const MANAGED_BY = 'dsh-gitbash-shell'
const MARKER_FILE = '.plugin-managed.json'

/**
 * Variant preset id -> the OFFICIAL successor id, for the deployment-default
 * migration (v0.35.0). Every target is verified against the LIVE roster
 * before any write — the official ids renamed once already (code→ptc), so a
 * missing successor stands the migration down instead of writing an unknown
 * id. `code-gitbash` deliberately maps to `ptc`: that variant has described
 * the official PTC mode since dsh 0.1.2 renamed it.
 */
export const VARIANT_DEFAULT_SUCCESSORS = Object.freeze({
  'standard-gitbash': 'standard',
  'minimal-gitbash': 'minimal',
  'code-gitbash': 'ptc',
  'cordis-gitbash': 'cordis',
})

/**
 * The variant dsh-ptc-cordis-preset already covers while cooperating: its
 * `PTC 创造模式` is materialized against Git Bash too, so our own
 * `创造模式 · Git Bash` describes the same mode (their issue #7).
 */
export const PEER_COVERED_PRESET_ID = 'cordis-gitbash'

/**
 * Service dsh-ptc-cordis-preset publishes: `{ id, gitBashActive }`.
 */
export const PEER_CAPABILITY = 'ptcCordisPreset'

/**
 * Read one boolean fact off the peer's capability object. A getter is honoured
 * so a live peer can report its current switch rather than a boot-time copy;
 * anything absent, of the wrong type, or throwing reads as false — the
 * conservative direction is always "the peer is not covering the mode".
 * @param {object|undefined} capability - the peer's published capability.
 * @param {string} field - the field name to read.
 * @returns {boolean} the fact, false when it cannot be established.
 */
export function peerFact(capability, field) {
  if (capability === null || capability === undefined) return false
  try {
    const raw = capability[field]
    const value = typeof raw === 'function' ? raw.call(capability) : raw
    return value === true
  } catch {
    return false
  }
}

/**
 * The roster this plugin serves: the configured list, minus the variant a peer
 * already covers. Two independent facts must BOTH hold before anything is
 * dropped — the user's `suppressPeerCordis` switch (row Config, default OFF)
 * and the peer actually reporting a Git Bash-materialized preset. A peer that
 * is absent, inactive, or mounted later than this row therefore never costs
 * the user a variant, and the default keeps the historical four-variant roster
 * byte for byte.
 * @param {string[]} configured - the row's `presets` list (empty/absent = default).
 * @param {object} [options] - live decision inputs.
 * @param {boolean} [options.suppress] - the live `suppressPeerCordis` switch.
 * @param {boolean} [options.peerGitBash] - the peer capability's `gitBashActive`.
 * @returns {string[]} the ids to register (or materialize), in configured order.
 */
export function effectivePresetIds(configured, { suppress, peerGitBash } = {}) {
  const list = Array.isArray(configured) && configured.length > 0 ? [...configured] : [...PRESET_IDS]
  if (suppress !== true || peerGitBash !== true) return list
  return list.filter((id) => id !== PEER_COVERED_PRESET_ID)
}

/**
 * The ONE bash resolver (v0.28.0, issue #11): the executor (src/shell.js) and
 * this translation layer read the same memoized result, so "dialect translated
 * to Q:/Git but the executor still spawns C:/Program Files/Git" cannot happen.
 */
import {
  DEFAULT_GIT_BASH, GIT_BASH_DOWNLOAD_URL, bashResolutionReport,
  effectiveConfiguredBashPath, executorConfiguredBashPath, resolveGitBashCached,
} from './bash-path.js'
import {
  adoptOpsBashRemoval,
  opsAdoptReport,
  opsRestoreReport,
  restoreOpsBash,
} from './ops-adopt.js'
import {
  cancelToolJob, clearToolJob, currentToolJob, defaultRunnerIo, fenceToolRequest,
  probeToolchain, readJsonBody, startToolJob,
} from './tool-runner.js'

/** The shipped preset whose skills/ dir seeds cordis-gitbash. */

// ── tree hashing ────────────────────────────────────────────────────────────

/** Every file under `root`, as sorted relative POSIX-style paths. */
function walkFiles(root, rel = '') {
  const out = []
  let entries
  try {
    entries = readdirSync(join(root, rel), { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...walkFiles(root, r))
    else if (e.isFile()) out.push(r)
  }
  return out.sort()
}

/** Map of relative path → sha256 for every file under `root`. */
function hashTree(root) {
  const files = {}
  for (const rel of walkFiles(root)) {
    if (rel === MARKER_FILE) continue
    files[rel] = createHash('sha256').update(readFileSync(join(root, rel))).digest('hex')
  }
  return files
}

/** The parsed marker, or null when the tree is not ours. */
function readMarker(target) {
  try {
    const m = JSON.parse(readFileSync(join(target, MARKER_FILE), 'utf8'))
    if (m && m.managedBy === MANAGED_BY && m.files && typeof m.files === 'object') return m
  } catch {
    /* absent or unreadable → not ours */
  }
  return null
}

/** Classify a preset directory: absent | foreign | user-modified | unmodified. */
function classify(target) {
  if (!existsSync(target)) return 'absent'
  const marker = readMarker(target)
  if (!marker) return 'foreign'
  const current = hashTree(target)
  const recorded = marker.files
  const keys = Object.keys(recorded)
  if (keys.length !== Object.keys(current).length) return 'user-modified'
  for (const k of keys) if (current[k] !== recorded[k]) return 'user-modified'
  return 'unmodified'
}

// ── inspect-registry compatibility shim ─────────────────────────────────────
//
// The host-plane runner's inspect registry is a process-global singleton and
// its `register` THROWS on a duplicate provider id. `tool-cordis` registers
// the same provider ids from every preset that mounts it, so a process
// hosting both the built-in Creation mode and any cordis-derived preset
// (cordis-gitbash here, ptc-cordis from dsh-ptc-cordis-preset) fails the
// SECOND mount. Two registrants of the SAME package produce identical
// manifests, so replacing the stored entry instead of throwing is a no-op for
// consumers, and the identity-guarded disposer keeps teardown consistent.
// Installed once at boot by this always-mounted host row, so every later
// cordis toolset mount coexists.

const SHIM_FLAG = '__gitbashShellRegisterShim'

/** Wrap one inspect registry's `register` to tolerate duplicate registrations. */
export function installRegisterShim(reg) {
  const restore = () => {}
  if (!reg || typeof reg.register !== 'function' || !(reg.providers instanceof Map)) {
    return { installed: false, restore }
  }
  if (reg.register[SHIM_FLAG] === true) return { installed: false, restore }
  const original = reg.register
  try {
    const wrapped = function register(registration) {
      try {
        return original.call(this, registration)
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        if (!message.includes('is already registered')) throw error
        const manifest = registration && registration.manifest
        if (!manifest || typeof manifest.id !== 'string') throw error
        const stored = { ...registration, manifest }
        this.providers.set(manifest.id, stored)
        const self = this
        return () => {
          if (self.providers.get(manifest.id) === stored) self.providers.delete(manifest.id)
        }
      }
    }
    try { Object.defineProperty(wrapped, SHIM_FLAG, { value: true }) } catch { /* cosmetic */ }
    reg.register = wrapped
    return {
      installed: true,
      restore: () => {
        try { if (reg.register === wrapped) reg.register = original } catch { /* never block */ }
      },
    }
  } catch {
    return { installed: false, restore }
  }
}

// ── plugin ──────────────────────────────────────────────────────────────────

// ── declarative registration ────────────────────────────────────────────────
//
// A preset is a definition registered through agentPresets.register(); dsh
// >=0.2.2-rc.1 has no directory-preset path. The composition data lives in
// src/compositions.js.

/** Resolve the Creation-skills dir beside @deepseek-ai/dsh-agent-preset. */
async function resolveSkillsDir() {
  try {
    const { createRequire } = await import('node:module')
    const here = createRequire(import.meta.url)
    const pkg = here.resolve('@deepseek-ai/dsh-agent-preset/package.json')
    return join(dirname(pkg), 'skills')
  } catch {
    return undefined
  }
}

/** The legacy preset root, best effort (used only to remove old leftovers). */
function legacyPresetRoot() {
  try {
    const env = process.env.DSH_HOME
    if (env && env.trim() !== '') return join(env, '.agent-presets')
    return join(homedir(), '.dsh', '.agent-presets')
  } catch {
    return undefined
  }
}

/**
 * Remove the stale materialized trees a previous (pre-0.1.7-host) version
 * left behind, when they are still byte-identical to what we wrote (the
 * marker judges). User-modified and foreign trees stay untouched — the same
 * ownership rules the materializer itself follows.
 */
function cleanupLegacyTrees(presetIds) {
  const root = legacyPresetRoot()
  if (!root) return
  for (const presetId of presetIds) {
    const target = join(root, presetId)
    const state = classify(target)
    if (state === 'unmodified') {
      try {
        rmSync(target, { recursive: true, force: true })
        debugLog(TAG + ' removed the stale materialized preset at ' + target + ' (directory presets are no longer read on this host; the declarative registration replaces it)')
      } catch (error) {
        problemLog(TAG + ' stale preset cleanup failed: ' + (error && error.message ? error.message : error))
      }
    } else if (state === 'user-modified') {
      problemLog(TAG + ' a user-modified preset tree remains at ' + target + ' — left untouched (this host ignores it; delete it manually if unwanted)')
    }
  }
}

/**
 * Probe the dsh host additions for the variant compositions.
 *
 * `timeContext` / `toolSchedule` / `pluginMarket` / `compaction` are
 * optional official rows (durable clock readings, reminder tools, the plugin
 * market row, the minimal tool-fs + compaction delta, and the rc.2 native
 * Document tool). `profileContext` is the live host service the manager/market
 * rows gate on — read from ctx, not from the package set. The office probe
 * also gates the row dialect (tool-subagent-control.interrupt).
 *
 * A preset row whose package is absent rejects the WHOLE mount, so optional
 * rows ride this probe: each is added only when its package resolves from
 * the HOST's module base — `ctx.baseUrl`, the exact base
 * `prepareProfileEntries` mounts preset rows from, so the probe can never
 * disagree with the mounter. Probed once per boot; the profile's package set
 * does not change under a running host. A missing core row is not masked here:
 * the newer-generation base rows (tool-registry-*, agent-preset, …) are emitted
 * unconditionally while the older generation swaps in its own dialect rows, so
 * an inconsistent host fails the mount loudly.
 * @param {object} ctx - cordis context (any fiber of the running host).
 * @param {Function} [resolve] - predicate override for tests; receives a
 *   package specifier, resolves like `require.resolve`, returns boolean.
 * The supported host generations share this branch, and mirrored rows differ
 * by row dialect: the PTC registry row (tool-registry-ptc vs
 * tool-executor-ptc), the office tool (tool-document vs tool-office), the
 * workflow/subagent composition (progress-updates plus root-level subagent
 * rows when the host has progress-updates or lacks both workflow packages;
 * an isolated group otherwise), and whether the standard/PTC presets carry tool-cordis or
 * hard-disable the plugin manager. Their probes ride the same mechanism, so
 * the variant rows follow the running host.
 * @returns {Promise<{timeContext: boolean, toolSchedule: boolean,
 *   pluginMarket: boolean, compaction: boolean, office: boolean,
 *   toolOffice: boolean, toolRegistryPtc: boolean, toolExecutorPtc: boolean,
 *   progressUpdates: boolean, workflow: boolean, profileContext: boolean}>}
 */
export async function probeHostExtras(ctx, resolve) {
  let ok = resolve
  if (ok === undefined) {
    try {
      const { createRequire } = await import('node:module')
      const req = createRequire(ctx?.baseUrl ?? import.meta.url)
      ok = (specifier) => {
        try { req.resolve(specifier); return true } catch { return false }
      }
    } catch {
      ok = () => false
    }
  }
  const [timeContext, toolSchedule, pluginMarket, compaction, office, toolOffice, toolRegistryPtc, toolExecutorPtc, progressUpdates, workflowPtc, toolWorkflow] = await Promise.all([
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-time-context')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-schedule')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-plugin-market/tools')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-compaction-basic')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-document')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-office')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-registry-ptc')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-executor-ptc')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-progress-updates')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-workflow-ptc')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-workflow')).then(Boolean),
  ])
  const workflow = workflowPtc && toolWorkflow
  let profileContext = false
  try {
    profileContext = ctx?.get?.('profileContext') !== undefined
  } catch {
    profileContext = false
  }
  return { timeContext, toolSchedule, pluginMarket, compaction, office, toolOffice, toolRegistryPtc, toolExecutorPtc, progressUpdates, workflow, profileContext }
}

/** Run one probe predicate; ANY failure reads as "absent" (a throwing
 * resolver must degrade the row away, never reject the boot). */
function safeProbe(ok, specifier) {
  try {
    return ok(specifier)
  } catch {
    return false
  }
}

/**
 * The minimal variant's PTY row (`terminal-bash`) pins the shell binary it
 * spawns; before issue #15 that was the one hardcoded `DEFAULT_GIT_BASH`
 * copy left in the tree while every other consumer had moved to the
 * resolver, so a Git installed outside `C:/Program Files/Git` failed every
 * PTY spawn with node-pty's "File not found". The row now rides the ONE
 * resolution chain (explicit config tier first — readConfiguredBashPath,
 * the same chain the executor runs), read LAZILY per registration
 * (issue #13: never frozen at apply time). An unresolved chain returns
 * `undefined` and the composition then pins the historical default: per the
 * two hard rules a missing Git Bash stays a VISIBLE spawn failure — never a
 * substitute shell.
 * @param {() => object} [readResolution] - the lazy resolution reader shared
 *   with the executor and the capability service.
 * @returns {string|undefined} the resolved Git Bash path, or `undefined`
 *   when unresolved (the composition falls back to the visible default).
 */
export function minimalPtyBashPath(readResolution) {
  try {
    const resolution = readResolution()
    return resolution && resolution.ok && resolution.path ? resolution.path : undefined
  } catch {
    return undefined
  }
}

/**
 * Register one variant definition; returns the unregister function. Mount
 * failures stay visible through the roster's broken diagnostic instead of
 * failing the boot.
 */
async function migrateVariantDefault(ctx, readVariants) {
  if (readVariants() === true) return true
  const readDefault = () => { try { return ctx.agentPresets.defaultId } catch { return undefined } }
  const current = readDefault()
  if (typeof current !== 'string' || !PRESET_IDS.includes(current)) return true
  const target = VARIANT_DEFAULT_SUCCESSORS[current]
  try {
    const settings = ctx.get('settings')
    if (!settings || typeof settings.update !== 'function') return false
    const roster = await ctx.agentPresets.list()
    if (!Array.isArray(roster) || !roster.some((row) => row && row.id === target)) {
      problemLog(TAG + ' default-preset migration stood down: successor "' + target + '" is not registered. Set an OFFICIAL default or turn variantPresets on.')
      return false
    }
    // A roster read is asynchronous: never overwrite a newer user selection.
    if (readVariants() === true || readDefault() !== current) return true
    await settings.update('agent-preset-registry', { selectedDefault: target })
    const after = readDefault()
    if (after !== target) {
      problemLog(TAG + ' default-preset migration did not stick (read back "' + after + '"). Set an OFFICIAL default or turn variantPresets on.')
      return false
    }
    debugLog(TAG + ' deployment default migrated: "' + current + '" -> "' + target
      + '" (variantPresets is off). Pinned sessions are unchanged; agent-preset/locked still requires a NEW session.')
    return true
  } catch (error) {
    problemLog(TAG + ' default-preset migration failed: ' + (error?.message ?? error)
      + '. Set an OFFICIAL default or turn variantPresets on; variants were not retired.')
    return false
  }
}

async function registerVariant(ctx, presetId, { skillsDir, hostExtras = {}, readBashResolution }) {
  const meta = presetMetaFor(presetId, hostExtras)
  if (!meta) return undefined
  const plugins = meta.kind === 'minimal'
    ? minimalPluginsFor({ bashPath: minimalPtyBashPath(readBashResolution), hostExtras })
    : pluginsFor({ kind: meta.kind, skillsDir, hostExtras })
  return ctx.agentPresets.register({
    id: presetId,
    name: meta.name,
    description: meta.description,
    order: meta.order,
    plugins,
  })
}

/**
 * Declarative-era wiring: keep exactly one registration per VARIANT THIS HOST
 * SHOULD SERVE for the plugin's lifetime, and re-reconcile whenever that set
 * changes. Two inputs drive it — the live `suppressPeerCordis` switch and the
 * peer capability appearing (or leaving) via `ctx.inject`, which fires
 * independent of row activation order. The peer's own coverage only counts
 * while it reports a Git Bash-materialized preset.
 *
 * The roster picks entries up immediately; sessions already pinned to a
 * variant keep their revision until recomposed, so suppressing a variant never
 * rewrites a running session.
 * @param {object} ctx - the plugin's mounting context.
 * @param {string[]} presetIds - the row's configured variants.
 * @param {() => boolean} readSuppress - live dedupe switch reader.
 * @param {() => object} readBashResolution - lazy Git Bash resolution reader
 *   (the chain shared with the executor and the capability); the minimal
 *   variant's PTY row reads it once per registration (issue #15).
 * @returns {Promise<void>} resolves once the first reconcile finished.
 */
async function runDeclarativeEra(ctx, presetIds, readSuppress, readBashResolution, readVariants) {
  cleanupLegacyTrees(presetIds)
  const skillsDir = await resolveSkillsDir()
  // Optional official rows (time-context / tool-schedule / plugin-market /
  // minimal compaction) probe once per boot and ride every (re-)registration
  // below — the profile's package set cannot change under a running host.
  const hostExtras = await probeHostExtras(ctx)
  /** presetId -> unregister, i.e. exactly what is live right now. */
  const live = new Map()
  let peerGitBash = false
  let serial = Promise.resolve()
  let closed = false
  ctx.effect(() => async () => {
    closed = true
    await serial
    const failures = []
    for (const [presetId, off] of [...live]) {
      live.delete(presetId)
      try { await off() } catch (error) { failures.push(error) }
    }
    if (failures.length) throw new AggregateError(failures, 'Git Bash preset cleanup failed')
  }, 'dsh-gitbash-shell: declarative preset registrations')

  // v0.35.0: the variant roster is opt-in (`variantPresets`, default OFF).
  // OFF means an EMPTY desired set — the cleanup above still runs, so a
  // legacy materialized tree never survives just because the switch is off.
  const desired = () => (readVariants && readVariants() === true
    ? effectivePresetIds(presetIds, { suppress: readSuppress(), peerGitBash })
    : [])

  const reconcile = () => {
    if (closed) return serial
    serial = serial.then(async () => {
      if (closed) return
      const want = desired()
      // Dynamic OFF repairs the deployment default BEFORE retiring its id.
      // Keep registrations if the official migration cannot be verified.
      if (live.size > 0 && readVariants() !== true
        && !await migrateVariantDefault(ctx, readVariants)) return
      if (closed) return
      for (const [presetId, off] of [...live]) {
        if (want.includes(presetId)) continue
        live.delete(presetId)
        try {
          await off()
          debugLog(TAG + " preset '" + presetId + "' retired (dsh-ptc-cordis-preset covers Creation mode on Git Bash)")
        } catch (error) {
          live.set(presetId, off)
          problemLog(TAG + " preset '" + presetId + "' retirement failed: " + (error && error.message ? error.message : error))
          return
        }
      }
      for (const presetId of want) {
        if (closed) break
        if (live.has(presetId)) continue
        try {
          const unregister = await registerVariant(ctx, presetId, { skillsDir, hostExtras, readBashResolution })
          if (unregister) {
            if (closed) { await unregister(); break }
            live.set(presetId, unregister)
            debugLog(TAG + " preset '" + presetId + "' registered declaratively")
          }
        } catch (error) {
          problemLog(TAG + " preset '" + presetId + "' registration failed: " + (error && error.message ? error.message : error))
        }
      }
    }).catch((error) => {
      problemLog(TAG + ' preset reconcile failed: ' + (error && error.message ? error.message : error))
    })
    return serial
  }

  await reconcile()
  if (closed) return
  debugLog(TAG + ' registered ' + live.size + ' preset(s) declaratively (' + [...live.keys()].join(', ') + ')'
    + (live.size === 0 ? ' — variantPresets is off: the official presets carry Git Bash through the inline tool patch (see the CHANGELOG)'
      : '')
    + (hostExtras.timeContext || hostExtras.toolSchedule || hostExtras.pluginMarket || hostExtras.compaction
      || hostExtras.progressUpdates || hostExtras.workflow === false
    ? ' [host rows: ' + [
        hostExtras.timeContext ? 'time-context' : '',
        hostExtras.toolSchedule ? 'tool-schedule' : '',
        hostExtras.pluginMarket ? 'plugin-market' : '',
        hostExtras.compaction ? 'minimal compaction' : '',
        hostExtras.progressUpdates ? 'progress-updates' : '',
        hostExtras.workflow === false ? 'root subagents' : '',
      ].filter(Boolean).join(' + ') + ']'
    : ''))

  // The peer's capability: `ctx.inject` makes this independent of row order,
  // and the child scope's disposer runs when the peer unmounts (or its row is
  // disabled), which restores the variant.
  try {
    ctx.inject([PEER_CAPABILITY], (peerCtx) => {
      try {
        const coverage = peerCtx[PEER_CAPABILITY] ?? peerCtx.get(PEER_CAPABILITY)
        const nextGitBash = peerFact(coverage, 'gitBashActive')
        if (nextGitBash !== peerGitBash) {
          peerGitBash = nextGitBash
          void reconcile()
        }
      } catch (error) {
        problemLog(TAG + ' peer coverage read failed: ' + (error && error.message ? error.message : error))
      }
      peerCtx.effect(() => () => {
        if (!peerGitBash) return
        peerGitBash = false
        void reconcile()
      }, 'dsh-gitbash-shell: peer coverage release')
    })
  } catch (error) {
    problemLog(TAG + ' peer capability wiring failed: ' + (error && error.message ? error.message : error))
  }

  // The switches themselves: a volatile Config edit on this row lands as a
  // loader/volatile-update event on this fiber (v0.35.0 adds variantPresets).
  try {
    ctx.on('loader/volatile-update', (paths) => {
      try {
        if (!Array.isArray(paths) || !paths.some((path) => Array.isArray(path)
          && (path[0] === 'suppressPeerCordis' || path[0] === 'variantPresets'))) return
        void reconcile()
      } catch (error) {
        problemLog(TAG + ' dedupe switch handling failed: ' + (error && error.message ? error.message : error))
      }
    })
  } catch (error) {
    problemLog(TAG + ' dedupe switch wiring failed: ' + (error && error.message ? error.message : error))
  }

  // If settings appears after an OFF transition failed closed, retry it.
  ctx.inject(['settings'], () => { void reconcile() })
}

export async function apply(ctx, config = {}) {
  const presetIds = Array.isArray(config.presets) && config.presets.length > 0 ? config.presets : PRESET_IDS

  // The shim rides along every mount of this plugin and degrades silently if
  // the upstream shape differs from what we verified.
  //
  // INSTALL TIMING (aligned with dsh-ptc-cordis-preset 0.6.3): the host
  // runner row activates AFTER this plugin's row, so a one-shot
  // installRegisterShim(ctx.get('cordisInspect')) sampled a service that was
  // not provided yet and silently installed nothing — every later mount of a
  // second cordis-mode preset (e.g. 'cordis · Git Bash' beside the built-in
  // Creation mode) kept dying with 'Host Cordis inspect provider "Service"
  // is already registered' for the rest of the process. ctx.inject schedules
  // the install for the moment the service actually appears — independent of
  // row activation order, and still a no-op in a runner-less deployment.
  try {
    ctx.inject(['cordisInspect'], (inspectCtx) => {
      const shim = installRegisterShim(inspectCtx.get('cordisInspect'))
      if (!shim.installed) return
      inspectCtx.effect(() => () => shim.restore(), 'dsh-gitbash-shell: inspect-registry shim')
      debugLog(`${TAG} inspect-registry compatibility shim active (multiple cordis-mode sessions supported)`)
    })
  } catch (error) {
    problemLog(`${TAG} inspect-registry shim wiring failed: ${error?.message ?? error}`)
  }

  // Era-aware live settings: every consumer below re-reads the row Config
  // refs on every use (volatile), so a flipped knob lands on the next
  // dispatch with zero wiring. Declared BEFORE the cooperation capability so
  // its getters share the same reader (v0.40.3 pwshToolEnabled) — the
  // capability must answer with the exact value the masking layer sees.
  const liveSettings = makeLiveReader(ctx, config)
  const artifactStore = createArtifactStore(liveSettings.nativeStorage)
  let readAgents

  // ── cooperation capability ────────────────────────────────────────────────
  // Publish whether the Git Bash shell stack is active on this host so peer
  // plugins (e.g. dsh-ptc-cordis-preset) can adopt it in the presets they
  // materialize: service present, 'active: true' on Windows, 'active: false'
  // where the bundle is installed but the platform stack stayed native.
  /* The explicit tier of the resolution chain, in its documented priority:
     the (pre-v0.39, legacy-profile) `gitbash-executor` row's config > the `gitbash-shell` row's
     `bashPath` field > empty (= run the automatic chain). Both this layer and
     the executor resolve from this same value, so an explicit answer is never
     substituted and never silently ignored.
     (issue #11: the row config is where the reporter's workaround landed.)
     LAZY, never frozen (issue #13): a single apply()-time snapshot can be
     taken before the profile's rows settle, and a stale '' then ran the
     automatic chain (which fails on shimmed Git layouts) while the executor's
     own per-call lazy resolution worked — the same boot gave OPPOSITE
     verdicts. Every consumer below re-reads per use; the own row's value comes
     from apply()'s `config` parameter (this row's live Config refs —
     volatile, so a settings edit is visible on the next read without any
     listener). */
  const readConfiguredBashPath = () => effectiveConfiguredBashPath(executorConfiguredBashPath(ctx), rowBashPath(config))
  const readBashResolution = () => resolveGitBashCached({ configured: readConfiguredBashPath() })
  const gitBashCapability = {
    // v0.35.0 semantics, unchanged shape: `active` answers "does command
    // execution run on Git Bash on this host" — TRUE regardless of the
    // variantPresets switch, because the inline tool patch carries the
    // official presets too. Peers (dsh-ptc-cordis-preset) key their roster
    // wording and dedupe on exactly this fact.
    active: process.platform === 'win32',
    // Additive (v0.35.1): the inline tool patch gives EVERY OFFICIAL preset
    // Git Bash, so a roster suffix like "· Git Bash" no longer distinguishes
    // anything — peers reading this flag drop the suffix (dsh-ptc-cordis-preset
    // v0.17.3+); older peers ignore it and keep the v0.34 wording.
    get inlinePatched() { return process.platform === 'win32' },
    // Additive (v0.40.3): whether the official pwsh row is VISIBLE for agents
    // on this host — the exact `pwshTool() === true` verdict the masking layer
    // reads (src/inline-tools.js hidePwsh), so peers composing the same row
    // key off one signal instead of re-deriving the switch. Default OFF
    // (bash-first); the switch is live, so a flip lands on the next read.
    // Older peers ignore the field and keep the v0.20.0 ops-only behavior.
    get pwshToolEnabled() { return liveSettings.pwshTool() === true },
    // Kept for existing consumers (peer plugins read `bashPath`): the resolved
    // interpreter. When resolution failed we report the explicit value (or the
    // historical default) so the ENOENT a consumer may hit names a real path —
    // never a substitute shell. Getters keep the capability live (issue #13):
    // a consumer reading it after the rows settle sees the settled verdict.
    get bashPath() {
      const resolution = readBashResolution()
      return resolution.ok ? resolution.path : (readConfiguredBashPath() || DEFAULT_GIT_BASH)
    },
    // Additive (v0.28.0): the full verdict, for the guided popup and peers.
    get ok() { return readBashResolution().ok },
    get source() { return readBashResolution().source },
    get configured() { return readBashResolution().configured },
    get tried() { return readBashResolution().tried },
    downloadUrl: GIT_BASH_DOWNLOAD_URL,
  }
  const disposeGitBash = ctx.provide('gitBash', gitBashCapability)
  ctx.effect(() => disposeGitBash, 'dsh-gitbash-shell: gitBash capability')

  mountDialect(ctx, { liveSettings, readConfiguredBashPath })

  // ── fail-loud bash report + the client-visible status route (v0.28.0) ──
  // issue #11: the old failure mode was "every command dies with
  // `spawn C:/Program Files/Git/bin/bash.exe ENOENT` and nothing explains it".
  // Now the boot log names the value, the whole probe chain and where to fix
  // it, and the client half reads the same verdict over HTTP to raise the
  // guided popup. Nothing here substitutes another shell — by design.
  //
  // issue #13: the boot verdict may legitimately be wrong for a few seconds —
  // at apply() time the loader store may not hold the executor row yet, so
  // the explicit tier reads '' while the executor's own per-call lazy
  // resolution succeeds. A FAILURE with an EMPTY configured value is therefore
  // not final: poll briefly for the explicit tier to appear as the rows
  // settle, print the settled verdict when it changes, and notify the
  // adoptions below (official terminal / better-sidebar) through
  // `onBashSettled`. A failure with a NON-empty configured value IS final (the
  // user's explicit answer was rejected), and so is any success.
  let settledBashResolution = null
  const bashSettleWaiters = []
  const onBashSettled = (listener) => {
    if (settledBashResolution !== null) listener(settledBashResolution)
    else bashSettleWaiters.push(listener)
  }
  const settleBashResolution = (resolution) => {
    settledBashResolution = resolution
    for (const listener of bashSettleWaiters.splice(0)) {
      try { listener(resolution) } catch { /* a waiter never blocks settling */ }
    }
  }
  const printBashResolution = (phase, resolution) => {
    debugLog(TAG + ' bash resolution' + (phase === '' ? '' : ' (' + phase + ')') + ': '
      + bashResolutionReport(resolution).split('\n').join('\n' + TAG + ' '))
  }
  const bootBashResolution = readBashResolution()
  printBashResolution('boot', bootBashResolution)
  // Non-win32 hosts settle immediately: resolution failure there is the
  // designed state (nothing consumes the capability), so no poll.
  if (bootBashResolution.ok || bootBashResolution.configured !== '' || process.platform !== 'win32') {
    settleBashResolution(bootBashResolution)
  } else {
    let ticks = 0
    const timer = setInterval(() => {
      ticks += 1
      if (readConfiguredBashPath() === '' && ticks < 20) return // rows still mounting
      clearInterval(timer)
      const settled = readBashResolution()
      if (settled.ok || settled.configured !== '') printBashResolution('settled', settled)
      settleBashResolution(settled)
    }, 250)
    ctx.effect(() => () => clearInterval(timer), 'dsh-gitbash-shell: bash resolution settle poll')
  }
  if (process.platform === 'win32') {
    try {
      ctx.inject(['webServer'], (wctx) => {
        try {
          const route = '/dsh-gitbash-shell/api/status'
          const read = (fresh = false) => {
            // Reuse the executor's validated result on routine reads. The key
            // includes the live configured path, so editing bashPath still
            // triggers a fresh resolution. The guided popup can explicitly
            // request a recheck after the environment changes.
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
          const handler = (req, res) => {
            let fresh = false
            try { fresh = new URL(req.url, 'http://localhost').searchParams.get('fresh') === '1' } catch {}
            const text = JSON.stringify(read(fresh))
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) })
            res.end(text)
          }
          const dispose = wctx.webServer.register({ kind: 'prefix', path: route, handler })
          wctx.effect(() => dispose, 'dsh-gitbash-shell: bash status route')
          debugLog(TAG + ' bash status route active at ' + route + ' (read by the guided popup)')
        } catch (error) {
          problemLog(TAG + ' bash status route failed: ' + (error?.message ?? error))
        }
      })
    } catch (error) {
      problemLog(TAG + ' bash status route wiring failed: ' + (error?.message ?? error))
    }
  }

  // ── MSYS path facts for the browser half (v0.31.0) ───────────────────────
  // The native right Sidebar receives the path spelling the CONVERSATION
  // shows. While this plugin's POSIX dialect is on, that spelling is an MSYS
  // drive root (/c/Users/...), and the Host filesystem resolves it against the
  // current drive instead — '<drive>:\c\Users\...' — so every file link in the
  // transcript opens onto "file not found". The browser half rewrites the
  // resource address before opening it; this route is the fact bag that
  // rewrite needs. It reports the SAME env the tool-argument translation
  // already resolves against, plus the platform, so a non-Windows client never
  // rewrites anything. Read-only and loopback-fenced (a GET needs no Origin),
  // because the web server may be bound to 0.0.0.0.
  try {
    ctx.inject(['webServer'], (wctx) => {
      try {
        const route = '/dsh-gitbash-shell/api/pathmap'
        const mounts = {}
        for (const [mount, target] of GIT_MOUNTS) mounts[mount] = target
        const send = (res, code, payload) => {
          const text = JSON.stringify(payload)
          res.writeHead(code, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'content-length': Buffer.byteLength(text),
          })
          res.end(text)
        }
        const handler = (req, res) => {
          const fence = fenceToolRequest(req)
          if (!fence.ok) {
            problemLog(TAG + ' path map request refused (' + fence.reason + ')')
            send(res, 403, { error: 'forbidden', reason: fence.reason })
            return
          }
          const env = buildTranslateEnv(readConfiguredBashPath())
          // One line per read: the browser half fetches this once per page load,
          // so its presence in the log is how a user can tell the rescue is live.
          debugLog(TAG + ' path map read by ' + (req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : '?'))
          send(res, 200, {
            platform: process.platform,
            home: env.home ?? null,
            tmpDir: env.tmpDir ?? null,
            gitRoot: env.gitRoot ?? null,
            mounts,
          })
        }
        const dispose = wctx.webServer.register({ kind: 'prefix', path: route, handler })
        wctx.effect(() => dispose, 'dsh-gitbash-shell: path map route')
        debugLog(TAG + ' MSYS path map route active at ' + route + ' (read by the browser half)')
      } catch (error) {
        problemLog(TAG + ' path map route failed: ' + (error?.message ?? error))
      }
    })
  } catch (error) {
    problemLog(TAG + ' path map route wiring failed: ' + (error?.message ?? error))
  }

  // ── winget toolchain route (v0.30.0) ─────────────────────────────────────
  // The settings card's "install / upgrade" buttons. Installing software is a
  // real side effect, so src/tool-runner.js fences the route: only a loopback
  // caller with a same-origin Origin/Referer gets through, and the ids in the
  // body are mapped onto the CLOSED catalog before any argv is built. The
  // request can therefore never name a package winget would install.
  //
  // GET  (no query)   → full status: every catalog row + the live job snapshot
  // GET  ?job=1       → the job snapshot ONLY (the cheap poll while installing)
  // POST ?action=run  → start a job; 409 while one is already running
  // POST ?action=clear→ forget a finished job
  if (process.platform === 'win32') {
    try {
      ctx.inject(['webServer'], (wctx) => {
        try {
          const route = '/dsh-gitbash-shell/api/tools'
          const io = defaultRunnerIo()
          const send = (res, code, payload) => {
            const text = JSON.stringify(payload)
            res.writeHead(code, {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
              'content-length': Buffer.byteLength(text),
            })
            res.end(text)
          }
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
          const handler = async (req, res) => {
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
          const dispose = wctx.webServer.register({ kind: 'prefix', path: route, handler })
          wctx.effect(() => dispose, 'dsh-gitbash-shell: toolchain route')
          debugLog(TAG + ' winget toolchain route active at ' + route + ' (loopback + same-origin fenced)')
        } catch (error) {
          problemLog(TAG + ' toolchain route failed: ' + (error?.message ?? error))
        }
      })
    } catch (error) {
      problemLog(TAG + ' toolchain route wiring failed: ' + (error?.message ?? error))
    }
  }

  mountTerminalEditor(ctx, liveSettings, readBashResolution)

  // ── dsh-ops bash removal from the agent face (dsh-ops 0.5.0) ──────────
  // ops_bash registers in each agent's OWN layer; the host restrict() only
  // filters INHERITED surfaces (core/tools view()), so "visible but denied"
  // can never become hidden — dsh-ops must simply not register the tool.
  // 0.5.0 replaced the 0.4.x mode rows with ONE `dsh-ops` row whose four
  // built-in sections (minimal/standard/ptc/cordis) each accept `bash:false`.
  // We hold those four flags false ONLY while this plugin is mounted, through
  // the official configEditor channel; the dispose hook below lifts them when
  // our fiber stops (disable / uninstall => dsh-ops gets its bash back).
  // See src/ops-adopt.js for the full rationale and safety rails.
  if (process.platform === 'win32') {
    try {
      ctx.inject(['configEditor'], (opsEditorCtx) => {
        let attempts = 0
        let closed = false
        let retry
        let pending = Promise.resolve()
        // Own retries and the in-flight edit before starting either. Disposal
        // waits for adoption, then restores only journalled fields.
        opsEditorCtx.effect(() => async () => {
          closed = true
          clearTimeout(retry)
          await pending
          try { debugLog(`${TAG} ${opsRestoreReport(await restoreOpsBash(opsEditorCtx.configEditor))}`) }
          catch (error) { problemLog(`${TAG} dsh-ops bash restore crashed: ${error?.message ?? error}`) }
        }, 'gitbash: dsh-ops bash removal restore')
        const run = () => {
          if (closed) return
          pending = (async () => {
            attempts++
            const result = await adoptOpsBashRemoval(opsEditorCtx.configEditor)
            if (!closed && result.status === 'skip-row-absent' && attempts < 6) {
              retry = setTimeout(run, 3000)
              retry.unref?.()
            }
            debugLog(`${TAG} ${opsAdoptReport(result)}`)
          })().catch(error => problemLog(`${TAG} dsh-ops bash removal failed: ${error?.message ?? error}`))
        }
        run()
      })
    } catch (error) {
      problemLog(`${TAG} dsh-ops bash removal wiring failed: ${error?.message ?? error}`)
    }
  }

  // OFFICIAL persistent-terminal bundle adoption
  mountTerminalBundle(ctx, liveSettings, readBashResolution)

  // ── GLOBAL PTC SDK (row switch, default OFF) ───────────────────────────
  // `globalPtcSdk` asks for the root executor to be PTC for every agent that
  // does not explicitly mount a scoped native executor. Like the persistent
  // terminal adoption above, that is a PROFILE-PATCH decision (bundle patches
  // are read before the profile patch file) and a row-level `disabled` that
  // configEditor cannot write — so it rides the same guarded writer, with the
  // same atomic write, verify-by-reread and rollback. See src/global-ptc.js
  // for the full rationale and the stand-down matrix.
  //
  // OFF is not a no-op: it LIFTS only rows named by the ownership receipt AND
  // still carrying the recorded data+comment fingerprint. Disable/uninstall
  // runs the same lift after the in-flight adoption settles, so an enabled
  // switch cannot strand a PTC root after its settings UI has disappeared.
  try {
    ctx.inject(['profileContext'], (ptcPatchCtx) => {
      const enabled = valueOf(config.globalPtcSdk) === true
      let legacyExecutor = false
      let patchPath
      let atomic
      const write = (lift) => {
        const update = () => adoptGlobalPtcPatch(
          {
            readFile: (file) => readFileSync(file, 'utf8'),
            writeFileAtomic: (file, data) => atomic.writeFileAtomic(file, data, { mode: 0o600 }),
            yaml: () => resolveHostModule(ctx, 'yaml'),
          },
          { patchPath, enabled: !lift, lift, legacyExecutor },
        )
        // Same lock target as the terminal adoption: one serialisation point
        // for every profile-patch writer in this plugin, including disposal.
        return atomic.withFileLock(join(dirname(patchPath), 'package.json'), update)
      }
      const run = async () => {
        // Both adoption and removal need to know which pair is active.
        const api = rootInterface(ptcPatchCtx.get('tools'))
        if (api === undefined) {
          const { toolRegistryPtc, toolExecutorPtc } = await probeHostExtras(ctx)
          if (toolRegistryPtc === toolExecutorPtc) throw new Error('unknown PTC host generation, keeping the profile unchanged')
          legacyExecutor = toolExecutorPtc
        } else {
          legacyExecutor = api === 'executor'
        }
        patchPath = ptcPatchCtx.get('profileContext')?.patchPath
        if (typeof patchPath !== 'string' || patchPath.trim() === '') {
          problemLog(`${TAG} global PTC SDK: no profile patch path — nothing to write`)
          return
        }
        atomic = await resolveHostModule(ctx, '@deepseek-ai/dsh-atomic-write')
        if (typeof atomic?.withFileLock !== 'function' || typeof atomic?.writeFileAtomic !== 'function') {
          throw new Error('current host atomic profile-edit capability unavailable')
        }
        const result = await write(!enabled)
        debugLog(`${TAG} ${globalPtcReport(result)}`)
      }
      const pending = run().catch((error) => problemLog(`${TAG} global PTC SDK wiring failed: ${error?.message ?? error}`))
      ptcPatchCtx.effect(() => async () => {
        await pending
        if (!enabled || !patchPath || !atomic) return
        try {
          const result = await write(true)
          debugLog(`${TAG} disable/uninstall: ${globalPtcReport(result)}`)
        } catch (error) {
          // Disposal must not fail the host shutdown. The log names the manual
          // follow-up because the patch is persistent by design.
          problemLog(`${TAG} global PTC SDK disable/uninstall lift failed: ${error?.message ?? error}; review the two executor rows in ${patchPath}`)
        }
      }, 'dsh-gitbash-shell: global PTC SDK restore')
    })
  } catch (error) {
    problemLog(`${TAG} global PTC SDK wiring failed: ${error?.message ?? error}`)
  }

  mountSidebar(ctx, liveSettings, onBashSettled)

  // ── inline tool patch (v0.35.0; route B since v0.39.0) ──────────────────
  // The official preset rows compose `tool-bash` as win32-disabled, and the
  // patch layer cannot reach rows nested in a preset declaration (buildMap
  // only descends into group rows), so the fix runs at the tool layer: per
  // agent, a face of "pwsh yes / bash no" gets the plugin's OWN bash tool
  // (src/bash-tool.js — a private Git Bash executor in a private scope, the
  // official tool surface mirrored call-for-call) plus a HIDE on the real pwsh
  // tool while the pwsh switch is off (route B: the official executor stays in
  // place, so pwsh is real PowerShell and hiding it is a product choice). The
  // Full Windows variants keep the same pwsh-only face as official presets,
  // so they receive this same private-executor patch. Minimal stays persistent.
  if (process.platform === 'win32') {
    // Eager native slot (issue #38): resolve the host builder and the native
    // capability BEFORE any agent can exist, so agent/created can register a
    // stable gitbash_native definition synchronously. This is deliberately a
    // mount-time preflight: if the public native packages are unavailable we
    // advertise no slot at all instead of leaving a ghost tool behind.
    await prepareToolOwnership(ctx)
    let nativeContract
    try {
      const [toolsModule, localBashModule, outputModule, nativeModule] = await Promise.all([
        resolveHostModule(ctx, '@deepseek-ai/dsh-tools'),
        resolveHostModule(ctx, '@deepseek-ai/dsh-bash-local'),
        resolveHostModule(ctx, '@deepseek-ai/dsh-subprocess-local/output'),
        import('./native-tool.js'),
      ])
      if (typeof toolsModule?.defineTool === 'function'
        && typeof localBashModule?.LocalBashExecutor === 'function'
        && typeof outputModule?.OutputCollector === 'function'
        && typeof nativeModule?.nativeToolDefinition === 'function') {
        nativeContract = ({ background, execute }) => nativeModule.nativeToolDefinition({ toolsModule, background, execute })
      }
    } catch (error) {
      problemLog(TAG + ' eager native slot unavailable; gitbash_native stays on the late registration path: ' + (error?.message ?? error))
    }
    try {
      readAgents = mountInlineTools(ctx, {
        tools: (c) => { try { return c.get('tools') } catch { return undefined } },
        agents: (c) => { try { return c.get('agents') } catch { return undefined } },
        createScope: (agentCtx) => {
          let childCtx
          const fiber = agentCtx.plugin((c) => { childCtx = c })
          return {
            // cordis plugin() starts the fiber ASYNCHRONOUSLY — the apply
            // callback that captures childCtx has NOT run when plugin()
            // returns. The wrapped fiber is a thenable (`fiber.await()`):
            // awaiting it is the only way to observe childCtx being set
            // (v0.38.3, real machine: apply(undefined) crashed with
            // "Cannot read properties of undefined (reading 'shell')").
            fiber,
            get ctx() { return childCtx },
            dispose: async () => { try { await fiber?.dispose?.() } catch { /* already gone */ } },
          }
        },
        pwshEnabled: () => liveSettings.pwshTool() === true,
        experimentalEnabled: () => liveSettings.experimentalNative(),
        pathToolEnabled: () => liveSettings.pathTool(),
        nativeContract,
        routingOptions: (agent) => {
          const dialect = liveSettings.dialect()
          return {
            msys: dialect.posixPaths && dialectApplies(dialect, agent),
            legacy: dialect.programPathMode === 'legacy',
            terminalGitBash: terminalDialect.gitBash === true,
          }
        },
        // Explicit conversion does not rewrite source or change auto-dialect
        // settings. The same lazy, verified mount facts are used each call.
        translatePath: (value) => translateMsysPath(value, buildTranslateEnv(readConfiguredBashPath())),
        // Shared across agents. Only the authorized spawn can reserve space.
        artifactStore,
        log: (m) => debugLog(TAG + ' ' + m),
        warn: (m) => problemLog(TAG + ' ' + m),
      })
      debugLog(TAG + ' inline tool patch armed (own bash tool over a private Git Bash executor; official pwsh executor untouched)')
    } catch (error) {
      problemLog(TAG + ' inline tool patch wiring failed: ' + (error?.message ?? error))
    }
  }

  mountDiagnostics(ctx, { readBashResolution, readAgents: () => readAgents?.(), readStorage: artifactStore.preview })

  // ── default-preset migration (v0.35.0, user request) ─────────────────────
  // A session records its preset by ID (`agent-preset/selected`), and the
  // registry resolves EVERY mount through `definitions.get(id)` — a variant
  // id that is not registered fails `agent-preset/not-found`, and the
  // official `select` refuses mid-session switches (`agent-preset/locked`),
  // so PINNED SESSIONS cannot be migrated by any official API. The DEPLOYMENT
  // DEFAULT, however, is one writable setting: `selectedDefault` on the
  // `agent-preset-registry` row (volatile; the official preset picker writes
  // it through `settings.update('agent-preset-registry', ...)`). While
  // variantPresets is OFF (the user did NOT keep the old modes) and that
  // default still names one of OUR variants, migrate it to the official
  // successor once — idempotent (a migrated or user-chosen official default
  // never matches PRESET_IDS again), roster-checked (the official id renamed
  // once already: code→ptc — a missing target stands down instead of
  // guessing), written through the OFFICIAL settings seam, and verified by
  // read-back (a write that did not stick is reported, never claimed).
  // With variantPresets ON nothing here runs: the variants stay registered,
  // so a variant default keeps working as-is.
  try {
    ctx.inject(['settings'], () => {
      // Boot migration is detached: registry.list() may await the Loader boot.
      void migrateVariantDefault(ctx, () => liveSettings.variantPresets())
    })
  } catch (error) {
    problemLog(TAG + ' default-preset migration wiring failed: ' + (error?.message ?? error))
  }

  // ── FastCtx bridge (v0.35.0): the gb_* file tools, default ON ────────────
  // Additions, never replacements: the official read/grep/glob/edit tools and
  // their file sandbox stay first choice in every description. The bridge
  // mounts nothing outside win32, nothing when the payload is absent, and
  // stands down entirely the moment dsh-ops (ops_* tools) is detected.
  if (process.platform === 'win32') {
    try {
      const { createRequire } = await import('node:module')
      mountFastctx(ctx, {
        platform: process.platform,
        enabled: () => liveSettings.fastctxTools(),
        createRequireFrom: (base) => createRequire(base ?? import.meta.url),
        tools: (c) => { try { return c.get('tools') } catch { return undefined } },
        msysToWin: (p, execution) => {
          const dialect = liveSettings.dialect()
          if (dialect.posixPaths !== true || !dialectApplies(dialect, execution?.agent)) return p
          if (!dialect.virtualMounts) {
            return typeof p === 'string' && (MSYS_DRIVE_ROOT.test(p) || MSYS_BARE_DRIVE.test(p))
              ? translateMsysPath(p, null) : p
          }
          return translateMsysPath(p, buildTranslateEnv(readConfiguredBashPath()))
        },
        echo: (text, execution) => {
          const dialect = liveSettings.dialect()
          if (dialect.posixPaths !== true || !dialectApplies(dialect, execution?.agent)) return text
          const env = dialect.virtualMounts ? buildTranslateEnv(readConfiguredBashPath()) : null
          return env ? msysEcho(text, env) : windowsToMsys(text)
        },
        log: (m) => debugLog(TAG + ' ' + m),
        warn: (m) => problemLog(TAG + ' ' + m),
      })
    } catch (error) {
      problemLog(TAG + ' FastCtx bridge wiring failed: ' + (error?.message ?? error))
    }
  }

  // ── declarative preset registration ───────────────────────────────────────
  try {
    await runDeclarativeEra(ctx, presetIds, () => liveSettings.suppressPeerCordis(), readBashResolution, () => liveSettings.variantPresets())
  } catch (error) {
    problemLog(TAG + ' declarative registration failed: ' + (error && error.message ? error.message : error))
  }
}
// Test surface: pure helpers, no Cordis context required.
export const _internal = { PRESET_IDS, VARIANT_DEFAULT_SUCCESSORS, PEER_COVERED_PRESET_ID, PEER_CAPABILITY, isDelegatedAgent, dialectApplies, peerFact, effectivePresetIds, translateDispatch, translateMsysPath, translatePathArguments, rewriteCodePaths, scanCodeLiterals, programPrelude, translateGlobArguments, buildTranslateEnv, rewriteErrorContent, rewriteErrorMessage, rewriteFailureMessage, msysEcho, driveToMsys, pathEcho, ERROR_CONTENT_TOOLS, windowsToMsys, rewriteResultPaths, adoptSidebarShell, MARKER_FILE, classify, hashTree, installRegisterShim, probeHostExtras }
