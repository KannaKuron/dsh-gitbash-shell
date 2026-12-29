/**
 * dsh-gitbash-shell — official-preset alignment evidence (AGENTS.md §9①).
 *
 * Compares the declarative composition data in src/compositions.js against the
 * preset texts the AUTHORITATIVE dsh checkout ships, row by row:
 * id sequence, nesting depth, `name`, group flags and `disabled` semantics.
 * It is deliberately NOT part of `npm test`: it needs a dsh source checkout,
 * which a user's machine does not have.
 *
 *   node tests/align-official.mjs [/path/to/deepseek-harness]
 *   DSH_HARNESS_SRC=/path/to/deepseek-harness node tests/align-official.mjs
 *
 * Three host generations are supported. The audit pins the declared minimum
 * 0.2.2-rc.1, a later 0.2.2-rc.5 release, 0.3.0-rc.2, 0.4.0-alpha.1 (whose pins also cover 0.4.0-alpha.2), and 0.4.1-alpha.1, then
 * picks the row dialect by host content:
 *
 *   dsh-v0.4.1-alpha.1: tool-cua in standard/ptc, tool-cordis in ptc too,
 *                    ptc plugin-market on profile context, no cordis preset.
 *   dsh-v0.4.0-alpha.1: progress-updates after persona, root-level subagent
 *                    tools without the retired workflow engine rows.
 *   dsh-v0.3.0-rc.1  (and 0.2.3-alpha.4): tool-registry-ptc, tool-document,
 *                    tool-cordis on standard, plugin-manager gated on profile
 *                    context everywhere.
 *   dsh-v0.2.2-rc.1: tool-executor-ptc without the later tool-office row.
 *   dsh-v0.2.2-rc.5: tool-executor-ptc, tool-office, no tool-cordis on
 *                    standard, PTC hard-disables plugin-manager.
 *
 * The rc.1 checkout is read from packages/bundle/web-app/presets/; an
 * installed CLI's preset directory can be passed directly with
 * DSH_PRESET_DIR=/…/node_modules/@deepseek-ai/dsh-web-app/presets. The pinned
 * PRESET_SHA256 map records the host revisions this plugin was verified
 * against. A mismatch is not automatically a bug — it means the host preset
 * text CHANGED and every variant must be re-diffed by hand before this file's
 * pins are updated (the drift this script exists to catch).
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { minimalPluginsFor, pluginsFor } from '../src/compositions.js'

/** Host preset texts this plugin is verified against, per generation.
 * rc.1 vs alpha.4 kept every row identical; only the preset `order` front
 * matter moved (chat takes order 2) and a chat.patch.yml was added, which is
 * why the standard pin carries over. Optional rows (time-context,
 * tool-schedule, plugin-market, compaction, office/document) are package-probed
 * at runtime, so oursOf passes the full-probe hostExtras set below. */
