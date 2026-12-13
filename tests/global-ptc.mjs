/**
 * dsh-gitbash-shell — global PTC SDK row switch.
 *
 * Covers the plan matrix (pure) and the patch writer against a real `yaml`
 * document module: comment/!!js survival, atomic write, verify-by-reread,
 * idempotency, and the ownership receipt (review P0) that keeps OFF from
 * deleting rows the user hand-wrote before ever toggling the switch.
 *
 * Without a resolvable `yaml` the plan matrix still runs and the writer part
 * reports SKIP-YAML (same posture as the other host-dependent tests).
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  EXECUTOR_NATIVE_ROW,
  EXECUTOR_PTC_ROW,
  LEGACY_EXECUTOR_NATIVE_ROW,
  LEGACY_EXECUTOR_PTC_ROW,
  adoptGlobalPtcPatch,
  currentGlobalPtcRows,
  globalPtcReport,
  planGlobalPtcAdopt,
} from '../src/global-ptc.js'
import {
  OWNERSHIP_FILENAME,
  emptyReceipt,
  globalPtcOwnership,
  rowFingerprint,
  validateReceipt,
  yamlRowFingerprint,
} from '../src/global-ptc-ownership.js'

/** Resolve a real eemeli `yaml` from the machine (host install preferred). */
async function realYaml() {
  const candidates = []
  try { candidates.push(createRequire(import.meta.url).resolve('yaml')) } catch { /* not linked here */ }
  if (process.env.DSH_PREVIEW_HOST_DIR) {
    candidates.unshift(createRequire(pathToFileURL(join(process.env.DSH_PREVIEW_HOST_DIR, 'package.json'))).resolve('yaml'))
  }
  for (const candidate of candidates) {
    try { return await import(pathToFileURL(candidate).href) } catch { /* next */ }
  }
  return undefined
}

const OUR = {
  native: { disabled: true },
  ptc: { disabled: false },
}

/** The reviewer's P0 reproducer: a user hand-wrote the same rows. */
const USER_HANDWRITTEN = `- id: tool-executor-native
  disabled: true
- id: tool-executor-ptc
  disabled: false
- id: preset-minimal
  name: '@deepseek-ai/dsh-agent-preset'
  config:
    plugins:
      - id: persona
        name: '@deepseek-ai/dsh-persona'
        config:
          complete: false
`

test('plan: the switch being off writes nothing', () => {
  const plan = planGlobalPtcAdopt({ enabled: false, rows: {} })
  assert.equal(plan.action, 'skip-disabled')
})

test('plan: a fresh patch adopts both executor rows', () => {
  const plan = planGlobalPtcAdopt({ enabled: true, rows: {} })
  assert.equal(plan.action, 'adopt')
  assert.equal(plan.writeNative, true)
  assert.equal(plan.writePtc, true)
})

test('plan: our exact shape is unchanged', () => {
  const plan = planGlobalPtcAdopt({ enabled: true, rows: OUR })
  assert.equal(plan.action, 'unchanged')
})

test('plan: an explicit native row stands down', () => {
  const plan = planGlobalPtcAdopt({ enabled: true, rows: { ...OUR, native: { disabled: false } } })
  assert.equal(plan.action, 'kept-user-choice')
  assert.match(plan.reason, /native root executor/)
})

test('plan: an explicitly disabled ptc row stands down', () => {
  const plan = planGlobalPtcAdopt({ enabled: true, rows: { ...OUR, ptc: { disabled: true } } })
  assert.equal(plan.action, 'kept-user-choice')
  assert.match(plan.reason, /disables the PTC root executor/)
})

test('plan: a non-literal row is never replaced by a literal', () => {
  for (const rows of [{ ...OUR, native: { opaque: true } }, { ...OUR, ptc: { opaque: true } }]) {
    const plan = planGlobalPtcAdopt({ enabled: true, rows })
    assert.equal(plan.action, 'kept-user-choice')
    assert.match(plan.reason, /non-literal/)
  }
})

test('plan: a partial patch writes only the missing row', () => {
  const plan = planGlobalPtcAdopt({ enabled: true, rows: { native: { disabled: true } } })
  assert.equal(plan.action, 'adopt')
  assert.equal(plan.writeNative, false)
  assert.equal(plan.writePtc, true)
})

test('report: detail wins over reason', () => {
  assert.match(globalPtcReport({ status: 'write-failed', detail: 'boom', reason: 'because' }), /boom/)
  assert.match(globalPtcReport({ status: 'skip-disabled', reason: 'off' }), /off/)
})

