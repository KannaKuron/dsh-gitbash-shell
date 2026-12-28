import test from 'node:test'
import assert from 'node:assert/strict'
import { lstatSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { scanCommands } from '../src/toolchain.js'
import { defaultRunnerIo, probeToolchain, resolveWingetExecutable, runToolJob } from '../src/tool-runner.js'
import { Context, Service } from '@deepseek-ai/cordis'
import { createBashToolModule } from '../src/bash-tool.js'

const latch = () => {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

for (const gapBefore of [true, false]) test(`R04: Bash promotion also preserves source gap=${gapBefore} independently of lossy`, async t => {
  const root = new Context(), definitions = new Map(), cleanups = [], started = latch()
  let finish, hooks, reads = 0
  class Tools extends Service {
    constructor(ctx) { super(ctx, 'tools') }
    register(definition) { return this.ctx.effect(() => { definitions.set(definition.name, definition); return () => definitions.delete(definition.name) }) }
  }
  const proc = { status: 'running', exitCode: null, signal: null,
    done: new Promise(resolve => { finish = () => { proc.status = 'completed'; proc.exitCode = 0; resolve() } }),
    kill() { finish() }, result: async () => ({ exitCode: 0 }),
  }
  const jobs = {
    start(spec) { hooks = spec.run(); return 'fixed-bash-job' },
    async wait() { await started.promise; await Promise.resolve(); return { status: 'running' } },
    read() { reads++; return { chunks: [{ channel: 'stdout', text: 'RETAINED_TAIL', gapBefore }], lossy: false, job: { output: { spillPaths: [] } } } },
  }
  for (const [name, value] of Object.entries({ jobs,
    systemPrompt: { section() {}, getSectionOrder: () => 100 }, shellEnv: { collect: () => ({}) },
    workingDirectory: { ensure: async () => 'C:/fixed' },
  })) cleanups.push(root.provide(name, value))
  t.after(async () => { finish(); if (hooks) await hooks.done; for (const off of cleanups.reverse()) await off() })
  const tools = root.plugin(Tools); await tools; cleanups.push(() => tools.dispose())
  const module = root.plugin(createBashToolModule({ log() {}, toolsModule: { defineTool: (options) => options }, executor: {
    resolve: request => ({ ...request, workdir: 'C:/fixed', timeoutMs: 100 }),
    execute: async () => { started.resolve(); return proc },
  } }))
  await module; cleanups.push(() => module.dispose()); await new Promise(resolve => setImmediate(resolve))
  const result = await definitions.get('bash').execute({ description: 'Check retained Bash output facts', command: 'CONTROLLED_NO_OS_SPAWN' }, { agent: { id: 'fixed-owner', session: { header: {} } }, signal: new AbortController().signal })
  assert.equal(result.kind, 'promoted')
  assert.equal(reads, 1)
  assert.equal(result.output.includes('some output was dropped'), gapBefore)
  assert.match(result.output, /^RETAINED_TAIL/)
})

const inventory = JSON.stringify({ Sources: [{ SourceDetails: { Name: 'winget' }, Packages: [
  { PackageIdentifier: 'BurntSushi.ripgrep.GNU', Version: '1.0.0' },
] }] })

function runnerFixture({ exportCode = 0, text = inventory } = {}) {
  const files = new Map(), calls = [], removed = [], exports = []
  const io = {
    pathDirs: () => [], readdir: () => [], tmpFile: name => path.join(tmpdir(), name),
    readFile(filename) { if (!files.has(filename)) throw new Error('ENOENT controlled inventory'); return files.get(filename) },
    remove(filename) { removed.push(filename); files.delete(filename) },
    async run(_file, argv) {
      calls.push(argv)
      if (argv[0] === '--version') return { code: 0, output: 'v1.29.0' }
      if (argv[0] === 'export') {
        const filename = argv[argv.indexOf('-o') + 1]
        exports.push(filename); files.set(filename, text)
        return { code: exportCode, output: 'controlled export' }
      }
      return { code: 0, output: argv[0] === 'list' ? 'BurntSushi.ripgrep.GNU 1.0.0 2.0.0' : '' }
    },
  }
  return { io, files, calls, removed, exports }
}

test('winget resolution: prefer the per-user App Installer alias when PATH omits WindowsApps', () => {
  const localAppData = 'C:\\Users\\example\\AppData\\Local'
  const aliasPath = path.win32.join(localAppData, 'Microsoft', 'WindowsApps', 'winget.exe')
  const lookedUp = []
  assert.equal(resolveWingetExecutable({
    platform: 'win32',
    env: { LOCALAPPDATA: localAppData, PATH: 'C:\\Windows\\System32' },
    isPresent: candidate => { lookedUp.push(candidate); return candidate === aliasPath },
  }), aliasPath)
  assert.deepEqual(lookedUp, [aliasPath])

  assert.equal(resolveWingetExecutable({
    platform: 'win32',
    env: { USERPROFILE: 'C:\\Users\\example', PATH: 'C:\\Windows\\System32' },
    isPresent: candidate => candidate === aliasPath,
  }), aliasPath, 'USERPROFILE can recover when LOCALAPPDATA is absent')
  assert.equal(resolveWingetExecutable({
    platform: 'win32', env: { LOCALAPPDATA: localAppData }, isPresent: () => false,
  }), 'winget', 'retain normal PATH lookup when the alias is not installed')
  assert.equal(resolveWingetExecutable({ platform: 'linux', env: {}, isPresent: () => true }), 'winget')
})

test('winget resolution: recognize the local App Installer reparse-point alias', t => {
  if (process.platform !== 'win32') return t.skip('Windows App Installer alias is Windows-only')
  const localAppData = process.env.LOCALAPPDATA || (process.env.USERPROFILE
    ? path.win32.join(process.env.USERPROFILE, 'AppData', 'Local')
    : '')
  if (!localAppData) return t.skip('no current-user local app data directory')
  const aliasPath = path.win32.join(localAppData, 'Microsoft', 'WindowsApps', 'winget.exe')
  let alias
  try { alias = lstatSync(aliasPath) } catch { return t.skip('App Installer execution alias is not installed') }
  assert.ok(alias.isFile() || alias.isSymbolicLink())
  assert.equal(resolveWingetExecutable(), aliasPath)
})

test('winget probe: report launch failures for the tools panel to display', async () => {
  const f = runnerFixture()
  f.io.run = async () => ({ code: -1, output: 'spawn C:\\Users\\example\\WindowsApps\\winget.exe ENOENT' })
  const status = await probeToolchain(f.io)
  assert.deepEqual(status.winget, {
    ok: false,
    version: '',
    detail: 'spawn C:\\Users\\example\\WindowsApps\\winget.exe ENOENT',
  })
  assert.ok(status.tools.every(row => row.state === 'missing'))
})

test('R05: overlapping status and auto upgrade own different export files and retain the installed build', async () => {
  const f = runnerFixture(), a = latch(), b = latch(), startedA = latch(), startedB = latch()
  const run = f.io.run
  let exports = 0
  f.io.run = async (...args) => {
    const result = await run(...args)
    if (args[1][0] === 'export') {
      if (++exports === 1) { startedA.resolve(); await a.promise }
      else { startedB.resolve(); await b.promise }
    }
    return result
  }
  const status = probeToolchain(f.io)
  await startedA.promise
  const job = runToolJob(f.io, { action: 'auto', ids: ['rg'] })
  await startedB.promise
  a.resolve(); assert.equal((await status).tools.find(row => row.id === 'rg').state, 'managed')
  b.resolve()
  const result = await job
  assert.notEqual(f.exports[0], f.exports[1], 'each invocation owns its output path')
  assert.equal(result.results[0].action, 'upgrade')
  assert.equal(result.results[0].wingetId, 'BurntSushi.ripgrep.GNU')
  assert.ok(f.calls.some(argv => argv[0] === 'upgrade' && argv.includes('BurntSushi.ripgrep.GNU')))
  assert.ok(!f.calls.some(argv => argv[0] === 'install'))
  assert.deepEqual(new Set(f.removed), new Set(f.exports))
})

for (const fault of [
  { name: 'nonzero export with stale-looking valid JSON', exportCode: 1 },
  { name: 'invalid JSON', text: '{broken' },
  { name: 'missing Sources', text: '{}' },
  { name: 'malformed source', text: '{"Sources":[{}]}' },
]) {
  test(`R05: ${fault.name} never becomes an empty inventory install`, async () => {
    const f = runnerFixture(fault)
    const job = await runToolJob(f.io, { action: 'auto', ids: ['rg', 'make'] })
    assert.equal(job.finished, true)
    assert.equal(job.done, 2)
    assert.equal(job.results.length, 2)
    assert.ok(job.results.every(result => !result.ok && /inventory/i.test(result.detail)))
    assert.ok(!f.calls.some(argv => ['install', 'upgrade'].includes(argv[0])))
    assert.deepEqual(f.removed, f.exports)
    await assert.rejects(probeToolchain(f.io), /inventory/i, 'the settings card must not advertise an authoritative missing state')
  })
}

test('R05: a valid empty inventory still permits the explicitly requested catalog install', async () => {
  const f = runnerFixture({ text: '{"Sources":[]}' })
  const job = await runToolJob(f.io, { action: 'auto', ids: ['make'] })
  assert.equal(job.results[0].ok, true)
  assert.equal(job.results[0].action, 'install')
  assert.ok(f.calls.some(argv => argv[0] === 'install' && argv.includes('ezwinports.make')))
})

test('R08: real directory entries cannot masquerade as extensionless or .exe commands', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'gitbash-review-commands-'))
  t.after(() => {
    assert.equal(path.dirname(root), tmpdir())
    assert.ok(path.basename(root).startsWith('gitbash-review-commands-'))
    rmSync(root, { recursive: true, force: true })
  })
  mkdirSync(path.join(root, 'make')); mkdirSync(path.join(root, 'jq.exe'))
  writeFileSync(path.join(root, 'fzf'), 'controlled file')
  writeFileSync(path.join(root, 'just.1'), 'manual')
  writeFileSync(path.join(root, 'just.exe'), 'controlled file')
  const io = { ...defaultRunnerIo(), pathDirs: () => [root] }
  const hits = scanCommands(io)
  assert.equal(hits.has('make'), false)
  assert.equal(hits.has('jq'), false)
  assert.ok(hits.get('fzf')?.endsWith('\\fzf'))
  assert.ok(hits.get('just')?.endsWith('\\just.exe'))
})

test('R08: executable symlinks are checked by target type and broken links/directories are skipped', () => {
  const link = name => ({ name, isFile: () => false, isSymbolicLink: () => true })
  const io = {
    pathDirs: () => ['C:/tools'], readdir: () => [link('make.exe'), link('jq.exe'), link('fzf')],
    isFile: filename => filename.endsWith('\\make.exe'),
  }
  const hits = scanCommands(io)
  assert.deepEqual([...hits.keys()], ['make'])
})
