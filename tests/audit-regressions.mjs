import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, win32 } from 'node:path'
import { spawnSync } from 'node:child_process'
import { translateDispatch, programLanguageFor } from '../src/path-dialect.js'
import { adoptOpsBashRemoval, restoreOpsBash } from '../src/ops-adopt.js'
import { summarizeAgents } from '../src/diagnostics.js'
import { observeToolFace, inlineNeeds } from '../src/inline-tools.js'
import { programRoutingFor } from '../src/tool-routing.js'

const env = { tmpDir: 'C:/Temp', home: 'C:/Users/test', gitRoot: 'C:/Git' }
test('P2-01 explicit localTools exact and prefix translate only declared nested paths', () => {
  const args = Object.freeze({ path: '/d/docs', files: Object.freeze([Object.freeze({ path: '/d/docs/input.pdf', text: '/d/data' })]),
    operations: Object.freeze([Object.freeze({ path: '/d/a', to: '/d/b', content: '/d/body' })]), protect: Object.freeze(['/d/keep', 'relative']),
    pattern: '/c/search', code: 'return "/d/code"', route: '/d/route', other: Object.freeze({ path: '/d/data' }) })
  const exec = { name: 'team_export', arguments: args }
  for (const localTools of [['team_export'], ['team_*']]) {
    const result = translateDispatch(exec, { localTools }, env)
    assert.deepEqual(result, { ...args, path: 'D:/docs', files: [{ path: 'D:/docs/input.pdf', text: '/d/data' }],
      operations: [{ path: 'D:/a', to: 'D:/b', content: '/d/body' }], protect: ['D:/keep', 'relative'] })
    for (const value of [result.path, result.files[0].path, result.operations[0].path, result.operations[0].to, result.protect[0]]) {
      assert.equal(win32.parse(win32.resolve('C:/base', value)).root, 'D:\\')
    }
    for (const binding of [{ host: { id: 'host' } }, { environment: { id: 'guest' } }, { name: 'unknown' }]) {
      assert.equal(translateDispatch({ ...exec, ...binding }, { localTools }, env), args)
    }
  }
  assert.deepEqual(translateDispatch({ ...exec, name: 'grep' }, { localTools: ['*'] }, env), { ...args, path: 'D:/docs' })
  assert.equal(translateDispatch(exec, {}, env), args)
})