// ── receipt ──────────────────────────────────────────────────────────────

test('fingerprint: key order does not matter, content does', () => {
  assert.equal(rowFingerprint({ a: 1, b: { c: 2, d: 3 } }), rowFingerprint({ b: { d: 3, c: 2 }, a: 1 }))
  assert.notEqual(rowFingerprint({ a: 1 }), rowFingerprint({ a: 2 }))
  assert.notEqual(rowFingerprint({ a: 1 }), rowFingerprint({ a: 1, extra: true }))
})

test('receipt: an empty receipt owns nothing', () => {
  assert.deepEqual(emptyReceipt(), { version: 1, rows: {} })
})

test('receipt: malformed receipts are refused, never guessed', () => {
  assert.throws(() => validateReceipt({ version: 2, rows: {} }), /refusing to guess/)
  assert.throws(() => validateReceipt({ version: 1, rows: { 'tool-executor-native': 'nope' } }), /malformed fingerprint/)
  assert.throws(() => validateReceipt({ version: 1, rows: { 'some-other-row': 'a'.repeat(64) } }), /unexpected owned row/)
})

// ── writer ──────────────────────────────────────────────────────────────

async function withPatch(t, initial) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-global-ptc-'))
  const file = join(dir, 'cordis.patch.yml')
  writeFileSync(file, initial)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const yamlModule = await realYaml()
  if (!yamlModule) return { skip: true }
  const io = {
    readFile: async (target) => readFileSync(target, 'utf8'),
    writeFileAtomic: async (target, data) => writeFileSync(target, data),
    yaml: async () => yamlModule,
  }
  return {
    io,
    dir,
    file,
    yamlModule,
    read: () => readFileSync(file, 'utf8'),
    receipt: () => {
      try { return JSON.parse(readFileSync(join(dir, OWNERSHIP_FILENAME), 'utf8')) } catch { return undefined }
    },
  }
}

test('writer: adopts onto a patch and records ownership', async (t) => {
  const h = await withPatch(t, '# my patch\n[]\n')
  if (h.skip) return t.skip('no yaml module available')
  const result = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  assert.equal(result.status, 'adopted')
  const text = h.read()
  assert.ok(text.includes(EXECUTOR_NATIVE_ROW), 'the current native-registry row is written')
  assert.ok(text.includes(EXECUTOR_PTC_ROW), 'the current ptc-registry row is written')
  const receipt = h.receipt()
  assert.deepEqual(Object.keys(receipt.rows).sort(), [EXECUTOR_NATIVE_ROW, EXECUTOR_PTC_ROW].sort())
})

test('writer: executor hosts adopt, reapply and lift only the active pair alongside user registry rows', async (t) => {
  const before = '- id: tool-registry-native\n  disabled: false # user registry choice\n'
  const h = await withPatch(t, before)
  if (h.skip) return t.skip('no yaml module available')
  const input = { patchPath: h.file, enabled: true, legacyExecutor: true }
  const result = await adoptGlobalPtcPatch(h.io, input)
  assert.equal(result.status, 'adopted')
  assert.deepEqual(result.wrote, ['tool-executor-native', 'tool-executor-ptc'])
  assert.equal(result.migrated, undefined)
  const text = h.read()
  const rows = currentGlobalPtcRows(h.yamlModule.parseDocument(text))
  assert.deepEqual(rows.legacy, OUR)
  assert.deepEqual(rows.current, { native: { disabled: false } })
  assert.deepEqual(Object.keys(h.receipt().rows), result.wrote)
  assert.equal((await adoptGlobalPtcPatch(h.io, input)).status, 'unchanged')
  assert.equal(h.read(), text)
  const lifted = await adoptGlobalPtcPatch(h.io, { ...input, enabled: false, lift: true })
  assert.equal(lifted.status, 'lifted')
  assert.equal(h.read(), before)
  assert.deepEqual(h.receipt().rows, {})
})

test('writer: executor hosts verify their own ids and roll back when only registry rows land', async (t) => {
  const before = '- id: keep-me\n'
  const h = await withPatch(t, before)
  if (h.skip) return t.skip('no yaml module available')
  const io = {
    ...h.io,
    writeFileAtomic: (file, data) => h.io.writeFileAtomic(file, data.replaceAll('tool-executor-', 'tool-registry-')),
  }
  const result = await adoptGlobalPtcPatch(io, { patchPath: h.file, enabled: true, legacyExecutor: true })
  assert.equal(result.status, 'write-failed')
  assert.match(result.detail, /tool-executor-native/)
  assert.equal(h.read(), before)
  assert.equal(h.receipt(), undefined)
})

