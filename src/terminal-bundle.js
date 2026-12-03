/**
 * dsh-gitbash-shell — OFFICIAL persistent-terminal bundle adoption (v0.41.0).
 *
 * The experimental terminal bundle (@deepseek-ai/dsh-experimental-terminal-bundle)
 * ships its shell backends behind a bundle patch. Two generations exist:
 *
 *  - OLD (through dsh 0.2.3-alpha.2): two per-backend child rows,
 *    `optional-terminal-bash` (disabled on win32) and
 *    `optional-terminal-pwsh` (enabled on win32). Adopting means overriding
 *    those rows in the profile patch and pointing the bash row at Git Bash.
 *  - NEW (dsh 0.2.3-alpha.3+): ONE `optional-terminal-panel` child row whose
 *    `config.preferredShells` selects shells by executable name. Its bundle
 *    default on win32 is `['pwsh', 'powershell']`, so a Git Bash house must
 *    write `['bash']` there instead. The old per-backend rows no longer exist
 *    in the bundle, so any override row left by an older plugin version is a
 *    dead patch target ("patch target not found") and is lifted only when it
 *    still carries THIS plugin's exact, verified signature.
 *
 * Fixing either generation needs a PROFILE-PATCH edit, not the settings service:
 *  - the bundle rows are group CHILDREN, and the host patch algorithm addresses
 *    children by id (buildMap recurses into group config arrays), so a profile
 *    patch row overrides the bundle row (bundle patches are read BEFORE the
 *    profile patch file — packages/boot/app-boot/src/profile-context.ts:57);
 *  - configEditor CANNOT do this (measured, packages/boot/config-editor):
 *    entries() only sees include-mounted TOP-LEVEL rows, and edit() only
 *    writes the config key, never a row-level `disabled`.
 *
 * So this module edits the profile patch file directly, with the same care the
 * official editor takes: `yaml`'s parseDocument (comments and !!js expressions
 * survive untouched), targeted edits, a re-parse self-check, an atomic write,
 * a verify-by-reread and a rollback to the previous bytes on any mismatch.
 * HARD RULES (inherited from terminal-shell.js): never overwrite an explicit
 * user choice, only ever write a VERIFIED Git Bash path, and re-read after
 * writing.
 *
 * The bundle not being mounted is the normal state for most hosts: nothing is
 * written then, and the session-tool inline patch keeps owning the shell story.
 *
 * @module dsh-gitbash-shell/terminal-bundle
 */

import { normalizeBashPath } from './bash-path.js'

/** Bundle row that mounts the terminal_* tool suite — its presence (enabled) IS the bundle. */
export const TERMINAL_BUNDLE_TOOL_ROW = 'optional-tool-terminal'
/** OLD generation: bundle row for the persistent bash backend (disabled on win32 by the bundle itself). */
export const TERMINAL_BUNDLE_BASH_ROW = 'optional-terminal-bash'
/** OLD generation: bundle row for the persistent pwsh backend (enabled on win32 by the bundle itself). */
export const TERMINAL_BUNDLE_PWSH_ROW = 'optional-terminal-pwsh'
/** NEW generation (dsh 0.2.3-alpha.3+): the single terminal panel row with preferredShells. */
export const TERMINAL_PANEL_ROW = 'optional-terminal-panel'

const JS_TAG = 'tag:yaml.org,2002:js'

/** Live dialect fact for the prompt-assembly waterfall (read by index.js).
 * True only when the persistent terminal provably runs this host's Git Bash. */
export const terminalDialect = { gitBash: false }

/**
 * State of one bundle child row as the loader currently has it:
 * 'active' (present and enabled), 'disabled' (present but disabled in the
 * profile patch), or 'absent' (not mounted at all).
 * @returns {Promise<'active'|'disabled'|'absent'>}
 */
async function detectEntryState(ctx, id) {
  let state = 'absent'
  await ctx.inject(['loader'], (loaderCtx) => {
    const entries = loaderCtx?.get?.('loader')?.entries?.()
    if (typeof entries?.[Symbol.iterator] !== 'function') return
    for (const entry of entries) {
      if (entry?.options?.id !== id) continue
      state = entry.options.disabled === true ? 'disabled' : 'active'
      break
    }
  })
  return state
}