const GENERATIONS = {
  // 0.4.1 added tool-cua to standard/ptc, moved tool-cordis into ptc, gated
  // ptc's plugin-market on profileContext and removed cordis.patch.yml.
  'dsh-v0.4.1-alpha.1': {
    standard: 'f5e0924098716d3734353116584e615d0f2669012c90173c6b3edf025a19cc97',
    ptc: '948fa9f1932f348c6b640f8fdba4c2d6f2e10f30b042a405ebdbf6ff33906edf',
    minimal: '7479cef6c98f8fcdae9aec8ed21f93f07edcb1429de6df00a3f026ce98534734',
  },
  // 0.4.0-alpha.2 reuses these exact sha256 pins: all four official preset
  // texts in dsh-v0.4.0-alpha.2 are byte-identical to dsh-v0.4.0-alpha.1.
  'dsh-v0.4.0-alpha.1': {
    standard: '9319099c4137596bee93ce923f8b87ccb5144d99ebdd8c72748cd8b70c834358',
    cordis: 'd55232524b2c635732be53bae96ec1a7d5d8e63df6518e2324d35359ab4398e0',
    ptc: 'ad708c3b4e9734f90539e2b789838a3d2f049b3e079f89fab0341becde2f945a',
    minimal: 'fe16a3f788cda556b6c03029e4310a01e666ba749a26eca657911a1e3a71afc2',
  },
  'dsh-v0.2.2-rc.1': {
    standard: '3006cc3780cddaa7fb0089e5854e6bbef4409cf1d425930fd835226b95660afd',
    cordis: '0e8f611644b3c36249808c4d7eb7a40d78006d04da6b55eef1a42797a5a34355',
    ptc: 'ce02148b1fd575cc93071744180468cd305bdcd50dbfdd3b9b0605c5281d283d',
    minimal: 'a2a9ba1c9c392a45466708f18bc0aefbf300577f9b544dc06049f73a8a5b3267',
  },
  'dsh-v0.3.0-rc.1': {
    standard: 'c218f397bd59dc25064388c06e0940d21d6bf303bb8e2575c23eda283fbb6a2a',
    cordis: '43cdb2f654f0cc19da79da62cd3940215114b3ca298321ca6b1ec33aedccd3ca',
    ptc: '79beac32279a727eb87dff00d0711b0ab993bd2ce079a93c503144692b28f92a',
    minimal: 'fe16a3f788cda556b6c03029e4310a01e666ba749a26eca657911a1e3a71afc2',
  },
  'dsh-v0.2.2-rc.5': {
    standard: 'e40bb192ed3b835312c2acd2ccd64d3bc4b85f80a7bc95b132cb18fbee190b5d',
    cordis: '6be896c3d4885f395bf1856753f454cf725709ffdddcc57f1e6b8d8c07181f34',
    ptc: '838665e063dc8bcab4caf24e41ec848373c434df4262feb981306944e1cec7fd',
    minimal: 'a2a9ba1c9c392a45466708f18bc0aefbf300577f9b544dc06049f73a8a5b3267',
  },
}

/** Pick the host generation from the preset text itself (row identity, not a
 * version string — the same audit must work against a bare checkout and an
 * installed package tree). */
function generationOf(standardText) {
  const ids = rowsOf(standardText).map((row) => row.id)
  if (ids.includes('tool-cua')) return 'dsh-v0.4.1-alpha.1'
  if (ids.includes('progress-updates')) return 'dsh-v0.4.0-alpha.1'
  if (ids.includes('tool-office')) return 'dsh-v0.2.2-rc.5'
  if (ids.includes('tool-document')) return 'dsh-v0.3.0-rc.1'
  if (ids.includes('tool-skill')) return 'dsh-v0.2.2-rc.1'
  throw new Error('cannot tell this preset generation (no known tool-office, tool-document, or tool-skill row)')
}

/** Only minimal's persistent terminal differs from the official shell rows.
 * Full variants retain the official platform gates for inline patching. */
const GIT_BASH_ROWS = new Map([
  ['terminal-bash', false], ['persistent-bash', false],
  ['terminal-pwsh', true], ['persistent-pwsh', true],
])

const KINDS = {
  'standard-gitbash': 'standard',
  'code-gitbash': 'ptc',
  'cordis-gitbash': 'cordis',
  'minimal-gitbash': 'minimal',
}

/**
 * Extract the row sequence under `insert[0].config.plugins` of one preset
 * patch. Line scanning, not YAML parsing: the patch carries `!!js` scalars and
 * block strings no generic parser may round-trip.
 * @param {string} text - the patch file contents.
 * @returns {{depth:number,id:string,name:string,disabled:string|undefined,group:boolean}[]}
 */
