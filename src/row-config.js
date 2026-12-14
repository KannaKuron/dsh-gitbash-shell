import { loadSchemastery } from './schemastery.js'
import { problemLog } from './log.js'

/**
 * The schemastery module, resolved LAZILY: `@deepseek-ai/schemastery` is a
 * PEER — plain Node cannot resolve it from this package, only the host's own
 * resolution (the profile shared fallback) supplies it. A static peer import
 * failure makes the Loader skip the whole plugin row as non-fatal
 * (`vendor/loader/src/config/entry.ts` `_init()`: logger.error + return, no
 * fiber), so the import stays dynamic.
 *
 * WHICH copy is resolved is not left to our own resolution order: the resolver
 * picks a copy that can produce the Volatile refs the host executor reads
 * (src/schemastery.js). Both call sites share one cached answer, so the row
 * Config and the executor Config cannot disagree.
 */
let Schema = null
try {
  Schema = (await loadSchemastery()).z ?? null
} catch (error) {
  Schema = null
  problemLog(
    '[gitbash-shell] @deepseek-ai/schemastery is not resolvable here; the row Config surface is absent'
    + ' (the preset registration and the client half do not depend on it): '
    + (error && error.message || String(error)),
  )
}

/** Default preset ids this plugin materializes, in roster order (configurable). */
export const PRESET_IDS = ['standard-gitbash', 'minimal-gitbash', 'code-gitbash', 'cordis-gitbash']

// ── unified path dialect: settings namespace + gate (v0.9.0) ───────────────
//
// The dialect (directive + translation wrapper) is ON by default and gated
// by the posixPaths boolean on this plugin's row Config (volatile, read live
// per dispatch), flipped from the plugin's settings card (src/client.js). The
// directive's text closure returns '' while off — empty context contributions
// are dropped at assembly, so a disabled dialect adds zero prompt noise; the
// wrapper reads the same value per dispatch and passes calls through.

/**
 * Row Config = this plugin's live settings surface (values persist under the
 * row id 'gitbash-shell'). Every editable field is volatile, so a change lands
 * on the next read without a remount. Absent (undefined) when schemastery is
 * unresolvable: cordis then passes the row config through unvalidated instead
 * of the whole row disappearing.
 */