/**
 * Is the official terminal bundle mounted with its tool row active? The tool
 * row's presence is what turns terminal_open on — the shell backends without
 * it are inert. Reads through the loader service the same way the ops
 * presence probe does (an async fiber, so this awaits).
 * @param {object} ctx - host context carrying `inject`.
 * @returns {Promise<boolean>}
 */
export async function detectTerminalBundle(ctx) {
  return (await detectEntryState(ctx, TERMINAL_BUNDLE_TOOL_ROW)) === 'active'
}

/**
 * Which terminal-panel generation does this host mount? 'active' means the
 * alpha.3+ panel row exists and is enabled; 'disabled' means the user disabled
 * it (we must not resurrect per-backend rows then); 'absent' means this is an
 * older host and the legacy per-backend rows are the right ones to adopt.
 * @param {object} ctx - host context carrying `inject`.
 * @returns {Promise<'active'|'disabled'|'absent'>}
 */
export async function detectTerminalPanelState(ctx) {
  return detectEntryState(ctx, TERMINAL_PANEL_ROW)
}

/**
 * Read the plugin config entry for one legacy patch row (the fields this
 * module owns). Takes the RAW parsed patch entry (`config` wrapper included)
 * and returns the FLATTENED facts; undefined when the input is not a
 * row-shaped object.
 *
 * `opaque` marks an owned field whose value is not a plain boolean/string
 * (for example a `!!js` expression). The writer must never replace such a
 * field with a literal: an expression is a user/bundle condition, not an
 * unset default.
 * @param {unknown} row - a parsed patch entry.
 * @returns {{disabled?: boolean, shellPath?: string, opaque?: true}|undefined}
 */
export function readPatchRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return undefined
  const out = {}
  if (row.disabled === true) out.disabled = true
  else if (row.disabled === false) out.disabled = false
  else if (row.disabled !== undefined) out.opaque = true
  const config = row.config
  if (config && typeof config === 'object' && !Array.isArray(config)) {
    if (typeof config.shellPath === 'string') out.shellPath = config.shellPath
    else if (config.shellPath !== undefined) out.opaque = true
  }
  return out
}

/**
 * Pure decision: should (and how exactly) the profile patch adopt the OLD
 * per-backend shell rows for this host? Mirrors terminal-shell's
 * planTerminalAdopt shape — one action + one human reason, every state
 * enumerable and testable.
 * @param {{platform?: string, enabled?: boolean, mounted?: boolean, resolved?: string, rows?: {bash?: {disabled?: boolean, shellPath?: string, opaque?: true}, pwsh?: {disabled?: boolean, opaque?: true}}}} input - rows are the FLATTENED row facts (readPatchRow/currentBundleRows output).
 * @returns {{action: string, reason: string, bash?: {disabled: boolean, shellPath?: string}, pwsh?: {disabled: boolean}}}
 */