test('writer: a second run is idempotent', async (t) => {
  const h = await withPatch(t, '[]\n')
  if (h.skip) return t.skip('no yaml module available')
  await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  const first = h.read()
  const again = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  assert.equal(again.status, 'unchanged')
  assert.equal(h.read(), first)
})

test('writer: a broken YAML document is refused', async (t) => {
  const h = await withPatch(t, '- id: [unclosed\n')
  if (h.skip) return t.skip('no yaml module available')
  const result = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  assert.ok(['skip-parse', 'skip-shape'].includes(result.status), result.status)
})

test('writer: lift removes only rows this switch wrote', async (t) => {
  const h = await withPatch(t, '- id: keep-me\n  disabled: true\n')
  if (h.skip) return t.skip('no yaml module available')
  await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  assert.ok(h.read().includes(EXECUTOR_NATIVE_ROW))
  const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(lifted.status, 'lifted')
  const text = h.read()
  assert.ok(!text.includes(EXECUTOR_NATIVE_ROW))
  assert.ok(!text.includes(EXECUTOR_PTC_ROW))
  assert.match(text, /keep-me/)
})

test('writer: P0 — OFF never deletes a user-handwritten same-value row', async (t) => {
  const h = await withPatch(t, USER_HANDWRITTEN)
  if (h.skip) return t.skip('no yaml module available')
  const before = h.read()
  const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(lifted.status, 'unchanged', 'a patch this switch never wrote has nothing to lift')
  assert.equal(h.read(), before, 'the user file must be byte-identical')
})

test('writer: OFF lifts an untouched row even when its sibling was edited', async (t) => {
  const h = await withPatch(t, '[]\n')
  if (h.skip) return t.skip('no yaml module available')
  await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  // The user then flips the native row back on (a different value).
  const edited = h.read().replace(`- id: ${EXECUTOR_NATIVE_ROW}\n  disabled: true`, `- id: ${EXECUTOR_NATIVE_ROW}\n  disabled: false`)
  writeFileSync(h.file, edited)
  const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(lifted.status, 'lifted-partial')
  assert.deepEqual(lifted.kept, [EXECUTOR_NATIVE_ROW])
  const text = h.read()
  assert.match(text, new RegExp(`${EXECUTOR_NATIVE_ROW}\\n  disabled: false`))
  assert.doesNotMatch(text, new RegExp(`- id: ${EXECUTOR_PTC_ROW}`))
  assert.ok(h.receipt().rows[EXECUTOR_NATIVE_ROW])
  assert.equal(h.receipt().rows[EXECUTOR_PTC_ROW], undefined)
})

test('writer: a comment added after adopt keeps the row and its comment', async (t) => {
  // The ptc row is user-owned; only native is adopted (and receipted) here.
  const h = await withPatch(t, `- id: ${EXECUTOR_PTC_ROW}\n  disabled: false\n`)
  if (h.skip) return t.skip('no yaml module available')
  await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  const edited = h.read().replace(
    `- id: ${EXECUTOR_NATIVE_ROW}\n  disabled: true`,
    `- id: ${EXECUTOR_NATIVE_ROW}\n  disabled: true # keep this note`,
  )
  writeFileSync(h.file, edited)
  const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(lifted.status, 'kept-user-choice')
  const text = h.read()
  assert.match(text, /# keep this note/)
  assert.match(text, new RegExp(`- id: ${EXECUTOR_NATIVE_ROW}`))
  assert.match(text, new RegExp(`- id: ${EXECUTOR_PTC_ROW}`))
})

for (const [id, legacyExecutor, value] of [
  [EXECUTOR_NATIVE_ROW, false, true],
  [EXECUTOR_PTC_ROW, false, false],
  [LEGACY_EXECUTOR_NATIVE_ROW, true, true],
  [LEGACY_EXECUTOR_PTC_ROW, true, false],
]) {
  test(`writer: a comment-only edit on ${id} never breaks the root executor`, async (t) => {
    const h = await withPatch(t, '[]\n')
    if (h.skip) return t.skip('no yaml module available')
    await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true, legacyExecutor })
    const receipt = h.receipt()
    const edited = h.read().replace(`- id: ${id}\n  disabled: ${value}`, `- id: ${id}\n  disabled: ${value} # user note`)
    writeFileSync(h.file, edited)
    const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true, legacyExecutor })
    assert.equal(lifted.status, 'kept-user-choice')
    assert.match(lifted.reason, /zero or two root executors/)
    assert.equal(h.read(), edited, 'neither executor row is removed when the final composition is unsafe')
    assert.match(h.read(), /# user note/)
    assert.deepEqual(h.receipt(), receipt)
  })
}