export const Config = Schema === null ? undefined : Schema.object({
  // Row-level knob predating the Config surface (invariant 6): which preset
  // variants to serve. Ordinary config — an edit remounts the plugin, which
  // is the right weight for a list that changes the roster.
  presets: Schema.array(Schema.string()).default(PRESET_IDS),
  posixPaths: Schema.boolean().default(true).volatile(),
  virtualMounts: Schema.boolean().default(true).volatile(),
  globSplit: Schema.boolean().default(true).volatile(),
  errorDialect: Schema.boolean().default(true).volatile(),
  // Keep the historical field for reads. Its old default was true and can
  // already be persisted, so it never opts a program into literal scanning.
  codePaths: Schema.boolean().default(true).volatile(),
  programPathMode: Schema.string().default('strict').volatile(),
  programTemp: Schema.boolean().volatile(),
  /**
   * Whether DELEGATED agents (subagents, team members, nested children) also
   * use the Git Bash dialect (v0.27.0). Default ON — the historical behavior;
   * OFF keeps the dialect to the main agent, so a delegated request carries the
   * official shell semantics (no prompt rewrite, no path-argument translation,
   * no echo rewrite, no DSH_PATH_DIALECT fact). The executor itself is one
   * per-process provider, so Git Bash stays the binary either way.
   */
  subagentDialect: Schema.boolean().default(true).volatile(),
  gitAutocrlf: Schema.boolean().default(true).volatile(),
  bashPath: Schema.string().default('').volatile(),
  /**
   * Bash init script (issue #37, v0.45.0): path of a file every `bash -c`
   * must source before running the command. Implemented as `BASH_ENV`, the
   * shell's OWN hook for non-interactive shells — `bash -c` sources it once,
   * with none of `-l`'s side effects (no `cd $HOME`, no PATH reordering, no
   * profile output in stdout). The reported case is fnm/nvm-style node
   * managers: `eval "$(fnm env)"` in that file makes node/npm visible to every
   * tool call. Empty (default) = BASH_ENV is never set, behavior unchanged.
   * `~` expands to the home directory; the path must exist (a missing file is
   * silently ignored by bash, so a typo looks like "not set").
   */
  initScript: Schema.string().default('').volatile(),
  adoptSidebar: Schema.boolean().default(true).volatile(),
  /**
   * Whether the OFFICIAL sidebar terminal ("new terminal") is switched to the
   * resolved Git Bash (v0.29.0, task-25). Default ON — the user asked for
   * exactly this ("自动检测 … 帮忙补上一个 gitbash 可以用"). On Windows without
   * this, dsh resolves the terminal shell from the environment, which on a
   * machine whose PATH `bash` is the WSL launcher means the new terminal starts
   * Ubuntu, not Git Bash. Only ever writes when the terminal has NO shell of
   * its own: an explicit choice is never overwritten.
   */
  autoTerminalShell: Schema.boolean().default(true).volatile(),
  /**
   * Dedupe switch against dsh-ptc-cordis-preset (their issue #7, v0.25.0):
   * ON while that plugin is installed AND materializing its `PTC 创造模式`
   * against Git Bash drops OUR `创造模式 · Git Bash` from the roster, because
   * the two describe the same mode. Default OFF — the historical four-variant
   * roster is unchanged until asked for. The same state is rendered on their
   * settings card too (their card binds this row through configForms), so
   * changing it on either side changes it here.
   */
  suppressPeerCordis: Schema.boolean().default(false).volatile(),
  /**
   * Serve the four `* · Git Bash` VARIANT presets (v0.34.x behaviour) instead
   * of relying on the inline tool patch (v0.35.0). Default OFF for every user
   * — new and existing — per the owner's explicit call: the official presets
   * carry Git Bash through the per-agent tool patch, the roster stays the
   * official four, and the variants remain one switch away for anyone who
   * wants the duplicated roster back. OFF also stops the reconcile from
   * registering variants; a session pinned to a variant id must re-select an
   * official preset (the roster flip is announced in the CHANGELOG).
   */
  variantPresets: Schema.boolean().default(false).volatile(),
  /**
   * Extra tools whose path arguments are consumed ON THIS MACHINE (issue
   * #48), in addition to the built-in official file/shell tools and the
   * ops_ and gb_ bridges. Everything else — WSL, SSH, container and unknown
   * third-party tools — receives its arguments UNCHANGED, because a Linux
   * guest needs /home/x as /home/x, not C:/Program Files/Git/home/x.
   * Accepts exact names and prefix* wildcards (e.g. my_tool or my_*).
   */
  localTools: Schema.array(Schema.string()).default([]).volatile(),
  /**
   * Show the host `pwsh` tool to agents (v0.39.0 semantics; default OFF).
   * Route B keeps the official pwsh executor in place, so the tool is REAL
   * PowerShell (7 first per the official resolver) — showing it is a pure
   * product choice. OFF (default) hides it per agent: the host stays
   * bash-first. The retired v0.37 `pwsh7` side-channel is gone; this switch
   * now controls the real thing.
   */
  pwshTool: Schema.boolean().default(false).volatile(),
  // Maintainer PR #26 decision: one live opt-out for refusal and companions.
  experimentalNative: Schema.boolean().default(true).volatile(),
  nativeQuotaMiB: Schema.number().default(256).volatile(),
  nativeRetentionHours: Schema.number().default(24).volatile(),
  nativeSaveAll: Schema.boolean().default(false).volatile(),
  /**
   * Issue #45: hide ONLY `gitbash_to_native_path`. The total switch above still
   * owns `gitbash_native` and the fail-closed refusal; turning this OFF keeps
   * both. Default ON preserves the v0.52.0 tool face for existing users.
   */
  pathTool: Schema.boolean().default(true).volatile(),
  /**
   * Publish the FastCtx file tools (`gb_*`) through the local MCP bridge.
   * Default OFF (dsh-ops 0.3.0 supersedes it); Windows-only payload, and it
   * stands down entirely when dsh-ops is present.
   */
  fastctxTools: Schema.boolean().default(false).volatile(),
  /**
   * Run supported agents through the GLOBAL PTC run_code SDK instead of a
   * native per-tool face (default OFF).
   *
   * The root executor is a profile-patch decision read at boot, so this is a
   * patch write and not a live toggle: the switch's intent is persisted now,
   * while the patch rows are adopted at the next start (and lifted by the
   * next start after OFF, or by disposal when this plugin is disabled or
   * uninstalled). The field is VOLATILE because the host settings seam
   * refuses to persist a non-volatile Config field ("Config field … is not
   * volatile") — a non-volatile switch could never be turned on from the
   * settings card. Volatile here means writable, not live: apply() still
   * reads the value once and writes the patch for the next boot.
   *
   * OFF never adopts new rows; OFF/disable/uninstall lifts only receipted
   * rows whose data AND comments are still exactly what this switch wrote.
   *
   * What it writes (see src/global-ptc.js): `tool-registry-native` off and
   * `tool-registry-ptc` on. preset-minimal is deliberately NOT restated: its
   * complete persona erases the SDK, so minimal is outside this switch's
   * supported presets and needs a deployment-owned preset override instead.
   */
  globalPtcSdk: Schema.boolean().default(false).volatile(),
})

/** Read one Config value: a Volatile ref, or a plain value from a test. */
export function valueOf(value) {
  return value && typeof value.get === 'function' ? value.get() : value
}