export function planTerminalBundleAdopt(input) {
  const { platform, enabled, mounted, resolved, rows } = input ?? {}
  if (platform !== 'win32') {
    return { action: 'skip-platform', reason: 'the persistent terminal bundle keeps its own POSIX bash backend; nothing to adopt off-Windows' }
  }
  if (mounted !== true) {
    return { action: 'bundle-absent', reason: 'the persistent terminal bundle is not mounted (or its tool row is disabled) — nothing to adopt' }
  }
  if (enabled !== true) {
    return { action: 'skip-disabled', reason: 'autoTerminalShell is off — the bundle keeps its official shell backends' }
  }
  if (typeof resolved !== 'string' || resolved.trim() === '') {
    return { action: 'skip-unresolved', reason: 'no verified Git Bash executable on this host — the bundle keeps its official backends' }
  }
  const shellPath = resolved.trim()
  // `rows` carries the FLATTENED facts (readPatchRow/currentBundleRows output):
  // { disabled?, shellPath?, opaque? } — not the raw patch row with its config wrapper.
  const bash = rows?.bash
  const pwsh = rows?.pwsh
  if (bash?.opaque === true) {
    return {
      action: 'kept-user-choice',
      reason: 'the persistent bash backend row carries a non-literal disabled/shellPath value (for example !!js) — not replacing an explicit condition with a literal',
    }
  }
  if (bash === undefined) {
    // No user/bundle override row yet: write ours, and disable the pwsh backend
    // ONLY when no row of its own exists (a user-written row is never touched).
    const pwshWrite = pwsh === undefined ? { disabled: true } : undefined
    return {
      action: 'adopt',
      reason: pwshWrite
        ? 'writing the persistent-terminal overrides: bash backend on the verified Git Bash, pwsh backend off'
        : 'writing the persistent-terminal bash-backend override on the verified Git Bash; a pwsh-backend row already exists and is left alone',
      bash: { disabled: false, shellPath },
      ...(pwshWrite ? { pwsh: pwshWrite } : {}),
    }
  }
  if (bash.disabled === true) {
    return { action: 'kept-user-choice', reason: 'the profile patch explicitly disables the persistent bash backend — not touching an explicit user choice' }
  }
  const configured = typeof bash.shellPath === 'string' ? bash.shellPath.trim() : ''
  if (configured === '') {
    // Row exists, backend on, but shellPath left at the bundle's POSIX default
    // (/bin/bash) — that cannot work on Windows. Completing it is not a user
    // override: the field is EMPTY.
    return {
      action: 'update-shellpath',
      reason: 'the bash backend row is enabled but shellPath is unset (the bundle default /bin/bash cannot work on Windows); completing it with the verified Git Bash',
      bash: { disabled: false, shellPath },
    }
  }
  if (normalizeBashPath(configured) !== normalizeBashPath(shellPath)) {
    return { action: 'kept-user-choice', reason: `the persistent bash backend already points at "${configured}" — not overwriting an explicit user choice` }
  }
  if (pwsh !== undefined && pwsh.disabled !== true) {
    return { action: 'unchanged', reason: 'the persistent terminal already runs the verified Git Bash; the pwsh backend row is also enabled (a user choice we do not touch)' }
  }
  return { action: 'unchanged', reason: 'the persistent terminal already runs the verified Git Bash (bash row on it, pwsh backend off)' }
}

/** Shell executable name as terminal-controller compares it (basename, case-insensitive, no .exe). */
function shellKind(name) {
  return String(name).trim().toLowerCase().replace(/\.exe$/i, '')
}

/**
 * Pure decision for the alpha.3+ terminal-panel generation. The panel picks a
 * shell by executable NAME from the discovered candidates (`preferredShells`),
 * so the only override this plugin may write is `['bash']` — and only when the
 * key is absent. An explicit list is a user priority and is never reordered or
 * replaced; bash must be FIRST to prove the terminal will use it.
 * @param {{platform?: string, enabled?: boolean, mounted?: boolean, panel?: 'active'|'disabled'|'absent', resolved?: string, rows?: {panel?: {preferredShells?: string[], opaque?: true}}}} input
 * @returns {{action: string, reason: string, panel?: {preferredShells: string[]}, panelBash?: boolean}}
 */