test('writer: an unowned disabled native row blocks lifting our ptc row', async (t) => {
  const h = await withPatch(t, `- id: ${EXECUTOR_NATIVE_ROW}\n  disabled: true\n`)
  if (h.skip) return t.skip('no yaml module available')
  await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  const before = h.read()
  const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(lifted.status, 'kept-user-choice')
  assert.equal(h.read(), before, 'lifting ptc would leave no root executor')
  assert.ok(h.receipt().rows[EXECUTOR_PTC_ROW])
  assert.equal(h.receipt().rows[EXECUTOR_NATIVE_ROW], undefined)
})

for (const missingId of [EXECUTOR_NATIVE_ROW, EXECUTOR_PTC_ROW]) {
  test(`writer: OFF lifts the remaining row when ${missingId} is already missing`, async (t) => {
    const h = await withPatch(t, '[]\n')
    if (h.skip) return t.skip('no yaml module available')
    await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
    const value = missingId === EXECUTOR_NATIVE_ROW ? 'true' : 'false'
    const edited = h.read().replace(`- id: ${missingId}\n  disabled: ${value}\n`, '')
    writeFileSync(h.file, edited)
    const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
    assert.equal(lifted.status, 'lifted')
    assert.ok(!h.read().includes(EXECUTOR_NATIVE_ROW))
    assert.ok(!h.read().includes(EXECUTOR_PTC_ROW))
    assert.deepEqual(h.receipt().rows, {}, 'missing and lifted rows both leave the receipt')
  })
}

/** A v0.56.0 profile: legacy rows plus the receipt that owned them. */
function withLegacyOwned(h) {
  const patch = `- id: ${LEGACY_EXECUTOR_NATIVE_ROW}\n  disabled: true\n- id: ${LEGACY_EXECUTOR_PTC_ROW}\n  disabled: false\n- id: keep-me\n`
  writeFileSync(h.file, patch)
  const document = h.yamlModule.parseDocument(patch)
  const items = document.contents.items
  writeFileSync(join(h.dir, OWNERSHIP_FILENAME), JSON.stringify({ version: 1, rows: {
    [LEGACY_EXECUTOR_NATIVE_ROW]: yamlRowFingerprint(items[0]),
    [LEGACY_EXECUTOR_PTC_ROW]: yamlRowFingerprint(items[1]),
  } }))
}

test('writer: a disabled adopt call never migrates existing executor overrides', async (t) => {
  const h = await withPatch(t, '[]\n')
  if (h.skip) return t.skip('no yaml module available')
  withLegacyOwned(h)
  const before = h.read()
  const receipt = h.receipt()
  const result = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false })
  assert.equal(result.status, 'skip-disabled')
  assert.equal(h.read(), before)
  assert.deepEqual(h.receipt(), receipt)
})

test('writer: an explicit executor condition blocks adoption on both hosts', async (t) => {
  const before = '- id: tool-executor-native\n  disabled: !!js "ctx.custom"\n'
  const h = await withPatch(t, before)
  if (h.skip) return t.skip('no yaml module available')
  for (const legacyExecutor of [true, false]) {
    const result = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true, legacyExecutor })
    assert.equal(result.status, 'kept-user-choice')
    assert.equal(h.read(), before)
    assert.equal(h.receipt(), undefined)
  }
})

test('writer: registry hosts add their own overrides without claiming or migrating handwritten executor rows', async (t) => {
  const h = await withPatch(t, USER_HANDWRITTEN)
  if (h.skip) return t.skip('no yaml module available')
  const input = { patchPath: h.file, enabled: true }
  assert.equal((await adoptGlobalPtcPatch(h.io, { ...input, legacyExecutor: true })).status, 'unchanged')
  assert.equal(h.receipt(), undefined)
  const result = await adoptGlobalPtcPatch(h.io, input)
  assert.equal(result.status, 'adopted')
  assert.equal(result.migrated, undefined)
  assert.doesNotMatch(result.reason, /migrat/)
  assert.deepEqual(Object.keys(h.receipt().rows), [EXECUTOR_NATIVE_ROW, EXECUTOR_PTC_ROW])
  assert.equal((await adoptGlobalPtcPatch(h.io, input)).status, 'unchanged')
  await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(h.read(), USER_HANDWRITTEN)
})