test('P2-02 diagnostics count mixed and third-party roots without inferring SDK or duplicate bash', () => {
  for (const legacy of [true, false]) for (const name of ['run_code', 'code_run']) {
    for (const extra of [[], ['structured_output'], ['bash'], ['win_bash'], ['fl_bash']]) {
      const rows = [name, ...extra].map(name => ({ name }))
      const tools = legacy ? { definitions: () => [] } : { getAll: () => rows }
      const agent = { ctx: { get: key => key === 'tools' ? tools : undefined }, session: { requestHeader: () => ({ tools: rows }) } }
      assert.equal(summarizeAgents(new Map([[agent, {}]])).ptc, 1, JSON.stringify(rows))
      let inspections = 0
      const face = observeToolFace({ get: () => ({ inspectCompositions() { inspections++; return [{ modules: [{ moduleName: '@deepseek-ai/dsh-tool-pwsh' }] }] } }) }, { getAll: () => rows }, agent)
      assert.equal(inspections, Number(!extra.some(value => value.endsWith('bash'))))
      assert.equal(inlineNeeds(face).needsBash, inspections === 1)
      if (name === 'code_run') {
        assert.equal(programRoutingFor(rows, { msys: true }, 'typescript'), '')
        const args = { code: 'const route="/c/orders"' }
        assert.equal(translateDispatch({ name, arguments: args }, { programPathMode: 'legacy', codePaths: true }, env, 'typescript'), args)
      }
    }
  }
  for (const [rows, count] of [[undefined, null], [[null], null], [[{ name: 'grep' }], 0]]) {
    const agent = { ctx: { get: () => ({ getAll: () => rows }) } }
    assert.equal(summarizeAgents(new Map([[agent, {}]])).ptc, count)
  }
})
test('audit: only confirmed TypeScript programs receive JS translation; Python and unknown preserve source', () => {
  const code = 'print("/c/test.txt")'
  for (const language of ['python', undefined, 'unknown']) {
    const args = { code }
    assert.equal(translateDispatch({ name: 'run_code', arguments: args }, { codePaths: true }, env, language), args)
  }
  const out = translateDispatch({ name: 'run_code', arguments: { code: 'return "/c/test.txt"' } }, { codePaths: true, programPathMode: 'legacy' }, env, 'typescript')
  assert.match(out.code, /^try\{const e=process.env/)
  assert.match(out.code, /C:\/test.txt/)
  const parent = { get: () => ({ language: 'typescript' }) }
  assert.equal(programLanguageFor(parent, { ctx: { get: () => ({ language: 'python' }) } }), 'python')
  assert.equal(programLanguageFor(parent, { ctx: { get: () => undefined } }), undefined)
  assert.equal(programLanguageFor(parent), 'typescript')
  assert.equal(programLanguageFor({ get() { throw Error('unavailable') } }), undefined)
})

test('alpha1: diagnostics counts only jobs visible to job_list', () => {
  const rows = [
    { id: 'attached-running', owner: 'alpha', status: 'running', attached: true },
    { id: 'attached-done', owner: 'alpha', status: 'completed', attached: true },
    { id: 'detached-running', owner: 'alpha', status: 'running', attached: false },
    { id: 'unowned-finished', status: 'completed' },
    { id: 'other-owner', owner: 'beta', status: 'running' },
  ]
  const jobs = { list: owner => rows.filter(row => row.owner === undefined || row.owner === owner) }
  const agent = { id: 'alpha', ctx: { get: key => key === 'jobs' ? jobs : undefined } }
  assert.deepEqual(summarizeAgents(new Map([[agent, {}]])).jobs, { running: 1, finished: 1 })
})

test('audit: ops ownership survives a separate process and never claims original false', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'gitbash-ops-receipt-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const documentPath = join(dir, 'cordis.patch.yml')
  const moduleUrl = new URL('../src/ops-adopt.js', import.meta.url).href
  const source = `import { adoptOpsBashRemoval } from ${JSON.stringify(moduleUrl)};
    const row={entry:{options:{id:'dsh-ops'}},inherited:{},override:{standard:{bash:false,keep:123},cordis:{bash:true}}};
    const editor={documentPath:${JSON.stringify(documentPath)},configuration:()=>[row],edit:async(e,fn)=>{row.override=fn(row.override,row.inherited)}};
    await adoptOpsBashRemoval(editor); console.log(JSON.stringify(row));`
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8', windowsHide: true })
  assert.equal(child.status, 0, child.stderr)
  const row = JSON.parse(child.stdout)
  const receipt = JSON.parse(readFileSync(join(dir, '.gitbash-ops-ownership.json'), 'utf8'))
  assert.equal(receipt.fields.standard, undefined)
  assert.deepEqual(receipt.fields.cordis, { hadOverride: true, value: true })
  const editor = { documentPath, configuration: () => [row], edit: async (_entry, fn) => { row.override = fn(row.override, row.inherited) } }
  assert.equal((await adoptOpsBashRemoval(editor)).status, 'present')
  assert.equal((await restoreOpsBash(editor)).status, 'restored')
  assert.deepEqual(row.override, { standard: { bash: false, keep: 123 }, cordis: { bash: true } })
  assert.deepEqual(JSON.parse(readFileSync(join(dir, '.gitbash-ops-ownership.json'), 'utf8')).fields, {})
})

test('audit: rejected adoption never owns a future user false; concurrent edits are preserved', async () => {
  for (const scenario of ['rejected', 'concurrent']) {
    const row = { entry: { options: { id: 'dsh-ops' } }, inherited: {}, override: {} }
    const editor = { configuration: () => [structuredClone(row)], async edit(_entry, change) {
      if (scenario === 'rejected') throw Error('fixed write failure')
      row.override.standard = { bash: false }
      row.override = change(row.override, row.inherited)
    } }
    assert.equal((await adoptOpsBashRemoval(editor)).status, 'write-failed')
    row.override.standard = { bash: false }
    editor.edit = async (_entry, change) => { row.override = change(row.override, row.inherited) }
    await restoreOpsBash(editor)
    assert.equal(row.override.standard.bash, false, scenario)
  }
})
