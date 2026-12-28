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
   * Show the host `pwsh` tool to agents (v0.39.0 semantics; default OFF).
   * Route B keeps the official pwsh executor in place, so the tool is REAL
   * PowerShell (7 first per the official resolver) — showing it is a pure
   * product choice. OFF (default) hides it per agent: the host stays
   * bash-first. The retired v0.37 `pwsh7` side-channel is gone; this switch
   * now controls the real thing.
   */
  pwshTool: Schema.boolean().default(false).volatile(),
  // Windows access guard. Default ON refuses Git Bash when policy is restricted or unknown.
  experimentalNative: Schema.boolean().default(true).volatile(),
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

/** Read the plugin's live executor and preset settings. */
export function makeLiveReader(ctx, config) {
  const hasConfig = !!(config && typeof config === 'object')
  return {
    gitAutocrlf: () => hasConfig && valueOf(config.gitAutocrlf) === true,
    adoptSidebar: () => !hasConfig || valueOf(config.adoptSidebar) !== false,
    autoTerminalShell: () => !hasConfig || valueOf(config.autoTerminalShell) !== false,
    variantPresets: () => (hasConfig ? valueOf(config.variantPresets) === true : false),
    pwshTool: () => (hasConfig ? valueOf(config.pwshTool) === true : false),
    experimentalNative: () => (hasConfig ? valueOf(config.experimentalNative) !== false : true),
    // Default OFF: only an explicit true asks for deduplication.
    suppressPeerCordis: () => (hasConfig ? valueOf(config.suppressPeerCordis) === true : false),
    globalPtcSdk: () => (hasConfig ? valueOf(config.globalPtcSdk) === true : false),
  }
}