export function rowsOf(text) {
  const lines = text.split('\n')
  const start = lines.findIndex((line) => /^\s*plugins:\s*$/.test(line))
  if (start < 0) throw new Error('this patch has no plugins: block')
  const baseIndent = lines[start].match(/^ */)[0].length
  const rows = []
  let current
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    const indent = line.match(/^ */)[0].length
    if (indent <= baseIndent) break
    const row = /^(\s*)- id:\s*(.+?)\s*$/.exec(line)
    if (row) {
      current = { depth: row[1].length, id: row[2], name: '', disabled: undefined, group: false }
      rows.push(current)
      continue
    }
    if (current === undefined) continue
    const prop = /^(\s*)(name|disabled|group):\s*(.*?)\s*$/.exec(line)
    if (prop === null || prop[1].length <= current.depth) continue
    if (prop[2] === 'name' && current.name === '') current.name = prop[3].replace(/^['"]|['"]$/g, '')
    else if (prop[2] === 'disabled' && current.disabled === undefined) current.disabled = prop[3]
    else if (prop[2] === 'group' && prop[3] === 'true') current.group = true
  }
  // Nesting depth is reported in levels below the first row (top-level rows);
  // the patch indents one level with four spaces.
  const top = rows.length > 0 ? rows[0].depth : 0
  return rows.map((row) => ({ ...row, depth: (row.depth - top) / 4 }))
}

/**
 * Normalize a `disabled` fact into this variant's own boolean. Official rows
 * use `!!js` platform expressions; our variants carry a concrete boolean.
 * @param {string|undefined} raw - the extracted official `disabled` text.
 * @param {'unix'|'win32'} platform - which branch to evaluate.
 * @returns {boolean|'profile-context'|undefined}
 */
function officialDisabled(raw, platform) {
  if (raw === undefined) return undefined
  if (raw === 'true') return true
  if (raw === 'false') return false
  const win = platform === 'win32'
  if (/^!!js process\.platform === 'win32'$/.test(raw)) return win
  if (/^!!js process\.platform !== 'win32'$/.test(raw)) return !win
  if (/profileContext/.test(raw)) return 'profile-context'
  throw new Error('unknown disabled expression: ' + raw)
}

/**
 * Flatten our declarative rows (groups carry their children in `config`).
 * @param {object[]} rows - pluginsFor()/minimalPluginsFor() output.
 * @param {number} depth - nesting depth of this level.
 * @returns {{depth:number,id:string,name:string,disabled:boolean|undefined,group:boolean}[]}
 */
export function flatten(rows, depth = 0) {
  const out = []
  for (const row of rows) {
    out.push({
      depth,
      id: row.id,
      name: row.name,
      disabled: row.disabled === true,
      group: row.group === true,
    })
    if (Array.isArray(row.config)) out.push(...flatten(row.config, depth + 1))
  }
  return out
}

/** Our rows for one variant id, with the Git Bash delta applied.
 * The optional-row probe is ON and mirrors the generation under audit: the full
 * probe set including time-context, tool-schedule, plugin-market, compaction
 * and the generation's own office tool / PTC registry row. */
function oursOf(variant, platform, generation) {
  const kind = KINDS[variant]
  if (kind === 'minimal') return flatten(minimalPluginsFor({ hostExtras: { compaction: true } }))
  // Force the win32/unix platform branch independently of the machine running
  // this audit. This pure composition module has no imports or runtime effects.
  const source = readFileSync(new URL('../src/compositions.js', import.meta.url), 'utf8').replace(/^export /gm, '')
  const compose = new Function('process', source + '\nreturn pluginsFor')({ platform: platform === 'win32' ? 'win32' : 'linux' })
  const dialect = generation === 'dsh-v0.4.1-alpha.1'
    ? { office: true, toolRegistryPtc: true, progressUpdates: true, workflow: false, toolCua: true }
    : generation === 'dsh-v0.4.0-alpha.1'
      ? { office: true, toolRegistryPtc: true, progressUpdates: true, workflow: false }
      : generation === 'dsh-v0.2.2-rc.1'
      ? { toolExecutorPtc: true }
      : generation === 'dsh-v0.2.2-rc.5'
        ? { toolOffice: true, toolExecutorPtc: true }
        : { office: true, toolRegistryPtc: true }
  return flatten(compose({
    kind,
    skillsDir: kind === 'cordis' || kind === 'standard' ? '<skillsDir>' : undefined,
    hostExtras: { timeContext: true, toolSchedule: true, pluginMarket: true, compaction: true, profileContext: true, ...dialect },
  }))
}

const reported = []

/** Compare one variant; pushes human-readable failure lines. */
function compareVariant(variant, officialRows, platform, generation) {
  const ours = oursOf(variant, platform, generation)
  const label = variant + ' [official ' + platform + ' branch]'
  if (officialRows.length !== ours.length) {
    reported.push(`${label}: row count ${ours.length} != official ${officialRows.length}`)
    reported.push('  ours:     ' + ours.map((row) => row.id).join(' '))
    reported.push('  official: ' + officialRows.map((row) => row.id).join(' '))
    return
  }
  for (let index = 0; index < ours.length; index += 1) {
    const mine = ours[index]
    const theirs = officialRows[index]
    const where = `${label} #${index}`
    if (mine.id !== theirs.id) reported.push(`${where}: id ${mine.id} != ${theirs.id}`)
    if (mine.depth !== theirs.depth) reported.push(`${where} (${mine.id}): depth ${mine.depth} != ${theirs.depth}`)
    if (mine.group !== theirs.group) reported.push(`${where} (${mine.id}): group ${mine.group} != ${theirs.group}`)
    if (mine.name !== theirs.name) reported.push(`${where} (${mine.id}): name ${mine.name} != ${theirs.name}`)
    const disabled = officialDisabled(theirs.disabled, platform)
    if (disabled === 'profile-context') {
      // Official cordis keeps the plugin-manager tool live wherever a profile
      // context exists (every web deployment); our variant has no expression
      // language, so "enabled" is the faithful mirror.
      if (mine.disabled) reported.push(`${where} (${mine.id}): official is profile-context-gated, ours is disabled`)
      continue
    }
    if (platform === 'win32' && GIT_BASH_ROWS.has(mine.id)) {
      // Exact, row-local exceptions only: full variants receive their private
      // bash at agent creation; minimal owns a separate persistent terminal.
      const expected = GIT_BASH_ROWS.get(mine.id)
      if (mine.disabled !== expected) reported.push(`${where} (${mine.id}): Git Bash delta lost (disabled ${mine.disabled})`)
      continue
    }
    if (mine.disabled !== (disabled === true)) {
      reported.push(`${where} (${mine.id}): disabled ${mine.disabled} != official ${String(disabled)}`)
    }
  }
}

const harness = process.argv[2] ?? process.env.DSH_HARNESS_SRC ?? '/Users/kanna/project/deepseek-harness'
const dir = process.env.DSH_PRESET_DIR ?? join(harness, 'packages/bundle/web-app/presets')
let failed = false

let standardText
try {
  standardText = readFileSync(join(dir, 'standard.patch.yml'), 'utf8')
} catch (error) {
  console.error(`cannot read ${join(dir, 'standard.patch.yml')} (${error.message}); pass a dsh checkout or set DSH_PRESET_DIR to an installed dsh-web-app/presets directory`)
  process.exit(1)
}
const generation = generationOf(standardText)
const pinnedSet = GENERATIONS[generation]
console.log(`host generation: ${generation} (${dir})`)

for (const [name, pinned] of Object.entries(pinnedSet)) {
  let text
  try {
    text = readFileSync(join(dir, `${name}.patch.yml`), 'utf8')
  } catch (error) {
    console.error(`SKIP ${name}: cannot read ${join(dir, `${name}.patch.yml`)} (${error.message})`)
    failed = true
    continue
  }
  const digest = createHash('sha256').update(text).digest('hex')
  const pinMatches = digest.startsWith(pinned)
  console.log(`${pinMatches ? 'OK  ' : 'DRIFT'} ${name}.patch.yml sha256=${digest.slice(0, 16)} pinned=${pinned}`)
  if (!pinMatches) {
    console.error(`  the official preset text CHANGED since ${generation}: re-diff every variant by hand, then update GENERATIONS`)
    failed = true
  }
  const rows = rowsOf(text)
  for (const variant of Object.keys(KINDS)) {
    if (variant === 'minimal-gitbash' && name !== 'minimal') continue
    if (variant !== 'minimal-gitbash' && KINDS[variant] !== name) continue
    compareVariant(variant, rows, 'unix', generation)
    compareVariant(variant, rows, 'win32', generation)
  }
  console.log(`  ${rows.length} official rows`)
}

if (reported.length > 0) {
  console.error('\nalignment failures:')
  for (const line of reported) console.error('  ' + line)
  failed = true
} else {
  console.log('\nalignment OK: all mirrored variants follow the official row sequence')
}
process.exit(failed ? 1 : 0)