test('writer: executor hosts recover from a registry-only patch and leave migration to the next registry boot', async (t) => {
  const h = await withPatch(t, '[]\n')
  if (h.skip) return t.skip('no yaml module available')
  const input = { patchPath: h.file, enabled: true }
  // An earlier plugin wrote registry rows even on an executor host.
  await adoptGlobalPtcPatch(h.io, input)
  const original = h.receipt()
  const recovered = await adoptGlobalPtcPatch(h.io, { ...input, legacyExecutor: true })
  assert.deepEqual(recovered.wrote, [LEGACY_EXECUTOR_NATIVE_ROW, LEGACY_EXECUTOR_PTC_ROW])
  assert.equal(recovered.migrated, undefined)
  const rows = currentGlobalPtcRows(h.yamlModule.parseDocument(h.read()))
  assert.deepEqual(rows.legacy, OUR)
  assert.deepEqual(rows.current, OUR)
  const upgrade = await adoptGlobalPtcPatch(h.io, input)
  assert.deepEqual(upgrade.wrote, [])
  assert.deepEqual(upgrade.migrated.sort(), recovered.wrote)
  assert.doesNotMatch(h.read(), /tool-executor-/)
  assert.deepEqual(h.receipt(), original)
})

test('writer: an upgrade keeps user edits and claims only the missing registry row', async (t) => {
  const h = await withPatch(t, '[]\n')
  if (h.skip) return t.skip('no yaml module available')
  withLegacyOwned(h)
  const edited = h.read().replace('disabled: true', 'disabled: true # keep me')
  writeFileSync(h.file, edited + '- id: tool-registry-ptc\n  disabled: false # custom PTC\n')
  const input = { patchPath: h.file, enabled: true, legacyExecutor: false }
  const result = await adoptGlobalPtcPatch(h.io, input)
  assert.deepEqual(result.migrated, [LEGACY_EXECUTOR_PTC_ROW])
  assert.deepEqual(result.wrote, [EXECUTOR_NATIVE_ROW])
  assert.deepEqual(Object.keys(h.receipt().rows), [LEGACY_EXECUTOR_NATIVE_ROW, EXECUTOR_NATIVE_ROW])
  assert.match(h.read(), /tool-executor-native\n  disabled: true # keep me/)
  assert.match(h.read(), /tool-registry-ptc\n  disabled: false # custom PTC/)
  assert.equal((await adoptGlobalPtcPatch(h.io, input)).status, 'unchanged')
})

test('writer: ON migrates owned pre-alpha.3 rows to tool-registry rows', async (t) => {
  const h = await withPatch(t, '[]\n')
  if (h.skip) return t.skip('no yaml module available')
  withLegacyOwned(h)
  const result = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  assert.equal(result.status, 'adopted')
  assert.deepEqual(result.migrated.sort(), [LEGACY_EXECUTOR_NATIVE_ROW, LEGACY_EXECUTOR_PTC_ROW].sort())
  const text = h.read()
  assert.ok(!text.includes(LEGACY_EXECUTOR_NATIVE_ROW), 'the dead native row is migrated away')
  assert.ok(!text.includes(LEGACY_EXECUTOR_PTC_ROW), 'the dead ptc row is migrated away')
  assert.match(text, new RegExp(`- id: ${EXECUTOR_NATIVE_ROW}\\n  disabled: true`))
  assert.match(text, new RegExp(`- id: ${EXECUTOR_PTC_ROW}\\n  disabled: false`))
  assert.match(text, /keep-me/)
  assert.deepEqual(Object.keys(h.receipt().rows).sort(), [EXECUTOR_NATIVE_ROW, EXECUTOR_PTC_ROW].sort())
})

test('writer: OFF lifts a v0.56.0 receipt even after the rows stopped existing', async (t) => {
  const h = await withPatch(t, '[]\n')
  if (h.skip) return t.skip('no yaml module available')
  withLegacyOwned(h)
  const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(lifted.status, 'lifted', 'dead owned rows are pure cleanup, so the composition cannot block them')
  const text = h.read()
  assert.ok(!text.includes(LEGACY_EXECUTOR_NATIVE_ROW))
  assert.ok(!text.includes(LEGACY_EXECUTOR_PTC_ROW))
  assert.match(text, /keep-me/)
  assert.deepEqual(h.receipt().rows, {})
})

test('writer: lift on a patch without our rows changes nothing', async (t) => {
  const h = await withPatch(t, '- id: untouched\n')
  if (h.skip) return t.skip('no yaml module available')
  const before = h.read()
  const lifted = await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(lifted.status, 'unchanged')
  assert.equal(h.read(), before)
})

test('writer: adopt then lift round-trips to the original bytes', async (t) => {
  const h = await withPatch(t, '- id: keep-me\n  disabled: true\n')
  if (h.skip) return t.skip('no yaml module available')
  const before = h.read()
  await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: true })
  await adoptGlobalPtcPatch(h.io, { patchPath: h.file, enabled: false, lift: true })
  assert.equal(h.read(), before)
  assert.deepEqual(h.receipt().rows, {})
})