/**
 * This row's OWN live `bashPath` (issue #13): apply()'s `config` parameter IS
 * the `gitbash-shell` row's resolved Config, so reading it here replaces the
 * settings-service detour (`settingsBashPath`) that could read '' at apply
 * time on hosts where the service is describe()/update()-only or not injected
 * yet. Volatile refs mean a settings edit lands on the next read, no listener.
 * @param {object|undefined} config - apply()'s resolved Config (may be absent).
 * @returns {string} the row's `bashPath`, '' when unset or unreadable.
 */
export function rowBashPath(config) {
  try {
    const value = config && typeof config === 'object' ? valueOf(config.bashPath) : undefined
    return typeof value === 'string' ? value.trim() : ''
  } catch {
    return ''
  }
}

/**
 * Live settings reader for everything wired inside apply(): it reads this
 * plugin's own Config refs (no listener needed — every consumer here already
 * re-reads per dispatch/assembly).
 * @param {object} ctx - the plugin's mounting context (kept for the call shape).
 * @param {object|undefined} config - apply()'s resolved Config.
 * @returns {{ dialect: () => object, posix: () => boolean, adoptSidebar: () => boolean, suppressPeerCordis: () => boolean }}
 */
export function makeLiveReader(ctx, config) {
  const hasConfig = !!(config && typeof config === 'object')
  const dialect = () => {
    if (!hasConfig) {
      // No row Config (schemastery unresolvable): everything off except the
      // opt-out booleans.
      return {
        posixPaths: false, virtualMounts: false, globSplit: false, errorDialect: false,
        codePaths: false, programTemp: false, programPathMode: 'strict',
        gitAutocrlf: false, bashPath: '', subagentDialect: true, autoTerminalShell: true,
        localTools: [],
      }
    }
    const bash = valueOf(config.bashPath)
    const localTools = valueOf(config.localTools)
    const codePaths = valueOf(config.codePaths) !== false
    const programTemp = valueOf(config.programTemp)
    return {
      posixPaths: valueOf(config.posixPaths) === true,
      virtualMounts: valueOf(config.virtualMounts) === true,
      globSplit: valueOf(config.globSplit) === true,
      errorDialect: valueOf(config.errorDialect) === true,
      codePaths,
      programTemp: typeof programTemp === 'boolean' ? programTemp : codePaths,
      programPathMode: valueOf(config.programPathMode) === 'legacy' ? 'legacy' : 'strict',
      gitAutocrlf: valueOf(config.gitAutocrlf) === true,
      // Default ON: delegated agents keep the dialect unless the user opts out.
      subagentDialect: valueOf(config.subagentDialect) !== false,
      bashPath: typeof bash === 'string' ? bash : '',
      localTools: Array.isArray(localTools) ? localTools.filter((name) => typeof name === 'string') : [],
      adoptSidebar: valueOf(config.adoptSidebar) !== false,
      // Default ON (v0.29.0): the official terminal is ours unless opted out.
      autoTerminalShell: valueOf(config.autoTerminalShell) !== false,
      // Default OFF (v0.35.0): the official presets carry Git Bash through the
      // inline tool patch; the variant roster is opt-in.
      variantPresets: valueOf(config.variantPresets) === true,
      // Default OFF (v0.39.0): route B keeps the real pwsh tool hidden unless
      // the user explicitly shows it.
      pwshTool: valueOf(config.pwshTool) === true,
      // Default OFF (v0.39.4, dsh-ops 0.3.0): FastCtx is dead upstream and dsh-ops ships stronger native ops_* file tools; an explicit true re-enables the bridge. It still stands down when dsh-ops is present.
      fastctxTools: valueOf(config.fastctxTools) === true,
      // Default OFF: the root executor keeps its official native shape until
      // the profile patch says otherwise (see src/global-ptc.js).
      globalPtcSdk: valueOf(config.globalPtcSdk) === true,
    }
  }
  return {
    dialect,
    posix: () => dialect().posixPaths === true,
    adoptSidebar: () => dialect().adoptSidebar !== false,
    autoTerminalShell: () => dialect().autoTerminalShell !== false,
    variantPresets: () => (hasConfig ? valueOf(config.variantPresets) === true : false),
    pwshTool: () => (hasConfig ? valueOf(config.pwshTool) === true : false),
    experimentalNative: () => (hasConfig ? valueOf(config.experimentalNative) !== false : true),
    nativeStorage: () => ({
      quotaMiB: valueOf(config?.nativeQuotaMiB), retentionHours: valueOf(config?.nativeRetentionHours),
      saveAll: valueOf(config?.nativeSaveAll),
    }),
    // Issue #45: independent default-ON gate for gitbash_to_native_path only.
    pathTool: () => (hasConfig ? valueOf(config.pathTool) !== false : true),
    fastctxTools: () => (hasConfig ? valueOf(config.fastctxTools) === true : false),
    // Default OFF: only an explicit true asks for deduplication.
    suppressPeerCordis: () => (hasConfig ? valueOf(config.suppressPeerCordis) === true : false),
  }
}
