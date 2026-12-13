/**
 * dsh-gitbash-shell — global PTC SDK adoption (row switch, default OFF).
 *
 * WHY THIS EXISTS
 * A deployment that wants every agent to reach its tools through the PTC
 * `run_code` SDK instead of a per-tool native face needs the ROOT native row
 * off and PTC row on (`tool-executor-*` or `tool-registry-*`). That is a
 * profile-patch decision (bundle patches are read BEFORE the profile patch
 * file), so this module writes it the way the official editor would:
 * `yaml`'s parseDocument (comments and !!js expressions survive untouched),
 * targeted edits on known rows, a re-parse self-check, an atomic write, a
 * verify-by-reread and a rollback to the previous bytes on any mismatch.
 *
 * WHY NOT configEditor
 * Measured on packages/boot/config-editor: `entries()` only sees
 * include-mounted TOP-LEVEL rows and `edit()` only writes a config key, never
 * a row-level `disabled`. The same wall is documented in terminal-bundle.js;
 * the channel here is therefore the patch file, with the official editor's
 * own care.
 *
 * OWNERSHIP (review P0)
 * Lift never matches on a controlled field alone — see
 * `src/global-ptc-ownership.js` for the receipt that records exactly which
 * rows this switch wrote and their canonical fingerprints. A row the user
 * hand-wrote before ever toggling the switch has no receipt entry and is
 * therefore never deleted, even when it is byte-identical to ours.
 *
 * WHY preset-minimal IS NOT RESTATED (review P1)
 * minimal's `persona.complete: true` erases the PTC SDK at assembly, so a
 * minimal agent under a global PTC executor publishes `run_code` without a
 * callable SDK. The only way to fix that from here is a full restatement of
 * the preset, which AGENTS.md §4l rejects (it freezes the official row set at
 * the copy moment and drifts on every DSH upgrade; the fragment also omitted
 * the persistent-bash/persistent-pwsh descriptions). The switch therefore
 * writes ONLY the two executor rows and leaves minimal alone. A deployment
 * that needs minimal under PTC must own that restatement itself — the
 * CHANGELOG says so explicitly.
 *
 * WHAT IS NEVER DONE
 *  - A row the user shaped differently is never overwritten (kept-user-choice).
 *  - A non-literal row (`disabled: !!js …`) is never replaced by a literal.
 *  - Nothing is written when the switch is OFF.
 *  - OFF deletes only rows this switch wrote AND the user has not edited since.
 *
 * @module dsh-gitbash-shell/global-ptc
 */

import { readPatchRow } from './terminal-bundle.js'
import { OWNED_ROWS, globalPtcOwnership, yamlRowFingerprint } from './global-ptc-ownership.js'

/** Root registry row that exposes each tool natively on the wire. */
export const EXECUTOR_NATIVE_ROW = 'tool-registry-native'
/** Root registry row that exposes tools through the PTC run_code SDK. */
export const EXECUTOR_PTC_ROW = 'tool-registry-ptc'
/** Hosts with the executor packages still use these ids for both ON and OFF. */
export const LEGACY_EXECUTOR_NATIVE_ROW = 'tool-executor-native'
export const LEGACY_EXECUTOR_PTC_ROW = 'tool-executor-ptc'

/**
 * Pure decision: should (and how exactly) the profile patch adopt the global
 * PTC executor for this host?
 *
 * One action plus one human reason, every state enumerable and testable —
 * mirroring `planTerminalBundleAdopt`.
 *
 * @param {{enabled?: boolean, rows?: {native?: {disabled?: boolean, opaque?: true}, ptc?: {disabled?: boolean, opaque?: true}}}} input
 *   `rows` are the FLATTENED facts (`readPatchRow` output).
 * @returns {{action: string, reason: string, writeNative?: boolean, writePtc?: boolean}}
 */