export function planTerminalPanelAdopt(input) {
  const { platform, enabled, mounted, panel, resolved, rows } = input ?? {}
  if (platform !== 'win32') {
    return { action: 'skip-platform', reason: 'the persistent terminal panel keeps its own shell selection; nothing to adopt off-Windows' }
  }
  if (mounted !== true) {
    return { action: 'bundle-absent', reason: 'the persistent terminal bundle is not mounted (or its tool row is disabled) — nothing to adopt' }
  }
  if (panel === 'disabled') {
    return { action: 'panel-disabled', reason: 'the profile patch disables the official terminal panel — not resurrecting the previous per-backend rows' }
  }
  if (panel !== 'active') {
    return { action: 'legacy-generation', reason: 'this host has no terminal-panel row; the per-backend generation is the one to adopt' }
  }
  if (enabled !== true) {
    return { action: 'skip-disabled', reason: 'autoTerminalShell is off — the terminal panel keeps its official shell selection' }
  }
  if (typeof resolved !== 'string' || resolved.trim() === '') {
    return { action: 'skip-unresolved', reason: 'no verified Git Bash executable on this host — the terminal panel keeps its official shell selection' }
  }
  const current = rows?.panel
  if (current?.opaque === true) {
    return { action: 'kept-user-choice', reason: 'the terminal-panel row carries a non-literal preferredShells/disabled value (for example !!js) — not replacing an explicit condition with a literal' }
  }
  if (!Array.isArray(current?.preferredShells)) {
    return {
      action: current === undefined ? 'adopt' : 'update-shells',
      reason: current === undefined
        ? 'the official terminal panel has no preferredShells override; preferring bash so the persistent terminal runs the verified Git Bash'
        : 'the terminal-panel row has no preferredShells key; adding bash so the persistent terminal runs the verified Git Bash',
      panel: { preferredShells: ['bash'] },
      panelBash: true,
    }
  }
  const preferred = current.preferredShells
  if (preferred.length === 0) {
    return { action: 'kept-user-choice', reason: 'the terminal-panel row sets an empty preferredShells list — an explicit choice to use the environment default shell' }
  }
  if (shellKind(preferred[0]) === 'bash') {
    return { action: 'unchanged', reason: 'the official terminal panel already prefers bash first', panelBash: true }
  }
  if (preferred.some((name) => shellKind(name) === 'bash')) {
    return { action: 'kept-user-choice', reason: 'the terminal-panel preferredShells list puts bash after another shell — not reordering an explicit priority' }
  }
  return { action: 'kept-user-choice', reason: `the terminal-panel already points at [${preferred.join(', ')}] — not overwriting an explicit user choice` }
}

/** Names of a YAMLMap's keys, or undefined when the node is not a plain map. */
function mapKeyNames(node) {
  const items = node?.items
  if (!Array.isArray(items)) return undefined
  const names = []
  for (const pair of items) {
    const key = pair?.key?.value
    if (typeof key !== 'string') return undefined
    names.push(key)
  }
  return names
}

/** True when the map has ONLY the allowed keys (an empty/absent config allowed). */
function hasOnlyKeys(node, allowed) {
  if (node === undefined) return true
  const names = mapKeyNames(node)
  if (names === undefined) return false
  return names.every((name) => allowed.includes(name))
}

/**
 * Extract the current override rows for our ids from a parsed patch document.
 * Legacy rows get an `extra` marker when they carry any field this plugin did
 * not write — such a row is never lifted, even if disabled/shellPath still
 * look like ours. The panel row keeps arbitrary config (only preferredShells
 * is read) and is marked opaque when preferredShells is not a plain string
 * sequence.
 * @param {object} yaml - the eemeli yaml module (isMap/isSeq/getIn surface).
 * @param {object} document - a yaml parseDocument result.
 * @returns {{bash?: object, pwsh?: object, panel?: object}}
 */
