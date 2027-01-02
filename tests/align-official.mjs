/**
 * dsh-gitbash-shell — official-preset alignment evidence.
 *
 * Compares src/compositions.js against the official preset texts shipped by a
 * supported host (dsh >=0.4.0-rc.2): row id sequence, depth, name, group flags
 * and disabled semantics. Not part of npm test (needs an installed host).
 *
 *   DSH_PRESET_DIR=/path/to/node_modules/@deepseek-ai/dsh-web-app/presets node tests/align-official.mjs
 *   node tests/align-official.mjs /path/to/deepseek-harness
 *
 * Two supported layouts exist, distinguished by row identity:
 *   dsh-v0.4.1-alpha.1 (also covers 0.4.1-alpha.2): tool-cua row present,
 *     ptc carries tool-cordis, no cordis preset.
 *   dsh-v0.4.0-rc.2: progress-updates and root subagents, tool-document,
 *     cordis preset present, no tool-cua row.
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { minimalPluginsFor, pluginsFor } from '../src/compositions.js'

const GENERATIONS = {
  // 0.4.1-alpha.1 and 0.4.1-alpha.2 ship byte-identical preset files.
  'dsh-v0.4.1-alpha.1': {
    standard: 'f5e0924098716d3734353116584e615d0f2669012c90173c6b3edf025a19cc97',
    ptc: '948fa9f1932f348c6b640f8fdba4c2d6f2e10f30b042a405ebdbf6ff33906edf',
    minimal: '7479cef6c98f8fcdae9aec8ed21f93f07edcb1429de6df00a3f026ce98534734',
  },
  // 0.4.0-rc.2 preset files are byte-identical to 0.4.0-alpha.1 (and the
  // built-in cordis preset still exists on this floor).
  'dsh-v0.4.0-rc.2': {
    standard: '9319099c4137596bee93ce923f8b87ccb5144d99ebdd8c72748cd8b70c834358',
    cordis: 'd55232524b2c635732be53bae96ec1a7d5d8e63df6518e2324d35359ab4398e0',
    ptc: 'ad708c3b4e9734f90539e2b789838a3d2f049b3e079f89fab0341becde2f945a',
    minimal: 'fe16a3f788cda556b6c03029e4310a01e666ba749a26eca657911a1e3a71afc2',
  },
}

function generationOf(standardText) {
  const ids = rowsOf(standardText).map((row) => row.id)
  if (ids.includes('tool-cua')) return 'dsh-v0.4.1-alpha.1'
  if (ids.includes('progress-updates')) return 'dsh-v0.4.0-rc.2'
  throw new Error('unsupported host preset generation: expected dsh >=0.4.0-rc.2 (progress-updates row missing)')
}

/** Only minimal's persistent terminal differs from the official shell rows. */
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
  const source = readFileSync(new URL('../src/compositions.js', import.meta.url), 'utf8').replace(/^export /gm, '')
  const compose = new Function('process', source + '\nreturn pluginsFor')({ platform: platform === 'win32' ? 'win32' : 'linux' })
  const toolCua = generation === 'dsh-v0.4.1-alpha.1'
  return flatten(compose({
    kind,
    skillsDir: kind === 'cordis' || kind === 'standard' ? '<skillsDir>' : undefined,
    hostExtras: { timeContext: true, toolSchedule: true, pluginMarket: true, compaction: true, profileContext: true, office: true, progressUpdates: true, toolCua },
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

const harness = process.argv[2] ?? process.env.DSH_HARNESS_SRC
if (!process.env.DSH_PRESET_DIR && !harness) {
  console.error('pass a dsh checkout path or set DSH_PRESET_DIR to node_modules/@deepseek-ai/dsh-web-app/presets')
  process.exit(1)
}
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