export function planGlobalPtcAdopt(input) {
  const { enabled, rows } = input ?? {}
  if (enabled !== true) {
    return {
      action: 'skip-disabled',
      reason: 'globalPtcSdk is off — the root executor keeps its official shape (native face, no SDK)',
    }
  }

  const native = rows?.native
  const ptc = rows?.ptc

  // A non-literal value is somebody's condition, not our setting.
  if (native?.opaque === true || ptc?.opaque === true) {
    return {
      action: 'kept-user-choice',
      reason: 'a root executor row carries a non-literal value (for example !!js) — not replacing an explicit condition with a literal',
    }
  }
  // An explicit row that says the OPPOSITE of what the switch wants.
  if (native !== undefined && native.disabled !== true) {
    return {
      action: 'kept-user-choice',
      reason: 'the profile patch explicitly keeps the native root executor — not overriding an explicit user choice',
    }
  }
  if (ptc !== undefined && ptc.disabled !== false) {
    return {
      action: 'kept-user-choice',
      reason: 'the profile patch explicitly disables the PTC root executor — not overriding an explicit user choice',
    }
  }

  const writeNative = native === undefined
  const writePtc = ptc === undefined
  if (!writeNative && !writePtc) {
    return {
      action: 'unchanged',
      reason: 'the profile patch already runs every agent through the global PTC SDK (native off, ptc on)',
    }
  }
  return {
    action: 'adopt',
    reason: `writing the global PTC SDK overrides (${[
      writeNative ? 'native off' : undefined,
      writePtc ? 'ptc on' : undefined,
    ].filter(Boolean).join(', ')})`,
    writeNative,
    writePtc,
  }
}

/** The two slots and the row ids that may carry them in a profile patch. */
const ROW_PAIRS = [
  { key: 'native', current: EXECUTOR_NATIVE_ROW, legacy: LEGACY_EXECUTOR_NATIVE_ROW },
  { key: 'ptc', current: EXECUTOR_PTC_ROW, legacy: LEGACY_EXECUTOR_PTC_ROW },
]

/**
 * Extract the current override rows for the two slots this module owns.
 *
 * `native`/`ptc` prefer registry rows, falling back to executor rows to
 * preserve explicit choices during an upgrade. Use the separate `current`
 * and `legacy` sets to decide which overrides actually apply to this host.
 *
 * @param {object} document - a yaml parseDocument result.
 * @returns {{native?: object, ptc?: object, raw: object, fingerprints: object, indices: {native: number, ptc: number}, current: object, legacy: object, currentIndices: object, legacyIndices: object, entries: Map<string, {fact: object, index: number, fingerprint: string, current: boolean}>}}
 */
export function currentGlobalPtcRows(document) {
  const slots = { native: {}, ptc: {} }
  const items = document?.contents?.items
  if (Array.isArray(items)) {
    items.forEach((item, index) => {
      if (!item || typeof item !== 'object') return
      const id = typeof item.get === 'function' ? item.get('id') : item.id
      for (const pair of ROW_PAIRS) {
        if (id !== pair.current && id !== pair.legacy) continue
        slots[pair.key][id === pair.current ? 'current' : 'legacy'] = {
          index,
          plain: toPlain(item),
          fingerprint: yamlRowFingerprint(item),
        }
      }
    })
  }

  const current = {}
  const legacy = {}
  const raw = {}
  const fingerprints = {}
  const indices = { native: -1, ptc: -1 }
  const currentIndices = { native: -1, ptc: -1 }
  const legacyIndices = { native: -1, ptc: -1 }
  const entries = new Map()
  for (const pair of ROW_PAIRS) {
    const slot = slots[pair.key]
    if (slot.current) {
      current[pair.key] = readPatchRow(slot.current.plain)
      currentIndices[pair.key] = slot.current.index
      entries.set(pair.current, { fact: current[pair.key], index: slot.current.index, fingerprint: slot.current.fingerprint, current: true })
    }
    if (slot.legacy) {
      legacy[pair.key] = readPatchRow(slot.legacy.plain)
      legacyIndices[pair.key] = slot.legacy.index
      entries.set(pair.legacy, { fact: legacy[pair.key], index: slot.legacy.index, fingerprint: slot.legacy.fingerprint, current: false })
    }
    const effective = slot.current ?? slot.legacy
    if (effective) {
      raw[pair.key] = effective.plain
      fingerprints[pair.key] = effective.fingerprint
      indices[pair.key] = effective.index
    }
  }
  return {
    native: current.native ?? legacy.native,
    ptc: current.ptc ?? legacy.ptc,
    raw,
    fingerprints,
    indices,
    current,
    legacy,
    currentIndices,
    legacyIndices,
    entries,
  }
}