export function currentBundleRows(yaml, document) {
  const out = {}
  const items = document?.contents?.items
  if (!Array.isArray(items)) return out

  const readLegacy = (id, configKeys) => {
    const index = findRow(yaml, document, id)
    if (index < 0) return undefined
    const item = items[index]
    const row = {}
    // keepScalar: a !!js expression resolves to a string, so the resolved
    // value alone cannot distinguish it from a literal. Only a plain scalar
    // with the expected JS type is safe to rewrite; anything else is opaque.
    const disabled = item.getIn?.(['disabled'], true)
    if (typeof disabled?.value === 'boolean' && disabled.tag !== JS_TAG) row.disabled = disabled.value
    else if (disabled !== undefined) row.opaque = true
    const configNode = item.getIn?.(['config'], true)
    if (configNode !== undefined && yaml.isMap?.(configNode) !== true) {
      row.opaque = true
    } else {
      if (hasOnlyKeys(configNode, configKeys) !== true) row.extra = true
      const shellPath = item.getIn?.(['config', 'shellPath'], true)
      if (typeof shellPath?.value === 'string' && shellPath.tag !== JS_TAG) row.shellPath = shellPath.value
      else if (shellPath !== undefined) row.opaque = true
    }
    if (hasOnlyKeys(item, ['id', 'disabled', 'config']) !== true) row.extra = true
    return row
  }

  const readPanel = () => {
    const index = findRow(yaml, document, TERMINAL_PANEL_ROW)
    if (index < 0) return undefined
    const item = items[index]
    const row = {}
    const disabled = item.getIn?.(['disabled'], true)
    if (typeof disabled?.value === 'boolean' && disabled.tag !== JS_TAG) row.disabled = disabled.value
    else if (disabled !== undefined) row.opaque = true
    const configNode = item.getIn?.(['config'], true)
    if (configNode !== undefined && yaml.isMap?.(configNode) !== true) {
      row.opaque = true
    } else {
      const shells = item.getIn?.(['config', 'preferredShells'], true)
      if (shells !== undefined) {
        if (yaml.isSeq?.(shells) !== true) {
          row.opaque = true
        } else {
          const names = []
          for (const node of shells.items) {
            if (typeof node?.value === 'string' && node.tag !== JS_TAG) names.push(node.value)
            else { row.opaque = true; break }
          }
          if (row.opaque !== true) row.preferredShells = names
        }
      }
    }
    return row
  }

  const bash = readLegacy(TERMINAL_BUNDLE_BASH_ROW, ['shellPath'])
  if (bash !== undefined) out.bash = bash
  const pwsh = readLegacy(TERMINAL_BUNDLE_PWSH_ROW, [])
  if (pwsh !== undefined) out.pwsh = pwsh
  const panel = readPanel()
  if (panel !== undefined) out.panel = panel
  return out
}

/**
 * Last matching row index for an id (later rows win, mirroring the host patch
 * algorithm); skips insert rows, same guards as config-editor's lookup.
 * @returns {number} index or -1.
 */
export function findRow(yaml, document, id) {
  const items = document?.contents?.items
  if (!Array.isArray(items)) return -1
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]
    if (!yaml.isMap?.(item)) continue
    if (item.getIn?.(['insert']) !== undefined) continue
    if (item.getIn?.(['id']) !== id) continue
    return i
  }
  return -1
}

/**
 * Which DEAD legacy rows are safe to remove on an alpha.3+ host? Only the
 * exact rows this plugin wrote for the previous generation:
 *  - bash: disabled false, shellPath equal to the verified Git Bash, no other
 *    keys/options (an extra shellArg, timeout or comment-owned field means the
 *    row may be a user's and must stay);
 *  - pwsh: disabled true, no shellPath, no other keys/options.
 * @param {{bash?: object, pwsh?: object}} rows - currentBundleRows output.
 * @param {string} resolved - verified Git Bash path.
 * @returns {{bash: boolean, pwsh: boolean}}
 */
export function legacyRowsToLift(rows, resolved) {
  const target = typeof resolved === 'string' && resolved.trim() !== '' ? normalizeBashPath(resolved.trim()) : ''
  const clean = (row) => row !== undefined && row.opaque !== true && row.extra !== true
  const bash = target !== ''
    && clean(rows?.bash)
    && rows.bash.disabled === false
    && typeof rows.bash.shellPath === 'string'
    && normalizeBashPath(rows.bash.shellPath) === target
  const pwsh = clean(rows?.pwsh)
    && rows.pwsh.disabled === true
    && rows.pwsh.shellPath === undefined
  return { bash: bash === true, pwsh: pwsh === true }
}

/** True when the patch's panel row prefers bash first (the only provable Git Bash state we can read from the patch). */
function panelPrefersBash(rows) {
  const panel = rows?.panel
  return panel !== undefined
    && panel.opaque !== true
    && Array.isArray(panel.preferredShells)
    && panel.preferredShells.length > 0
    && shellKind(panel.preferredShells[0]) === 'bash'
}

const PANEL_FRAGMENT = `- id: ${TERMINAL_PANEL_ROW}\n  config:\n    preferredShells:\n      - bash\n`