test('ownership: a receipt store reads back what it wrote', async (t) => {
  const h = await withPatch(t, '[]\n')
  if (h.skip) return t.skip('no yaml module available')
  const store = globalPtcOwnership(h.io, h.file)
  assert.deepEqual(await store.read(), { version: 1, rows: {} })
  await store.write({ version: 1, rows: { [EXECUTOR_NATIVE_ROW]: 'a'.repeat(64) } })
  assert.deepEqual((await store.read()).rows, { [EXECUTOR_NATIVE_ROW]: 'a'.repeat(64) })
})

test('wiring: disable/uninstall awaits adoption and lifts under the same lock', () => {
  const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.match(source, /ptcPatchCtx\.effect\(\(\) => async \(\) => \{/)
  assert.match(source, /await pending/)
  assert.match(source, /const result = await write\(true\)/)
  assert.match(source, /disable\/uninstall: \$\{globalPtcReport\(result\)\}/)
  assert.match(source, /atomic\.withFileLock\(join\(dirname\(patchPath\), 'package\.json'\), update\)/)
})

test('settings: 21 real locale entries, the minimal limitation, and the OFF hint are present', () => {
  const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  const labels = [...source.matchAll(/^\t{3}"gptc\.label": "([^"]+)"/gm)].map((match) => match[1])
  const hints = [...source.matchAll(/^\t{3}"gptc\.hint": "([^"]+)"/gm)].map((match) => match[1])
  const manualHints = [...source.matchAll(/^\t{3}"gptc\.manualHint": "([^"]+)"/gm)].map((match) => match[1])
  assert.equal(labels.length, 21)
  assert.equal(hints.length, 21)
  assert.equal(manualHints.length, 21)
  // zh-HK / zh-MO / zh-TW intentionally share Traditional Chinese; every
  // other locale has its own text (no 18 copies of the English fallback).
  assert.equal(new Set(labels).size, 19)
  assert.equal(new Set(hints).size, 19)
  assert.equal(new Set(manualHints).size, 19)
  for (const hint of hints) assert.ok(hint.includes('preset-minimal'), 'every hint names the unsupported preset')
  for (const hint of manualHints) assert.ok(hint.includes('kept-user-choice'), 'every OFF hint names the preserved-row outcome')
  assert.match(source, /writeField\("globalPtcSdk", true\)/)
  assert.match(source, /t\("gptc\.hint"\)/)
  assert.ok(source.includes('!gptcOn ? E("p", { className: "gb-hint" }, t("gptc.manualHint")) : null,'), 'the OFF hint renders only when the switch is off')
})

test('docs: minimal, disposal limits, and the CLI-uninstall blind spot are explicit', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  const english = readFileSync(new URL('../README_EN.md', import.meta.url), 'utf8')
  const agents = readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8')
  assert.match(readme, /不覆盖 `preset-minimal`/)
  assert.match(english, /`preset-minimal` is not covered/)
  assert.match(agents, /绝不复述 `preset-minimal`/)
  assert.match(readme, /lifted-partial/)
  assert.match(agents, /comment\/commentBefore/)
  assert.match(readme, /卸载前先关开关/)
  assert.match(english, /Turn the switch off before uninstalling/)
  assert.match(agents, /CLI 停服卸载是 dispose 的盲区/)
})