/** Convert a yaml node to plain JS data (no anchors, no tags). */
function toPlain(node) {
  if (node && typeof node.toJSON === 'function') {
    try { return node.toJSON() } catch { return undefined }
  }
  return node
}

/**
 * Apply (or lift) the global PTC SDK override through the profile patch file.
 *
 * @param {{readFile: (file: string) => Promise<string>, writeFileAtomic: (file: string, data: string) => Promise<void>, yaml: () => Promise<object>}} io
 * @param {{patchPath: string, enabled?: boolean, lift?: boolean, legacyExecutor?: boolean}} input
 *   `legacyExecutor` selects the host's tool-executor rows. Defaults to tool-registry.
 * @returns {Promise<{action: string, status: string, reason?: string, detail?: string, wrote?: string[]}>}
 */
export async function adoptGlobalPtcPatch(io, input) {
  const done = (action, status, reason, extra = {}) => ({ action, status, reason, ...extra })
  const { patchPath, enabled, lift } = input ?? {}
  const legacyExecutor = input?.legacyExecutor === true
  const nativeId = legacyExecutor ? LEGACY_EXECUTOR_NATIVE_ROW : EXECUTOR_NATIVE_ROW
  const ptcId = legacyExecutor ? LEGACY_EXECUTOR_PTC_ROW : EXECUTOR_PTC_ROW

  let yamlModule
  try {
    yamlModule = await io.yaml()
  } catch (error) {
    return done('skip-modules', 'skip-modules', undefined, { detail: `the yaml document module is unavailable (${error?.message ?? error})` })
  }
  if (typeof yamlModule?.parseDocument !== 'function' || typeof yamlModule?.isSeq !== 'function') {
    return done('skip-modules', 'skip-modules', undefined, { detail: 'the yaml document module lacks parseDocument/isSeq' })
  }

  const ownership = globalPtcOwnership(io, patchPath)

  let before
  try {
    before = await io.readFile(patchPath)
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      return done('skip-read', 'skip-read', undefined, { detail: `the profile patch could not be read (${error?.message ?? error})` })
    }
    before = '[]\n'
  }

  const parse = (text) => yamlModule.parseDocument(text, {
    customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (value) => value }],
  })

  const document = parse(before)
  if (Array.isArray(document?.errors) && document.errors.length > 0) {
    return done('skip-parse', 'skip-parse', undefined, { detail: 'the profile patch has YAML errors; refusing to edit a broken document' })
  }
  if (!yamlModule.isSeq(document?.contents)) {
    return done('skip-shape', 'skip-shape', undefined, { detail: 'the profile patch is not a YAML sequence; refusing to edit an unknown shape' })
  }

  // ── LIFT ────────────────────────────────────────────────────────────────
  // Delete a row only when BOTH hold: the receipt names it (this switch wrote
  // it) and the row still fingerprints to what was written (the user has not
  // edited it since). No receipt ⇒ nothing is owned ⇒ nothing is deleted.
  if (lift === true) {
    return ownership.run(async () => {
      const receipt = await ownership.read()
      const snapshot = currentGlobalPtcRows(document)
      const candidates = []
      const edited = []
      const blocked = []
      const missing = []
      for (const id of OWNED_ROWS) {
        const recorded = receipt.rows[id]
        if (typeof recorded !== 'string') continue
        const entry = snapshot.entries.get(id)
        if (entry === undefined) {
          missing.push(id)
          continue
        }
        if (entry.fingerprint !== recorded) {
          edited.push(id)
          continue
        }
        candidates.push([id, entry.index])
      }

      // Data ownership alone is not sufficient: deleting one override changes
      // the OTHER executor back to its base default (native ON, ptc OFF).
      // Simulate that composition before every splice. If the retained row is
      // enabled ptc, removing native would enable BOTH executors; if retained
      // native is disabled, removing ptc would leave NO executor. Opaque rows
      // are unknown and therefore block lifting too.
      const proposed = new Set(candidates.map(([id]) => id))
      const safeToLift = (id) => {
        // Only this host's pair participates in the root composition.
        if (id !== nativeId && id !== ptcId) return true
        const other = id === nativeId ? ptcId : nativeId
        if (proposed.has(other)) return true // both return to the official base: native only
        const otherEntry = snapshot.entries.get(other)
        if (otherEntry === undefined) return true // the sibling already uses its base default
        const fact = otherEntry.fact
        if (fact?.opaque === true || typeof fact?.disabled !== 'boolean') return false
        return id === nativeId ? fact.disabled === true : fact.disabled === false
      }
      const remove = []
      for (const candidate of candidates) {
        if (safeToLift(candidate[0])) remove.push(candidate)
        else blocked.push(candidate[0])
      }
      const kept = [...new Set([...edited, ...blocked])]
      const manualReasons = [
        edited.length > 0 ? `${edited.join(', ')} was edited after this switch wrote it` : '',
        blocked.length > 0 ? `lifting ${blocked.join(', ')} would leave zero or two root executors` : '',
      ].filter(Boolean).join('; ')
      if (remove.length === 0) {
        if (kept.length > 0) {
          return done('lift', 'kept-user-choice', `${manualReasons}; no rows were lifted — manual review is required`, { kept })
        }
        return done('unchanged', 'unchanged', 'no global PTC rows are owned by this switch; nothing changed')
      }
      document.contents.flow = false
      // Splice from the highest index down so earlier indices still hold.
      for (const [, index] of remove.slice().sort((a, b) => b[1] - a[1])) {
        try { document.contents.items.splice(index, 1) } catch { /* reported below */ }
      }
      const after = String(document)
      const check = parse(after)
      if (Array.isArray(check?.errors) && check.errors.length > 0) {
        return done('lift', 'write-failed', 'the edited patch did not re-parse cleanly; nothing was written')
      }
      try {
        await io.writeFileAtomic(patchPath, after)
      } catch (error) {
        return done('lift', 'write-failed', undefined, { detail: `the atomic write failed (${error?.message ?? error}); the previous patch bytes stand` })
      }
      // Drop only the lifted ids from the receipt. Edited or composition-
      // blocking rows stay owned on disk and in the receipt for the next OFF.
      const nextRows = { ...receipt.rows }
      for (const [id] of remove) delete nextRows[id]
      for (const id of missing) delete nextRows[id]
      const status = kept.length > 0 ? 'lifted-partial' : 'lifted'
      const reason = kept.length > 0
        ? `removed only rows that preserve exactly one root executor; manual review is required for ${kept.join(', ')} (${manualReasons})`
        : 'removed the global PTC rows this switch wrote'
      const extra = { wrote: remove.map(([id]) => id), ...(kept.length > 0 ? { kept } : {}) }
      try {
        await ownership.write({ version: 1, rows: nextRows })
      } catch (error) {
        // The patch is already correct; a stale receipt only means a later OFF
        // re-checks fingerprints (and finds the rows gone). Report, do not revert.
        return done('lift', status, reason, { ...extra, detail: `receipt write failed: ${error?.message ?? error}` })
      }
      return done('lift', status, reason, extra)
    })
  }

  // ── ADOPT ───────────────────────────────────────────────────────────────
  const rows = currentGlobalPtcRows(document)
  const active = legacyExecutor ? rows.legacy : rows.current
  const plan = planGlobalPtcAdopt({ enabled, rows: active })
  if (plan.action === 'skip-disabled' || plan.action === 'kept-user-choice') {
    return done(plan.action, plan.action, plan.reason)
  }
  const canMigrate = !legacyExecutor && (rows.legacy.native !== undefined || rows.legacy.ptc !== undefined)
  if (canMigrate) {
    // Keep an explicit legacy choice when the corresponding registry override
    // is absent. A matching legacy value cannot satisfy a registry override.
    const prior = planGlobalPtcAdopt({ enabled, rows })
    if (prior.action === 'kept-user-choice') return done(prior.action, prior.action, prior.reason)
  } else if (plan.action === 'unchanged') {
    return done(plan.action, plan.action, plan.reason)
  }

  return ownership.run(async () => {
    const receipt = await ownership.read()
    document.contents.flow = false
    const addFragment = (text) => {
      const fragment = parse(text)
      if (Array.isArray(fragment?.errors) && fragment.errors.length > 0) return undefined
      return fragment?.contents?.items?.[0]
    }
    // Upgrade only. Never claim a pre-existing override or remove a legacy
    // row unless this switch wrote it and its data and comments still match.
    const migrated = []
    if (canMigrate) {
      const legacyRemove = []
      for (const { legacy: id } of ROW_PAIRS) {
        const entry = rows.entries.get(id)
        if (entry && entry.fingerprint === receipt.rows[id]) legacyRemove.push([id, entry.index])
      }
      for (const [id, index] of legacyRemove.sort((a, b) => b[1] - a[1])) {
        document.contents.items.splice(index, 1)
        migrated.push(id)
      }
    }
    if (plan.action === 'unchanged' && migrated.length === 0) return done(plan.action, plan.action, plan.reason)
    const adoptReason = migrated.length > 0 ? `${plan.reason}; migrating owned tool-executor rows to tool-registry rows` : plan.reason
    const wanted = [[nativeId, true], [ptcId, false]]
    const wrote = []
    for (const [id, disabled] of wanted) {
      if (rows.entries.has(id)) continue
      const row = addFragment(`- id: ${id}\n  disabled: ${disabled}\n`)
      if (row === undefined) return done('adopt', 'write-failed', adoptReason, { detail: `the ${id} row fragment did not parse; nothing was written` })
      document.add(row)
      wrote.push(id)
    }

    // Self-check before touching disk: the serialized document must re-parse.
    const serialized = String(document)
    const check = parse(serialized)
    if (Array.isArray(check?.errors) && check.errors.length > 0) {
      return done('adopt', 'write-failed', adoptReason, { detail: 'the edited patch did not re-parse cleanly; nothing was written' })
    }

    try {
      await io.writeFileAtomic(patchPath, serialized)
    } catch (error) {
      return done('adopt', 'write-failed', adoptReason, { detail: `the atomic write failed (${error?.message ?? error}); the previous patch bytes stand` })
    }

    // Verify by re-reading what actually landed on disk.
    let reread
    try {
      reread = parse(await io.readFile(patchPath))
    } catch (error) {
      try { await io.writeFileAtomic(patchPath, before) } catch { /* report the primary failure */ }
      return done('adopt', 'write-failed', adoptReason, { detail: `the verification read failed (${error?.message ?? error}); rolled back to the previous bytes` })
    }
    const after = currentGlobalPtcRows(reread)
    for (const [id, disabled] of wanted) {
      if (after.entries.get(id)?.fact?.disabled !== disabled) {
        try { await io.writeFileAtomic(patchPath, before) } catch { /* report the primary failure */ }
        return done('adopt', 'write-failed', adoptReason, { detail: `the written patch did not read back as intended (${id}); rolled back to the previous bytes` })
      }
    }

    // Record ownership ONLY for the rows this switch just wrote. A row that
    // already existed (even with the same value) is the user's and is never
    // claimed — that is what keeps OFF from deleting it. Migrated legacy ids
    // leave the receipt: their rows are no longer on disk.
    const nextRows = { ...receipt.rows }
    for (const id of migrated) delete nextRows[id]
    for (const id of wrote) {
      const fingerprint = after.entries.get(id)?.fingerprint
      if (fingerprint !== undefined) nextRows[id] = fingerprint
    }
    try {
      await ownership.write({ version: 1, rows: nextRows })
    } catch (error) {
      // The patch is written and correct; without a receipt the rows simply
      // become unowned (OFF will leave them alone). Report, do not revert.
      return done('adopt', 'adopted', adoptReason, { wrote, ...(migrated.length > 0 ? { migrated } : {}), detail: `the ownership receipt could not be written (${error?.message ?? error}); OFF will leave these rows alone` })
    }
    return done('adopt', 'adopted', adoptReason, { wrote, ...(migrated.length > 0 ? { migrated } : {}) })
  })
}

/**
 * One line per outcome, terminal-bundle style.
 * @param {{action: string, status: string, reason?: string, detail?: string, wrote?: string[]}} result
 * @returns {string}
 */
export function globalPtcReport(result) {
  if (!result || typeof result !== 'object') return 'global PTC SDK adoption returned nothing'
  if (typeof result.detail === 'string' && result.detail !== '') return `global PTC SDK: ${result.status} — ${result.detail}`
  if (typeof result.reason === 'string' && result.reason !== '') return `global PTC SDK: ${result.reason}`
  return `global PTC SDK: ${result.status}`
}