/**
 * Rewrite the profile patch file so the official persistent terminal runs the
 * verified Git Bash. Reads, plans, writes only when a real change is needed,
 * re-parses its own output as a self-check, writes atomically, verifies by
 * re-reading and rolls back to the previous bytes on any mismatch.
 * @param {{readFile: Function, writeFileAtomic: Function, yaml: Function}} io - injected IO (fs + yaml loader).
 * @param {{platform?: string, enabled?: boolean, mounted?: boolean, panel?: 'active'|'disabled'|'absent', resolved?: string, patchPath: string}} input
 * @returns {Promise<{action: string, status: string, reason?: string, generation?: string, panelBash?: boolean, shellPath?: string, pwshRowWritten?: boolean, lifted?: string[]}>}
 */
export async function adoptTerminalBundlePatch(io, input) {
  const done = (action, status, reason, extra = {}) => ({ action, status, reason, ...extra })
  const { patchPath } = input
  let yamlModule
  try {
    yamlModule = await io.yaml()
  } catch (error) {
    return done('skip-modules', 'skip-modules', undefined, { detail: `the yaml document module is unavailable (${error?.message ?? error})` })
  }
  if (typeof yamlModule?.parseDocument !== 'function' || typeof yamlModule?.isSeq !== 'function' || typeof yamlModule?.isMap !== 'function') {
    return done('skip-modules', 'skip-modules', undefined, { detail: 'the yaml document module lacks parseDocument/isSeq/isMap' })
  }

  let before
  try {
    before = await io.readFile(patchPath)
  } catch (error) {
    if (error?.code !== 'ENOENT') return done('skip-read', 'skip-read', undefined, { detail: `the profile patch could not be read (${error?.message ?? error})` })
    before = '[]\n'
  }

  const parse = (text) => yamlModule.parseDocument(text, {
    customTags: [{ tag: JS_TAG, resolve: (value) => value }],
  })

  const document = parse(before)
  if (Array.isArray(document?.errors) && document.errors.length > 0) {
    return done('skip-parse', 'skip-parse', undefined, { detail: 'the profile patch has YAML errors; refusing to edit a broken document' })
  }
  if (!yamlModule.isSeq(document?.contents)) {
    return done('skip-shape', 'skip-shape', undefined, { detail: 'the profile patch is not a YAML sequence; refusing to edit an unknown shape' })
  }

  const rows = currentBundleRows(yamlModule, document)
  const panelGeneration = input.panel === 'active' || input.panel === 'disabled'
  const plan = panelGeneration
    ? planTerminalPanelAdopt({ ...input, rows })
    : planTerminalBundleAdopt({ ...input, rows })

  // Explicit QUOTE_DOUBLE scalars: the patch stays human-readable and the
  // path keeps its quotes (the plain style a bare createNode produces is
  // valid but nothing like what a hand-written row looks like).
  const quotedScalar = (value) => {
    const node = new yamlModule.Scalar(value)
    node.type = 'QUOTE_DOUBLE'
    return node
  }

  // An empty patch file parses as a FLOW sequence ([]); once rows are added
  // it must print in block style or every new row comes out one-line flow.
  const blockStyle = () => { document.contents.flow = false }

  // A brand-new row is added by parsing a handwritten-looking FRAGMENT and
  // pushing its node: what lands on disk then reads exactly like the row a
  // careful human would write (block style, quoted path), instead of the
  // flow-style shape a bare createNode serializes to.
  const rowFromFragment = (text) => {
    const fragment = parse(text)
    if (Array.isArray(fragment?.errors) && fragment.errors.length > 0) return undefined
    return fragment?.contents?.items?.[0]
  }

  const fail = (status, reason, detail) => done(plan.action, status, reason, { detail })

  if (panelGeneration) {
    const panelWrite = plan.action === 'adopt' || plan.action === 'update-shells'
    // Lifting old rows is still a WRITE to the user's profile patch: the
    // autoTerminalShell switch (or a disabled/absent panel) must keep this run
    // read-only, exactly like the legacy generation's skip paths. Only a live
    // panel generation may clean up rows the plugin itself wrote.
    const canLift = input.platform === 'win32' && input.mounted === true && input.enabled === true && input.panel === 'active'
    const lift = canLift ? legacyRowsToLift(rows, input.resolved) : { bash: false, pwsh: false }
    const liftAny = lift.bash || lift.pwsh
    if (!panelWrite && !liftAny) {
      return done(plan.action, plan.action, plan.reason, {
        generation: 'panel',
        // Only an explicit bash-first list proves the panel will try Git Bash.
        panelBash: plan.panelBash === true && panelPrefersBash(rows),
      })
    }

    blockStyle()
    if (panelWrite) {
      const panelIndex = findRow(yamlModule, document, TERMINAL_PANEL_ROW)
      if (panelIndex >= 0) {
        const fragmentRow = rowFromFragment(PANEL_FRAGMENT)
        const shells = fragmentRow?.getIn?.(['config', 'preferredShells'])
        if (shells === undefined) return fail('write-failed', plan.reason, 'the terminal-panel preferredShells fragment did not parse; nothing was written')
        document.setIn([panelIndex, 'config', 'preferredShells'], shells)
      } else {
        const row = rowFromFragment(PANEL_FRAGMENT)
        if (row === undefined) return fail('write-failed', plan.reason, 'the new terminal-panel row fragment did not parse; nothing was written')
        document.add(row)
      }
    }

    const lifted = []
    if (lift.bash) {
      const index = findRow(yamlModule, document, TERMINAL_BUNDLE_BASH_ROW)
      if (index >= 0) { document.delete(index); lifted.push('bash') }
    }
    if (lift.pwsh) {
      const index = findRow(yamlModule, document, TERMINAL_BUNDLE_PWSH_ROW)
      if (index >= 0) { document.delete(index); lifted.push('pwsh') }
    }

    // Self-check before touching disk: the serialized document must re-parse clean.
    const serialized = String(document)
    const check = parse(serialized)
    if (Array.isArray(check?.errors) && check.errors.length > 0) {
      return fail('write-failed', plan.reason, 'the edited patch did not re-parse cleanly; nothing was written')
    }
    const checkedRows = currentBundleRows(yamlModule, check)
    if (panelWrite && !panelPrefersBash(checkedRows)) {
      return fail('write-failed', plan.reason, 'the edited patch lost the terminal-panel bash preference during serialization; nothing was written')
    }
    const checkedLift = legacyRowsToLift(checkedRows, input.resolved)
    if ((lift.bash && checkedLift.bash) || (lift.pwsh && checkedLift.pwsh)) {
      return fail('write-failed', plan.reason, 'the edited patch still carries an obsolete per-backend row; nothing was written')
    }

    try {
      await io.writeFileAtomic(patchPath, serialized)
    } catch (error) {
      return fail('write-failed', plan.reason, `the atomic write failed (${error?.message ?? error}); the previous patch bytes stand`)
    }

    try {
      const reread = parse(await io.readFile(patchPath))
      const after = currentBundleRows(yamlModule, reread)
      const afterLift = legacyRowsToLift(after, input.resolved)
      if (panelWrite && !panelPrefersBash(after)) {
        await io.writeFileAtomic(patchPath, before)
        return fail('write-failed', plan.reason, 'the written patch did not read back with the terminal-panel bash preference; rolled back to the previous bytes')
      }
      if ((lift.bash && afterLift.bash) || (lift.pwsh && afterLift.pwsh)) {
        await io.writeFileAtomic(patchPath, before)
        return fail('write-failed', plan.reason, 'the written patch still carries an obsolete per-backend row; rolled back to the previous bytes')
      }
    } catch (error) {
      try { await io.writeFileAtomic(patchPath, before) } catch { /* report the primary failure */ }
      return fail('write-failed', plan.reason, `the verification read failed (${error?.message ?? error}); rolled back to the previous bytes`)
    }

    const status = panelWrite ? (plan.action === 'adopt' ? 'adopted' : 'updated') : 'lifted'
    const reason = panelWrite
      ? plan.reason
      : 'removed obsolete persistent-terminal override rows this plugin wrote for the previous bundle generation'
    return done(plan.action, status, reason, {
      generation: 'panel',
      panelBash: panelWrite || (plan.panelBash === true && panelPrefersBash(rows)),
      shellPath: input.resolved,
      lifted,
    })
  }

  // ── OLD per-backend generation (hosts before dsh 0.2.3-alpha.3) ─────────
  if (plan.action !== 'adopt' && plan.action !== 'update-shellpath') {
    return done(plan.action, plan.action, plan.reason, {
      generation: 'legacy',
      ...(plan.action === 'unchanged' ? { panelBash: true } : {}),
    })
  }

  blockStyle()
  const bashIndex = findRow(yamlModule, document, TERMINAL_BUNDLE_BASH_ROW)
  const bashNode = plan.bash
  if (bashIndex >= 0) {
    document.setIn([bashIndex, 'disabled'], bashNode.disabled)
    document.setIn([bashIndex, 'config', 'shellPath'], quotedScalar(bashNode.shellPath))
  } else {
    const row = rowFromFragment(`- id: ${TERMINAL_BUNDLE_BASH_ROW}\n  disabled: ${bashNode.disabled}\n  config:\n    shellPath: ${JSON.stringify(bashNode.shellPath)}\n`)
    if (row === undefined) {
      return fail('write-failed', plan.reason, 'the new bash row fragment did not parse; nothing was written')
    }
    document.add(row)
  }
  let pwshRowWritten = false
  if (plan.pwsh && findRow(yamlModule, document, TERMINAL_BUNDLE_PWSH_ROW) < 0) {
    const row = rowFromFragment(`- id: ${TERMINAL_BUNDLE_PWSH_ROW}\n  disabled: ${plan.pwsh.disabled}\n`)
    if (row === undefined) {
      return fail('write-failed', plan.reason, 'the new pwsh row fragment did not parse; nothing was written')
    }
    document.add(row)
    pwshRowWritten = true
  }

  // Self-check before touching disk: the serialized document must re-parse clean.
  const serialized = String(document)
  const check = parse(serialized)
  if (Array.isArray(check?.errors) && check.errors.length > 0) {
    return fail('write-failed', plan.reason, 'the edited patch did not re-parse cleanly; nothing was written')
  }
  if (findRow(yamlModule, check, TERMINAL_BUNDLE_BASH_ROW) < 0) {
    return fail('write-failed', plan.reason, 'the edited patch lost the bash row during serialization; nothing was written')
  }

  try {
    await io.writeFileAtomic(patchPath, serialized)
  } catch (error) {
    return fail('write-failed', plan.reason, `the atomic write failed (${error?.message ?? error}); the previous patch bytes stand`)
  }

  // Verify by re-reading what actually landed on disk.
  try {
    const reread = parse(await io.readFile(patchPath))
    const after = currentBundleRows(yamlModule, reread)
    const bash = after.bash
    const pathOk = bash !== undefined
      && bash.disabled === false
      && typeof bash.shellPath === 'string'
      && normalizeBashPath(bash.shellPath) === normalizeBashPath(bashNode.shellPath)
    const pwshOk = !pwshRowWritten || readPatchRow(after.pwsh)?.disabled === true
    if (!pathOk || !pwshOk) {
      await io.writeFileAtomic(patchPath, before)
      return fail('write-failed', plan.reason, 'the written patch did not read back as intended; rolled back to the previous bytes')
    }
  } catch (error) {
    try { await io.writeFileAtomic(patchPath, before) } catch { /* report the primary failure */ }
    return fail('write-failed', plan.reason, `the verification read failed (${error?.message ?? error}); rolled back to the previous bytes`)
  }

  return done(plan.action, plan.action === 'adopt' ? 'adopted' : 'updated', plan.reason, {
    generation: 'legacy',
    panelBash: true,
    shellPath: bashNode.shellPath,
    pwshRowWritten,
  })
}

/**
 * One line per outcome, terminal-shell style.
 * @param {{action: string, status: string, reason?: string, detail?: string, shellPath?: string}} result
 * @returns {string}
 */
export function terminalBundleReport(result) {
  if (!result || typeof result !== 'object') return 'persistent terminal adoption returned nothing'
  if (typeof result.detail === 'string' && result.detail !== '') return `persistent terminal: ${result.status} — ${result.detail}`
  if (typeof result.reason === 'string' && result.reason !== '') return `persistent terminal: ${result.reason}`
  return `persistent terminal: ${result.status}`
}
