import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve as resolvePath, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _internal } from '../src/index.js'

// Structural compatibility guards span the entry and its statically imported wiring.
function hostWiring() {
  return ['index', 'row-config', 'dialect-hooks', 'terminal-integration']
    .map(name => readFileSync(new URL('../src/' + name + '.js', import.meta.url), 'utf8')).join('\n')
}
import {
  TOOLCHAIN, WINGET_SOURCE, classifyToolState, classifyWingetResult, installArgv,
  isActionable, isNoMatchExit, parseExportJson, scanCommands, toolById, upgradeArgv,
} from '../src/toolchain.js'
import { fenceToolRequest, runToolJob } from '../src/tool-runner.js'

/**
 * Reduce one src module to an evaluable body for the `new Function` harnesses
 * below: imports/exports go, and so does the module's SINGLE top-level await —
 * a `new Function` body cannot contain one. v0.31.1 made shell.js and
 * src/index.js resolve their schemastery copy asynchronously (issue #12, see
 * src/schemastery.js), so the harness supplies that resolution result directly;
 * the resolution itself is covered by the schemastery tests further down.
 */
function stripModule(source) {
  return source
    .replace(/^import .*$/gm, '')
    .replace(/^export default /gm, '')
    .replace(/^export /gm, '')
    .replace(/^.*await loadSchemastery\([^\n]*\).*$/m, (line) => (
      line.includes('const schema =') ? 'const schema = { z: z }' : 'Schema = z'))
}

/* Bindings for the shell.js eval harnesses below: those strip every `import`
   line, so the shared bash resolver arrives as explicit stubs. The stub keeps
   the real contract that matters to the executor — a CONFIGURED path resolves
   to itself (never to some other shell), an empty one does not resolve. */
const resolveBashStub = ({ configured }) => configured === ''
  ? { ok: false, path: '', root: '', gitExe: '', source: '', tried: [], rejected: [], configured: '' }
  : { ok: true, path: configured, root: configured.replace(/\/bin\/bash\.exe$/, ''), gitExe: '', source: 'configured', tried: [], rejected: [], configured }
const effectiveBashStub = (own, settings) => (typeof own === 'string' && own.trim() !== '' ? own.trim() : (typeof settings === 'string' ? settings.trim() : ''))
const settingsBashStub = () => ''
const bashReportStub = (resolution) => (resolution.ok ? 'resolved: ' + resolution.path : 'unresolved (stub)')

test('hashTree/classify roundtrip with marker', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gitbash-shell-'))
  try {
    mkdirSync(join(dir, 'skills'))
    writeFileSync(join(dir, 'agent.cordis.yml'), 'a')
    writeFileSync(join(dir, 'skills', 'SKILL.md'), 's')
    const files = _internal.hashTree(dir)
    assert.ok(files['agent.cordis.yml'] !== undefined)
    assert.ok(files['skills/SKILL.md'] !== undefined)
    assert.equal(_internal.classify(dir), 'foreign')

    writeFileSync(join(dir, '.plugin-managed.json'), JSON.stringify({ managedBy: 'dsh-gitbash-shell', version: '0.1.0', files }))
    assert.equal(_internal.classify(dir), 'unmodified')

    writeFileSync(join(dir, 'agent.cordis.yml'), 'user edit')
    assert.equal(_internal.classify(dir), 'user-modified')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('inspect registry shim tolerates duplicate registrations', () => {
  const providers = new Map()
  const reg = {
    providers,
    register(registration) {
      if (this.providers.has(registration.manifest.id)) throw new Error('Host Cordis inspect provider "' + registration.manifest.id + '" is already registered')
      this.providers.set(registration.manifest.id, registration)
      return () => { this.providers.delete(registration.manifest.id) }
    },
  }
  const first = _internal.installRegisterShim(reg)
  assert.equal(first.installed, true)
  const dup = reg.register({ manifest: { id: 'Service' } })
  reg.register({ manifest: { id: 'Service' } })
  assert.equal(providers.size, 1)
  assert.equal(typeof dup, 'function')
})
// ── built-in era split (dsh 0.1.2 renamed `code` → `ptc`, no alias) ────────

test('msys path translation helpers', async () => {
  const { _internal } = await import('../src/index.js')
  const { translateMsysPath, translatePathArguments } = _internal
  assert.equal(translateMsysPath('/c/Users/kanna'), 'C:/Users/kanna')
  assert.equal(translateMsysPath('/e/project/x'), 'E:/project/x')
  assert.equal(translateMsysPath('/c/'), 'C:/')
  // non-MSYS shapes pass through unchanged
  assert.equal(translateMsysPath('C:/Users'), 'C:/Users')
  assert.equal(translateMsysPath('C:\\Users'), 'C:\\Users')
  assert.equal(translateMsysPath('AGENTS.md'), 'AGENTS.md')
  assert.equal(translateMsysPath('/home/u'), '/home/u')
  // argument rewriting: PURE — a NEW object when any path field changes,
  // the ORIGINAL reference otherwise; the frozen input is never touched
  // (0.10.2: the registry deep-freezes exec.arguments, the wrapper replaces
  // the exec.arguments property instead)
  const args = { file_path: '/c/a/b.txt', command: 'ls /c/a', workdir: '/e/p', pattern: '*.ts' }
  const out = translatePathArguments(args)
  assert.notEqual(out, args, 'a changed result must be a new object')
  assert.equal(out.file_path, 'C:/a/b.txt')
  assert.equal(out.workdir, 'E:/p')
  assert.equal(out.command, 'ls /c/a', 'bash command stays MSYS-native')
  assert.equal(out.pattern, '*.ts')
  assert.equal(args.file_path, '/c/a/b.txt', 'the original (frozen) input is untouched')
  assert.deepEqual(translatePathArguments(args), out, 'deterministic translation (value equality; fresh reference each call)')
  const none = { command: 'pwd' }
  assert.equal(translatePathArguments(none), none, 'unchanged input returns the same reference')
  assert.equal(translatePathArguments(null), null)
  const empty = {}
  assert.equal(translatePathArguments(empty), empty, 'empty object returns the same reference')
  const frozen = Object.freeze({ file_path: '/c/x/y.txt' })
  const thawed = translatePathArguments(frozen)
  assert.equal(thawed.file_path, 'C:/x/y.txt', 'a deep-frozen input still translates into the new object')
})

test('msys virtual mounts, glob split, present nesting, temp echo (v0.17.0)', async () => {
  const { _internal } = await import('../src/index.js')
  const { translateMsysPath, translatePathArguments, translateGlobArguments, rewriteResultPaths } = _internal
  const BS = String.fromCharCode(92)
  const NUL = BS + BS + '.' + BS + 'NUL'
  const env = { tmpDir: 'C:/Users/u/AppData/Local/Temp', home: 'C:/Users/u', gitRoot: 'C:/Program Files/Git' }
  // ~ expands to home exactly like bash ($HOME), ~user stays untouched
  assert.equal(translateMsysPath('~', env), 'C:/Users/u')
  assert.equal(translateMsysPath('~/.gitconfig', env), 'C:/Users/u/.gitconfig')
  assert.equal(translateMsysPath('~other/x', env), '~other/x')
  // /tmp is the user TEMP dir (usertemp mount), segment-bounded
  assert.equal(translateMsysPath('/tmp', env), env.tmpDir)
  assert.equal(translateMsysPath('/tmp/a b.txt', env), env.tmpDir + '/a b.txt')
  assert.equal(translateMsysPath('/tmpfoo', env), '/tmpfoo')
  assert.equal(translateMsysPath('/tmpx/y', env), '/tmpx/y')
  assert.equal(translateMsysPath('/Tmp/x', env), '/Tmp/x', 'mount names are case-sensitive like the msys table')
  // /dev/null is the Windows NUL device — never a bare 'NUL' string (which
  // libuv would create as a REAL FILE in cwd) and never a recycle bin
  assert.equal(translateMsysPath('/dev/null', env), NUL)
  // /usr & friends live under the Git root; /bin maps to usr/bin (mount table)
  assert.equal(translateMsysPath('/usr', env), 'C:/Program Files/Git/usr')
  assert.equal(translateMsysPath('/usr/bin/bash.exe', env), 'C:/Program Files/Git/usr/bin/bash.exe')
  assert.equal(translateMsysPath('/bin/sh', env), 'C:/Program Files/Git/usr/bin/sh')
  assert.equal(translateMsysPath('/etc/profile', env), 'C:/Program Files/Git/etc/profile')
  assert.equal(translateMsysPath('/home/u', env), 'C:/Program Files/Git/home/u', '/home is the GIT mount, matching bash — the shorthand ~ is the user home')
  // bare drive roots
  assert.equal(translateMsysPath('/c', env), 'C:/')
  assert.equal(translateMsysPath('/E', env), 'E:/')
  // without an env only drive roots translate (backwards compatibility)
  assert.equal(translateMsysPath('/tmp/x'), '/tmp/x')
  assert.equal(translateMsysPath('/usr/bin'), '/usr/bin')
  assert.equal(translateMsysPath('~/.gitconfig'), '~/.gitconfig')
  // a missing gitRoot fact leaves /usr untranslated (defensive no-op)
  const noGit = { tmpDir: env.tmpDir, home: env.home }
  assert.equal(translateMsysPath('/usr/bin/rg', noGit), '/usr/bin/rg')

  // present's nested files[].path rides along, frozen input safe
  const pa = translatePathArguments({ files: [{ path: '/c/a/b.txt', description: 'd' }, { path: 'plain.md' }] }, env)
  assert.equal(pa.files[0].path, 'C:/a/b.txt')
  assert.equal(pa.files[1].path, 'plain.md')
  const frozenFiles = Object.freeze({ files: Object.freeze([{ path: '/tmp/t.png' }]) })
  assert.equal(translatePathArguments(frozenFiles, env).files[0].path, env.tmpDir + '/t.png')
  const plain = translatePathArguments({ command: 'ls /c/a' }, env)
  assert.equal(plain.command, 'ls /c/a', 'bash command stays MSYS-native')

  // glob: an absolute pattern splits into { path, pattern }; relative stays
  const tg = translateGlobArguments
  assert.deepEqual(tg({ pattern: '/c/Users/x/*.md' }, env), { pattern: '*.md', path: 'C:/Users/x' })
  assert.deepEqual(tg({ pattern: '/c/a/*/b/*.md' }, env), { pattern: '*/b/*.md', path: 'C:/a' })
  assert.deepEqual(tg({ pattern: '/tmp/t/*.log' }, env), { pattern: '*.log', path: env.tmpDir + '/t' })
  assert.deepEqual(tg({ pattern: '/c/Users/x/readme.md' }, env), { pattern: 'readme.md', path: 'C:/Users/x' }, 'no wildcard: dir + basename')
  assert.deepEqual(tg({ pattern: 'C:/Users/x/*.md' }, env), { pattern: '*.md', path: 'C:/Users/x' }, 'Windows-form patterns split too')
  assert.deepEqual(tg({ pattern: 'C:' + BS + 'Users' + BS + 'x' + BS + '*.md' }, env), { pattern: '*.md', path: 'C:/Users/x' })
  assert.deepEqual(tg({ pattern: '/c/a/*.md', path: '/e/p' }, env), { pattern: '*.md', path: 'C:/a' }, 'an absolute pattern supersedes an existing path')
  const rel = { pattern: '*.ts' }
  assert.equal(tg(rel, env), rel, 'relative patterns return the same reference')
  const bare = { pattern: '/c' }
  assert.equal(tg(bare, env), bare, 'a bare drive root is not a pattern split')

  // result echo: TEMP paths come back as /tmp (that IS what /tmp means)
  const rr = rewriteResultPaths
  assert.equal(rr('read', { path: 'C:/Users/u/AppData/Local/Temp/x.txt' }, env).path, '/tmp/x.txt')
  assert.equal(rr('read', { path: 'c:/users/u/appdata/local/temp/x' }, env).path, '/tmp/x', 'case-insensitive prefix')
  assert.equal(rr('read', { path: 'C:' + BS + 'Users' + BS + 'u' + BS + 'AppData' + BS + 'Local' + BS + 'Temp' + BS + 'y.png' }, env).path, '/tmp/y.png')
  assert.equal(rr('read', { path: 'C:/Users/u/x/f.txt' }, env).path, '/c/Users/u/x/f.txt', 'non-TEMP paths keep the drive-root dialect')
  const pv = rr('present', { turn: 1, files: [{ path: 'C:/Users/u/AppData/Local/Temp/o.png', description: 'd' }] }, env)
  assert.equal(pv.files[0].path, '/tmp/o.png')
  assert.equal(rr('present', { turn: 1, files: [{ path: 'C:/x/o.png' }] }).files[0].path, '/c/x/o.png', 'present echoes MSYS without an env too')
  assert.equal(rr('read', { path: 'C:/Users/u/AppData/Local/Temp/x.txt' }).path, '/c/Users/u/AppData/Local/Temp/x.txt', 'no env: no temp substitution (backwards compatible)')
})

test('error-content dialect: path diagnostics translated, data never (v0.17.1)', async () => {
  const { _internal } = await import('../src/index.js')
  const { rewriteErrorContent, rewriteResultPaths, ERROR_CONTENT_TOOLS } = _internal
  const BS = String.fromCharCode(92)
  // a harness path diagnostic comes back in the MSYS dialect
  const ec = rewriteErrorContent([{ type: 'text', text: 'Error: cannot read ' + String.fromCharCode(34) + 'C:' + BS + 'Users' + BS + 'x' + BS + 'f.txt' + String.fromCharCode(34) + ': not found' }])
  assert.equal(ec[0].text, 'Error: cannot read ' + String.fromCharCode(34) + '/c/Users/x/f.txt' + String.fromCharCode(34) + ': not found')
  // non-drive-letter diagnostics stay verbatim; a NUL-device EINVAL gains
  // the v0.18.0 guidance block APPENDED (original text untouched)
  const keep = [{ type: 'text', text: 'EINVAL: invalid argument, realpath ' + BS + BS + '.' + BS + 'NUL' }]
  const guidedOld = rewriteErrorContent(keep)
  assert.equal(guidedOld[0].text, keep[0].text, 'device-path diagnostic text stays verbatim')
  assert.equal(guidedOld.length, 2, 'plus the appended NUL guidance block (v0.18.0)')
  const urlKeep = [{ type: 'text', text: 'see https://x.dev/a and file://C:/y stay' }]
  assert.equal(rewriteErrorContent(urlKeep), urlKeep, 'URLs never match and keep the exact reference')
  // bash is NOT on the error-translation list: failed command output is data
  assert.equal(ERROR_CONTENT_TOOLS.has('bash'), false)
  assert.equal(ERROR_CONTENT_TOOLS.has('read'), true)
  // the red line: file CONTENT in successful results is never rewritten
  const rd = rewriteResultPaths('read', { path: 'C:' + BS + 'x' + BS + 'f.txt', lines: [{ n: 1, text: 'content mentions C:' + BS + 'Users' + BS + 'kanna inside' }] })
  assert.equal(rd.lines[0].text, 'content mentions C:' + BS + 'Users' + BS + 'kanna inside')
})

test('leading variable shorthands + NUL guidance (v0.18.0)', async () => {
  const { _internal } = await import('../src/index.js')
  const { translateMsysPath, rewriteErrorContent } = _internal
  const D = String.fromCharCode(36)
  const env = { tmpDir: 'C:/Users/u/AppData/Local/Temp', home: 'C:/Users/u', gitRoot: 'C:/Program Files/Git' }
  assert.equal(translateMsysPath(D + 'HOME/.gitconfig', env), 'C:/Users/u/.gitconfig')
  assert.equal(translateMsysPath(D + '{TMPDIR}/x', env), env.tmpDir + '/x')
  assert.equal(translateMsysPath(D + 'TMP', env), env.tmpDir)
  assert.equal(translateMsysPath(D + 'OTHER/x', env), D + 'OTHER/x', 'unknown variables stay verbatim')
  assert.equal(translateMsysPath(D + 'HOMEX', env), D + 'HOMEX', 'NAMEX false positives stay verbatim')
  assert.equal(translateMsysPath(D + 'HOMEfoo/x', env), D + 'HOMEfoo/x')
  assert.equal(translateMsysPath(D + 'HOME/x', undefined), D + 'HOME/x', 'no env: no expansion (backwards compatible)')
  const BS = String.fromCharCode(92)
  const guided = rewriteErrorContent([{ type: 'text', text: 'EINVAL: invalid argument, realpath ' + BS + BS + '.' + BS + BS + 'NUL' }])
  assert.equal(guided.length, 2, 'a NUL-device error gains one guidance block')
  assert.match(guided[1].text, /^hint: \/dev\/null is the NUL device/)
  assert.equal(guided[0].text.includes('EINVAL'), true, 'the original diagnostic stays verbatim')
  const plain = rewriteErrorContent([{ type: 'text', text: 'Error: cannot read X: not found' }])
  assert.equal(plain.length, 1, 'ordinary errors gain no guidance')
})

test('glob patterns may open with a variable shorthand (v0.18.1)', async () => {
  const { _internal } = await import('../src/index.js')
  const D = String.fromCharCode(36)
  const env = { tmpDir: 'C:/Users/u/AppData/Local/Temp', home: 'C:/Users/u', gitRoot: 'C:/Program Files/Git' }
  const tg = _internal.translateGlobArguments
  assert.deepEqual(tg({ pattern: D + 'HOME/sandbox/*.md' }, env), { pattern: '*.md', path: 'C:/Users/u/sandbox' })
  assert.deepEqual(tg({ pattern: D + '{TMPDIR}/t/*.log' }, env), { pattern: '*.log', path: env.tmpDir + '/t' })
  const rel = { pattern: '*.ts' }
  assert.equal(tg(rel, env), rel, 'relative patterns still return the same reference')
})

test('client half is a ModuleLoader bundle with baseline requires only', () => {
  const text = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  assert.match(text, /window\.__ModuleLoader__\.load\(/)
  assert.match(text, /return module\.exports/, 'factory must return its exports (0.10.1 guard: without it the module materializes undefined and the loader rejects the plugin)')
  assert.match(text, /slots\.inject\("plugins\.bundle\.config", function \(\) \{[\s\S]*return slots\.register\(/, 'two-stage slot registration: slots.inject(hole, cb) whose body calls slots.register — direct options/component args never register (0.10.3 lesson)')
  assert.match(text, /id: "dsh-gitbash-shell"/)
  const requires = [...text.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1])
  const baseline = new Set(['react', '@deepseek-ai/dsh-client-ui-primitives'])
  for (const specifier of requires) {
    assert.ok(baseline.has(specifier), 'non-baseline require: ' + specifier)
  }
  assert.ok(requires.length > 0)
  assert.doesNotMatch(text, /(^|\n)\s*import\s/)
  assert.doesNotMatch(text, /(^|\n)\s*export\s/)
  assert.doesNotMatch(text, /=> </, 'JSX arrow syntax is forbidden')
  new Function(text)
})

test('every shipped dictionary carries the same key set as zh', () => {
  // A locale block is preceded by a /* locale: <tag> */ marker, so the blocks
  // can be sliced without parsing the file. Equality matters because a key
  // missing from a third language falls back to English at lookup time — a
  // silent half-translated card, which is exactly what this catches.
  const text = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  const keysOf = (segment) => [...segment.matchAll(/^\s*"([^"]+)":\s*"/gm)].map((match) => match[1]).sort()

  const zhKeys = keysOf(text.slice(text.indexOf('var zh = {'), text.indexOf('var en = {')))
  assert.ok(zhKeys.length >= 9, 'the zh dictionary looks truncated: ' + zhKeys.length)
  assert.deepEqual(
    keysOf(text.slice(text.indexOf('var en = {'), text.indexOf('var LOCALES = {'))),
    zhKeys,
    'en must stay key-aligned with zh',
  )

  const table = text.slice(text.indexOf('var LOCALES = {'), text.indexOf('// ── locale resolution'))
  const parts = table.split('/* locale: ')
  assert.ok(parts.length - 1 >= 19, 'expected at least nineteen third-language dictionaries, saw ' + (parts.length - 1))
  const shipped = new Set()
  for (let index = 1; index < parts.length; index += 1) {
    const tag = parts[index].slice(0, parts[index].indexOf(' */'))
    shipped.add(tag)
    assert.deepEqual(keysOf(parts[index]), zhKeys, 'dictionary ' + tag + ' does not match the zh key set')
  }
  for (const tag of ['ar', 'de', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'sv', 'th', 'tr', 'vi', 'zh-hk', 'zh-mo', 'zh-tw']) {
    assert.ok(shipped.has(tag), 'missing shipped locale: ' + tag)
  }
})

test('client dictionaries resolve live, never from a captured table', () => {
  const text = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  assert.match(text, /function dictionaryFor\(active\)/, 'locale tags must resolve through dictionaryFor')
  assert.match(text, /function translatorOf\(ctx\)/, 'the live lookup must exist')
  assert.match(text, /var t = translatorOf\(ctx\)/, 'the card copy must come from the live lookup')
  assert.match(text, /locale\.subscribe\(/, 'the card must repaint on a live language switch')
  assert.match(text, /ctx\.locale\.register\(NS, Object\.assign\(\{ zh: zh, en: en \}, LOCALES\)\)/, 'every shipped dictionary must ride ctx.locale.register')
  assert.doesNotMatch(text, /var \w+ = dictionaryFor\(/, 'the dictionary must not be captured once at activation')

  // Drive the real bundle: apply() against a fake cordis ctx, then render the
  // registered card once per active locale. A switch must change the strings on
  // the SAME registration (no re-apply), which is what "live" means here.
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: props === null || props === undefined ? {} : props,
      children: children.filter((child) => child !== null && child !== undefined && child !== false),
    }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: (effect) => effect(),
    Component: class Component { constructor(props) { this.props = props; this.state = {} } },
  }
  let bundle = null
  const navigatorStub = { language: 'en-US' }
  new Function('window', 'navigator', text)({ __ModuleLoader__: { load: (value) => { bundle = value } } }, navigatorStub)
  assert.equal(bundle.id, 'dsh-gitbash-shell')

  const dictionaries = new Map()
  const subscribers = []
  const locale = {
    register: (ns, dicts) => { dictionaries.set(ns, dicts); return () => {} },
    getSnapshot: () => ({ active: activeLocale }),
    subscribe: (fn) => { subscribers.push(fn); return () => {} },
  }
  let activeLocale = 'en'
  let registration = null
  const scope = { getSnapshot: () => ({ status: 'ready', value: { posixPaths: true } }), set: async () => {} }
  const ctx = {
    get: (name) => (name === 'locale' ? locale : undefined),
    // the settings face: a ConfigForm per live profile entry (the only era now)
    inject: (names, cb) => { if (names.includes('configForms')) cb({ configForms: { get: () => scope } }) },
    slots: {
      inject: (hole, callback) => { callback() },
      register: (options, component) => { registration = { options, component }; return () => {} },
    },
    locale,
    effect: (body) => body(),
  }
  bundle.factory((specifier) => (specifier === 'react' ? react : {})).apply(ctx)

  const shipped = dictionaries.get('gitbashShell')
  assert.equal(Object.keys(shipped).length, 21, 'zh + en + 19 third languages must ride the registry')
  assert.equal(shipped.ja['title'], 'Git Bash パス方言')

  const render = () => {
    const props = Object.assign({}, registration.options.inject())
    const wrapper = registration.component(props)          // CardWithLocale -> LocaleLive element
    const live = wrapper.type(wrapper.props)               // LocaleLive render (subscribes on mount)
    const card = live.children[0]
    const strings = []
    const walk = (node) => {
      if (typeof node === 'string') { strings.push(node); return }
      if (node === null || typeof node !== 'object') return
      for (const child of node.children || []) walk(child)
    }
    walk(card.type(card.props))
    return strings
  }

  activeLocale = 'ja'
  assert.ok(render().includes('Git Bash パス方言'), 'ja must answer from its own dictionary')
  activeLocale = 'de'
  assert.ok(render().includes('Git-Bash-Pfaddialekt'), 'a switch must repaint without re-applying the plugin')
  activeLocale = 'zh-Hant-TW'
  assert.ok(render().includes('Git Bash 路徑方言'), 'a bare zh-Hant-* tag falls back to the HK copy')
  activeLocale = 'pt-BR'
  assert.ok(render().includes('Dialeto de caminhos do Git Bash'), 'a regional tag resolves through its primary subtag')
  activeLocale = ''
  navigatorStub.language = 'fr'
  assert.ok(render().includes('Dialecte de chemins Git Bash'), 'an empty preference falls back to the browser language')
  activeLocale = ''
  navigatorStub.language = 'xx-YY'
  assert.ok(render().includes('Git Bash path dialect'), 'an unsupported language shows English, never a raw key')
  assert.ok(subscribers.length >= 1 && subscribers.every((fn) => typeof fn === 'function'), 'the card subscribes to the locale service for the repaint')
})

test('client settings seat: the live configForms seat only — the legacy seat is gone', () => {
  const text = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  // v0.32.1: the dsh <= 0.1.6-alpha.1 "Settings → Plugins" seat is deleted —
  // no supported host dispatches it any more (the namespace registration that
  // paired with it is gone from the host half too).
  assert.doesNotMatch(text, /settings\.plugin\.item/, 'the legacy seat must stay deleted')
  assert.doesNotMatch(text, /settingsScope/, 'the removed settingsScope service must not be injected')
  assert.match(text, /slots\.inject\("plugins\.bundle\.config"/)
  assert.match(text, /key: "dsh-gitbash-shell"/, 'the Plugins-page seat is keyed by the PACKAGE name')
  assert.match(text, /props\.view === "page"/, 'the page view drops the collapsible shell')
})

test('sidebar adoption is switchable, default on, and never clobbers manual picks', async () => {
  const text = hostWiring()
  assert.match(text, /adoptSidebar: Schema\.boolean\(\)\.default\(true\)\.volatile\(\)/)
  assert.match(text, /adoptSidebar: \(\) => dialect\(\)\.adoptSidebar !== false/, 'host reads the switch through the live Config reader')
  // OFF enters the owned restore path; that path writes ONLY while the
  // current value is still ours. A startup same-value is not our takeover.
  const start = text.indexOf('function adoptSidebarShell(')
  const body = text.slice(start, text.indexOf('export function mountTerminalEditor(', start))
  assert.match(body, /if \(!desired\) \{ await restore\(\); return true \}/)
  assert.match(body, /const restore = async \(\) => \{\s*if \(!adopted\) return[\s\S]*const now = readShell\(\)[\s\S]*if \(now === bashPath\) \{\s*await ctx\.get\('settings'\)\.update\(SIDEBAR_NS, \{ terminalShell: previous \}\)/)
  assert.match(body, /if \(adopted \|\| current === bashPath\) return true\s*previous = current[\s\S]*await ctx\.get\('settings'\)\.update\(SIDEBAR_NS, \{ terminalShell: bashPath \}\)\s*adopted = true/)
})

test('host gates the path dialect behind the posixPaths setting', async () => {
  const text = hostWiring()
  assert.match(text, /posixPaths: Schema\.boolean\(\)\.default\(true\)\.volatile\(\)/)
  // The wrapper and the directive closure read the live Config refs,
  // re-reading them per dispatch/assembly.
  assert.match(text, /const dialect = liveSettings\.dialect\(\)/, 'wrapper must read the gate per dispatch')
  assert.match(text, /liveSettings\.dialect\(\)/, 'directive closure must read the live dialect')
  // v0.27.0: the same live dialect object also carries the delegated-agent gate
  assert.match(text, /dialect\.posixPaths && dialectApplies\(dialect, exec && exec\.agent\)/,
    'the dispatch face asks the per-agent gate with THIS execution\'s agent')
})

test('shellEnv fact DSH_PATH_DIALECT rides the official registry, gated live', () => {
  const text = hostWiring()
  const pathText = readFileSync(new URL('../src/path-dialect.js', import.meta.url), 'utf8')
  // registered through the official dsh-shell-env registry at service-ready
  // timing — never by mutating the process environment
  assert.match(text, /ctx\.inject\(\['shellEnv'\], \(envCtx\) => \{/)
  assert.match(text, /shellEnv\.register\(\{/)
  assert.match(text, /DSH_PATH_DIALECT/)
  // The resolver reads the live switch per execution: flipping the setting
  // empties the variable with no re-registration.
  assert.match(text, /resolve\(execution\) \{/, 'the resolver receives the execution')
  assert.match(text, /dialectApplies\(dialect, execution && execution\.agent\)/,
    'the DSH_PATH_DIALECT fact is withheld from a delegated agent the user excluded')
  // REGRESSION GUARD (v0.21.0 → v0.21.1): the registry accepts DSH_* facts
  // ONLY. A contributor declaring any other key throws, and the whole
  // contribution — DSH_PATH_DIALECT included — is lost. Non-DSH parity facts
  // belong to the executor's env layer (src/shell.js).
  const declared = /variables: \{([^}]*)\}/.exec(text)
  assert.ok(declared !== null, 'the contributor must declare its variables')
  // Literal keys must be DSH_*; computed keys are allowed only for constants
  // whose own literal value is asserted to start with DSH_.
  for (const key of declared[1].matchAll(/'([A-Za-z0-9_]+)':/g)) {
    assert.match(key[1], /^DSH_/, 'a non-DSH key in the shell-env registry kills the contribution: ' + key[1])
  }
  for (const key of declared[1].matchAll(/\[([A-Za-z0-9_]+)\]/g)) {
    assert.equal(key[1], 'PATH_DIALECT_KEY', 'unexpected computed key in the shell-env declaration: ' + key[1])
  }
  assert.match(pathText, /export const PATH_DIALECT_KEY = 'DSH_/, 'the computed key must itself be a DSH_* fact')
  assert.doesNotMatch(declared[1], /GIT_CONFIG/, 'git config belongs to the executor, not to the DSH_* registry')
  assert.match(text, /envCtx\.effect\(\(\) => unregister/)
})

test('windowsToMsys rewrites Windows absolute paths to MSYS roots', async () => {
  const { _internal } = await import('../src/index.js')
  const w = _internal.windowsToMsys
  const BS = String.fromCharCode(92) // backslash, assembled to survive any transport layer
  const q = (s) => String.fromCharCode(34) + s + String.fromCharCode(34)
  assert.equal(w('C:' + BS + 'Users' + BS + 'kanna' + BS + 'sandbox'), '/c/Users/kanna/sandbox')
  assert.equal(w('C:/Users/kanna'), '/c/Users/kanna')
  assert.equal(w('E:' + BS + 'project' + BS + 'deepseek-harness'), '/e/project/deepseek-harness')
  assert.equal(w('see C:' + BS + 'Users' + BS + 'kanna, then stop'), 'see /c/Users/kanna, then stop')
  assert.equal(w('root (C:' + BS + 'Users' + BS + 'kanna) done'), 'root (/c/Users/kanna) done')
  assert.equal(w(q('C:' + BS + 'Program Files' + BS + 'Git')), q('/c/Program Files/Git'))
  assert.equal(w('https://x.dev/a and file://C:/x stay'), 'https://x.dev/a and file://C:/x stay')
  assert.equal(w('/c/already/posix stays'), '/c/already/posix stays')
  assert.equal(w('no paths here'), 'no paths here')
})

test('windowsToMsys keeps JSON-escaped Windows paths canonical (v0.26.0, issue #10)', async () => {
  const { _internal } = await import('../src/index.js')
  const w = _internal.windowsToMsys
  const BS = String.fromCharCode(92)
  const q = (s) => String.fromCharCode(34) + s + String.fromCharCode(34)
  // The host renders its sandbox:policy context line as
  // `JSON.stringify(policy.workspaceRoot)`, so the prompt carries DOUBLED
  // backslashes. A single-separator atom at the drive colon left the second
  // one in `rest` and the separator normalization promoted it to a leading
  // slash: "/d//dsh/工作".
  const escaped = 'D:' + BS + BS + 'dsh' + BS + BS + '工作'
  assert.equal(w(escaped), '/d/dsh/工作', 'the bare branch costs no extra slash')
  assert.equal(w(q(escaped)), q('/d/dsh/工作'), 'the quoted branch agrees')
  assert.equal(w(JSON.stringify('D:' + BS + 'dsh' + BS + '工作')), q('/d/dsh/工作'), 'exactly what JSON.stringify emits')
  assert.equal(w('D://dsh//工作'), '/d/dsh/工作', 'doubled forward slashes collapse the same way')
  assert.equal(w('C:' + BS + BS + 'Program Files' + BS + BS + 'Git'), '/c/Program Files/Git', 'spaced directories keep working')
  // Negative faces: single separators (the pre-existing behavior) stay
  // byte-for-byte, and non-drive forms are never touched.
  assert.equal(w('C:' + BS + 'Users' + BS + 'kanna'), '/c/Users/kanna')
  assert.equal(w(q('C:' + BS + 'Program Files' + BS + 'Git')), q('/c/Program Files/Git'))
  assert.equal(w('https://x.dev/a and file://C:/x stay'), 'https://x.dev/a and file://C:/x stay')
  assert.equal(w(BS + BS + 'server' + BS + 'share stays'), BS + BS + 'server' + BS + 'share stays', 'a UNC path has no drive colon')
  assert.equal(w('/d/dsh/工作 stays'), '/d/dsh/工作 stays')
})

test('rewriteResultPaths rewrites result metadata, never content', async () => {
  const { _internal } = await import('../src/index.js')
  const rr = _internal.rewriteResultPaths
  const BS = String.fromCharCode(92)
  const rd = rr('read', { path: 'C:' + BS + 'Users' + BS + 'x' + BS + 'f.txt', lines: [{ n: 1, text: 'see C:' + BS + 'Users in content' }] })
  assert.equal(rd.path, '/c/Users/x/f.txt')
  assert.equal(rd.lines[0].text, 'see C:' + BS + 'Users in content', 'file content is never rewritten')
  const gl = rr('glob', { paths: ['a' + BS + 'b' + BS + 'c.txt'] })
  assert.equal(gl.paths[0], 'a/b/c.txt')
  const gp = rr('grep', { matches: [{ path: 'd' + BS + 's' + BS + 'i.js', line: 'C:' + BS + 'x stays' }] })
  assert.equal(gp.matches[0].path, 'd/s/i.js')
  assert.equal(gp.matches[0].line, 'C:' + BS + 'x stays', 'match text is never rewritten')
  const bash = { stdout: 'x' }
  assert.equal(rr('bash', bash), bash, 'non-path tools pass through untouched')
  const already = { path: '/c/already.txt' }
  assert.equal(rr('read', already), already, 'an unchanged value returns the same reference')
  // v0.23.0 (issue #3): a whole-value field goes through pathEcho, so the
  // prose rewriter can no longer leave a spaced directory half-translated
  const spaced = rr('read', { path: 'C:' + BS + 'Users' + BS + 'u' + BS + 'my dir' + BS + 'f.txt' })
  assert.equal(spaced.path, '/c/Users/u/my dir/f.txt')
  assert.equal(rr('grep', { matches: [{ path: 'my dir' + BS + 's.js', line: 'x' }] }).matches[0].path, 'my dir/s.js')
})
test('manifest and package versions stay in sync', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const manifest = JSON.parse(readFileSync(new URL('../dsh.plugin.json', import.meta.url), 'utf8'))
  assert.equal(pkg.version, manifest.version, 'dsh.plugin.json must track package.json (npm version script)')
  assert.equal(manifest.id, 'dsh-external/dsh-gitbash-shell')
  assert.equal(pkg.engines.dsh, '>=0.2.2-rc.1')
  assert.equal(manifest.engines.dsh, pkg.engines.dsh)
  assert.equal(pkg.dsh.compatibility.dsh, pkg.engines.dsh)
  for (const host of ['0.2.2-rc.5', '0.3.0-rc.1', '0.3.0-rc.2', '0.4.0-alpha.1', '0.4.0-alpha.2']) assert.equal(pkg.dsh.compatibility.dshReleases[host], 'compatible')
  assert.equal(pkg.scripts.version !== undefined, true, 'the version script must exist so bumps stay in sync')
})

test('executor: Config fields ride schemastery volatile (dsh >=0.2.2-rc.1)', () => {
  // The base class declares its six inherited limits with .volatile() and
  // reads every one through .get(); our Config must match that contract or the
  // first shell call throws `config.timeoutMs.get is not a function` (#6).
  const baseLiveFields = ['cwd', 'timeoutMs', 'maxTimeoutMs', 'maxOutputBytes', 'maxSpillBytes', 'graceMs']

  const src = readFileSync('src/shell.js', 'utf8')
  const stripped = stripModule(src)
  const scope = new Function('DEFAULT_GIT_BASH', 'SandboxBashExecutor', 'z', 'process',
    stripped + '\nreturn { gitBashShellConfig, Config, GitBashSandboxExecutor }')
  class FakeBase {}

  /** A recording schemastery stand-in: volatile() is always available. */
  const recorder = () => {
    const nodes = []
    const node = () => {
      const n = { marked: 0 }
      n.default = () => n
      n.volatile = () => { n.marked += 1; return n }
      nodes.push(n)
      return n
    }
    const z = { string: node, number: node, array: node, object: (fields) => fields }
    return { z, nodes }
  }

  const rec = recorder()
  const liveFields = scope('C:/Program Files/Git/bin/bash.exe', FakeBase, rec.z, process).gitBashShellConfig(rec.z)
  assert.deepEqual(Object.keys(liveFields).sort(), [...baseLiveFields, 'bashPath'].sort(),
    'the executor Config must declare exactly the inherited fields plus bashPath')
  for (const key of baseLiveFields) {
    assert.equal(liveFields[key].marked, 1, key + ' must be marked volatile exactly once (issue #6)')
  }
  assert.equal(liveFields.bashPath.marked, 0, 'bashPath is our own knob and must stay a plain value')

  // The shipping Config comes from the host-aware resolver.
  assert.match(src, /await loadSchemastery\(\)/)
  assert.match(src, /export const Config = schema\.z \? gitBashShellConfig\(schema\.z\) : undefined/)
  assert.doesNotMatch(src, /^import .*'@deepseek-ai\/schemastery'/m, 'no static peer import may kill the whole row')
})
test('executor: Windows restricted and unresolved policies fail before any argv route', async () => {
  const src = readFileSync('src/shell.js', 'utf8')
  const stripped = stripModule(src)
  const scope = new Function('DEFAULT_GIT_BASH', 'resolveGitBashCached', 'effectiveConfiguredBashPath', 'settingsBashPath', 'bashResolutionReport', 'SandboxBashExecutor', 'z', 'process', stripped + '\nreturn { GitBashSandboxExecutor }')
  const EMPTY = { exitCode: 0, signal: null, stdout: {}, stderr: {} }
  class FakeBase {
    async execute(spec) { this.calls.push(['super.execute', spec]); return { via: 'super.execute', result: async () => EMPTY } }
    async executeArgv(spec, argv) { this.calls.push(['executeArgv', argv, spec]); return { started: true, result: async () => EMPTY } }
  }
  const chain = new Proxy(function () {}, { get: () => chain, apply: () => chain })
  const make = (platform) => {
    const mod = scope('C:/Program Files/Git/bin/bash.exe', resolveBashStub, effectiveBashStub, settingsBashStub, bashReportStub, FakeBase, chain, { platform })
    const ex = Object.create(mod.GitBashSandboxExecutor.prototype)
    ex.config = { bashPath: 'X:/git/bin/bash.exe' }
    ex.calls = []
    return ex
  }
  const refusal = error => error.code === 'SANDBOX_UNAVAILABLE' && /not started/.test(error.message)
  for (const mode of ['read-only', 'workspace-write', undefined, 'invalid-mode']) {
    const spec = { command: 'echo hi', ...(mode === undefined ? {} : { sandboxPolicy: { mode } }) }
    const ex = make('win32')
    ex.requireBashPath = () => { throw new Error('refused calls must not even resolve argv') }
    await assert.rejects(() => ex.execute(spec), refusal)
    assert.throws(() => ex.gitBashRoute(spec), refusal)
    assert.deepEqual(ex.calls, [], 'no inherited, fallback or explicit argv execution')
  }
  const exFull = make('win32')
  const full = { command: 'echo hi', sandboxPolicy: { mode: 'danger-full-access' } }
  const handle = await exFull.execute(full)
  assert.deepEqual(exFull.calls[0][1], ['X:/git/bin/bash.exe', '-c', 'echo hi'])
  assert.deepEqual((await handle.result()).sandbox, { mode: 'danger-full-access', denied: false })
  const legacy = make('win32')
  legacy.experimentalEnabled = () => false
  for (const mode of ['read-only', 'workspace-write']) {
    const spec = { command: 'echo hi', sandboxPolicy: { mode } }
    const facts = { mode, denied: false, enforcement: 'unconfined' }
    const unconfined = await legacy.execute(spec)
    assert.deepEqual((await unconfined.result()).sandbox, facts)
    assert.equal(legacy.calls.at(-1)[0], 'executeArgv', 'the opt-out uses the explicit Git Bash argv')
  }
  await legacy.execute({ command: 'echo hi' })
  assert.equal(legacy.calls.at(-1)[0], 'super.execute', 'unresolved opt-out keeps host delegation')
  legacy.experimentalEnabled = () => true
  await assert.rejects(() => legacy.execute({ command: 'echo hi', sandboxPolicy: { mode: 'read-only' } }), refusal)
  const linux = make('linux')
  await linux.execute({ command: 'echo hi', sandboxPolicy: { mode: 'read-only' } })
  const linuxUnresolved = make('linux')
  await linuxUnresolved.execute({ command: 'echo hi' })
  assert.deepEqual(linux.calls.map(call => call[0]), ['super.execute'])
  assert.deepEqual(linuxUnresolved.calls.map(call => call[0]), ['super.execute'])
})
test('executor: dsh >=0.2.2-rc.1 execute() keeps both Git Bash substitutions', async () => {
  // dsh >=0.2.2-rc.1 has no `run`/`start`: the runtime
  // calls `execute(spec): Promise<ShellExecution>` and background work is an
  // `onExpiry: 'none'` execution. Without an `execute` override the shipped
  // full-access branch spawns the bare `bash` name and a Windows confined call
  // goes back through the restricted-token runner MSYS2 cannot start under
  // (issue #1) — i.e. the plugin's whole reason to exist would be inert even
  // after the Config fix.
  const src = readFileSync('src/shell.js', 'utf8')
  const stripped = stripModule(src)
  const scope = new Function('DEFAULT_GIT_BASH', 'resolveGitBashCached', 'effectiveConfiguredBashPath', 'settingsBashPath', 'bashResolutionReport', 'SandboxBashExecutor', 'z', 'process', stripped + '\nreturn { GitBashSandboxExecutor }')
  const RESULT = { exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: 1000, stdout: { text: 'hi', truncated: false }, stderr: { text: '', truncated: false } }
  const chain = new Proxy(function () {}, { get: () => chain, apply: () => chain })

  /** The dsh >=0.2.2-rc.1 executor surface: execute/executeArgv, no run/start. */
  class NewBase {
    async execute(spec) { this.calls.push(['super.execute', spec]); return { via: 'super.execute', result: async () => RESULT } }
    async executeArgv(spec, argv, onStarted) {
      this.calls.push(['executeArgv', argv, spec])
      const ex = { status: 'running', result: async () => RESULT }
      if (onStarted !== undefined) onStarted(ex)
      return ex
    }
  }
  const build = (Base, platform) => {
    const mod = scope('C:/Program Files/Git/bin/bash.exe', resolveBashStub, effectiveBashStub, settingsBashStub, bashReportStub, Base, chain, { platform })
    const ex = Object.create(mod.GitBashSandboxExecutor.prototype)
    ex.config = { bashPath: 'X:/git/bin/bash.exe' }
    ex.calls = []
    return ex
  }
  const GIT_BASH_ARGV = ['X:/git/bin/bash.exe', '-c', 'echo hi']
  const full = { command: 'echo hi', sandboxPolicy: { mode: 'danger-full-access' } }
  const confined = { command: 'echo hi', sandboxPolicy: { mode: 'workspace-write' } }
  const kindOf = (ex, kind) => ex.calls.filter((c) => c[0] === kind)

  const logs = []
  const origLog = console.log
  console.log = (...a) => logs.push(a.join(' '))
  try {
    // Full access on Windows: our argv, labelled like the parent's branch.
    const fullEx = build(NewBase, 'win32')
    const fullHandle = await fullEx.execute(full)
    assert.equal(kindOf(fullEx, 'super.execute').length, 0, 'full access must not reach the bare-bash branch')
    const fullArgs = kindOf(fullEx, 'executeArgv')
    assert.equal(fullArgs.length, 1)
    assert.deepEqual(fullArgs[0][1], GIT_BASH_ARGV, 'the Git Bash argv replaces the shipped bare `bash`')
    assert.deepEqual((await fullHandle.result()).sandbox, { mode: 'danger-full-access', denied: false })

    // Windows restricted and missing policies are unavailable, not a licence
    // to route through the unconfined helper or another interpreter.
    for (const mode of ['read-only', 'workspace-write', undefined]) {
      const refused = build(NewBase, 'win32')
      refused.ctx = { sandbox: { confine: () => { throw new Error('unexpected confine') } } }
      await assert.rejects(() => refused.execute({ ...confined, sandboxPolicy: mode === undefined ? undefined : { mode } }),
        error => error.code === 'SANDBOX_UNAVAILABLE' && /not started/.test(error.message))
      assert.deepEqual(refused.calls, [], 'no base execute, argv helper or sandbox launch')
    }
    assert.equal(logs.length, 0, 'no announcement of a route that was not allowed to run')

    // Non-Windows confined: inherit the parent unchanged (its confine path
    // already runs Git Bash through the subclass override).
    const linuxEx = build(NewBase, 'linux')
    const linuxHandle = await linuxEx.execute(confined)
    assert.equal(kindOf(linuxEx, 'executeArgv').length, 0, 'the confined Linux path stays with the parent')
    assert.equal(kindOf(linuxEx, 'super.execute').length, 1)
    assert.equal(linuxHandle.via, 'super.execute')

    // The parity env is still merged into the spec the spawn sees.
    const parityEx = build(NewBase, 'win32')
    parityEx.ctx = { get: () => ({ describe: () => [{ ns: 'gitbash-shell', value: { posixPaths: true } }] }) }
    await parityEx.execute(full)
    assert.equal(kindOf(parityEx, 'executeArgv')[0][2].dshEnv.GIT_CONFIG_VALUE_0, 'input')

    // The result projection is memoized in place, like the parent's.
    const memoEx = build(NewBase, 'win32')
    const memoHandle = await memoEx.execute(full)
    assert.equal(memoHandle.result(), memoHandle.result(), 'one decorated promise per handle')

  } finally {
    console.log = origLog
  }
})

test('live settings readers use describe()/update() only (issue #6 follow-up)', async () => {
  // The settings service exposes describe()/update() and NO get(ns)
  // (packages/settings/settings/src/index.ts). A reader that still called
  // get(ns) silently degraded — the executor's Linux-parity env
  // (GIT_CONFIG_* autocrlf=input) and the better-sidebar terminal adoption
  // both stopped happening with no error.
  const src = readFileSync('src/shell.js', 'utf8')
  const stripped = stripModule(src)
  const scope = new Function('DEFAULT_GIT_BASH', 'resolveGitBashCached', 'effectiveConfiguredBashPath', 'settingsBashPath', 'bashResolutionReport', 'SandboxBashExecutor', 'z', 'process', stripped + '\nreturn { GitBashSandboxExecutor }')
  const chain = new Proxy(function () {}, { get: () => chain, apply: () => chain })
  const build = (settings) => {
    const ex = Object.create(scope('C:/Program Files/Git/bin/bash.exe', resolveBashStub, effectiveBashStub, settingsBashStub, bashReportStub, chain, chain, { platform: 'win32' }).GitBashSandboxExecutor.prototype)
    ex.config = { bashPath: 'X:/git/bin/bash.exe' }
    ex.ctx = settings === undefined ? {} : { get: (name) => (name === 'settings' ? settings : undefined) }
    return ex
  }
  const spec = () => ({ command: 'echo hi' })
  const gitConfig = (result) => result.dshEnv === undefined ? undefined : result.dshEnv.GIT_CONFIG_VALUE_0

  // The values live in the row Config's projected form.
  const rowSettings = build({ describe: () => [{ ns: 'locale', value: {} }, { ns: 'gitbash-shell', value: { posixPaths: true, gitAutocrlf: true } }], update: async () => {} })
  assert.equal(gitConfig(rowSettings.withParityEnv(spec())), 'input', 'the describe() read must find the row form')
  // Switch off, namespace missing, service missing: the spec is returned as-is.
  const off = build({ describe: () => [{ ns: 'gitbash-shell', value: { posixPaths: true, gitAutocrlf: false } }] })
  assert.equal(off.withParityEnv(spec()).dshEnv, undefined, 'gitAutocrlf:false disables the parity env')
  assert.equal(build({ describe: () => [] }).withParityEnv(spec()).dshEnv, undefined)
  assert.equal(build(undefined).withParityEnv(spec()).dshEnv, undefined)
  // A describe() that throws must degrade, not break the spawn.
  assert.equal(build({ describe: () => { throw new Error('boom') } }).withParityEnv(spec()).dshEnv, undefined)

  // The better-sidebar adoption read goes through describe() as well.
  const { _internal } = await import('../src/index.js')
  const adopt = async (settings) => {
    const updates = []
    const ctx = {
      get: (name) => (name === 'settings' ? { ...settings, update: async (ns, patch) => { updates.push([ns, patch]) } } : undefined),
      effect: (fn) => { fn(); return () => {} },
    }
    _internal.adoptSidebarShell(ctx, 'X:/git/bin/bash.exe', () => true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    return updates
  }
  const adopted = await adopt({ describe: () => [{ ns: 'better-sidebar', value: { terminalShell: '' } }] })
  assert.deepEqual(adopted, [['better-sidebar', { terminalShell: 'X:/git/bin/bash.exe' }]],
    'the adoption must still find the sidebar row through describe()')
  // Already adopted: nothing to write.
  const settled = await adopt({ describe: () => [{ ns: 'better-sidebar', value: { terminalShell: 'X:/git/bin/bash.exe' } }] })
  assert.deepEqual(settled, [], 'an already-adopted sidebar is left alone')
  // better-sidebar 0.32 removed terminalShell from the row schema (issue #47).
  // The host must probe the schema and stop, not write into a field the loader
  // will reject on every boot.
  const retired = await adopt({ describe: () => [{ ns: 'better-sidebar', schema: { dict: {} }, value: { terminalShell: '' } }] })
  assert.deepEqual(retired, [], 'a row without the terminalShell schema field is not written')
})

test('the bash init script rides BASH_ENV (issue #37, v0.45.0)', () => {
  const host = hostWiring()
  const shell = readFileSync(new URL('../src/shell.js', import.meta.url), 'utf8')
  const client = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  // The row Config exposes the setting: live, default '' = never set.
  assert.match(host, /initScript: Schema\.string\(\)\.default\(''\)\.volatile\(\)/)
  // The hook is bash's own BASH_ENV, never a login shell: `-l` would cd $HOME,
  // reorder PATH and mix profile output into stdout (the issue #37 answer).
  assert.match(shell, /BASH_ENV: configured/)
  assert.doesNotMatch(shell, /'(?:-l|-lc|--login)'/, 'no login-shell argv anywhere')
  // The single execution entry point merges it.
  assert.equal((shell.match(/withInitScript\(this\.withParityEnv\(spec\)\)/g) || []).length, 1,
    'execute must merge the init script')

  const stripped = stripModule(shell)
  const scope = new Function('DEFAULT_GIT_BASH', 'resolveGitBashCached', 'effectiveConfiguredBashPath', 'settingsBashPath', 'bashResolutionReport', 'SandboxBashExecutor', 'z', 'process', 'homedir', 'join',
    stripped + '\nreturn { GitBashSandboxExecutor, expandHomePath }')
  const chain = new Proxy(function () {}, { get: () => chain, apply: () => chain })
  const mod = scope('C:/Program Files/Git/bin/bash.exe', resolveBashStub, effectiveBashStub, settingsBashStub, bashReportStub, chain, chain, { platform: 'win32' }, () => '/home/kanna', (...parts) => parts.join('/'))
  const build = (settings) => {
    const ex = Object.create(mod.GitBashSandboxExecutor.prototype)
    ex.config = { bashPath: 'X:/git/bin/bash.exe' }
    ex.ctx = settings === undefined ? {} : { get: (name) => (name === 'settings' ? settings : undefined) }
    return ex
  }
  const row = (value) => ({ describe: () => [{ ns: 'gitbash-shell', value }] })
  const spec = () => ({ command: 'echo hi' })

  // Unset = byte-identical spec: this setting cannot change existing behavior.
  assert.equal(build(row({})).withInitScript(spec()).dshEnv, undefined)
  assert.equal(build(row({ initScript: '' })).withInitScript(spec()).dshEnv, undefined)
  assert.equal(build(undefined).withInitScript(spec()).dshEnv, undefined)
  // Set: exported as BASH_ENV on the trusted env layer.
  assert.equal(build(row({ initScript: 'C:/Users/kanna/.dsh/bash-env.sh' })).withInitScript(spec()).dshEnv.BASH_ENV,
    'C:/Users/kanna/.dsh/bash-env.sh')
  // ~ expands against the home directory; pasted quotes are trimmed.
  assert.equal(mod.expandHomePath('~/.dsh/bash-env.sh'), '/home/kanna/.dsh/bash-env.sh')
  assert.equal(mod.expandHomePath('"C:/Users/kanna/env.sh"'), 'C:/Users/kanna/env.sh')
  assert.equal(build(row({ initScript: '~/env.sh' })).withInitScript(spec()).dshEnv.BASH_ENV, '/home/kanna/env.sh')
  // It composes with the Linux-parity env instead of replacing it.
  const both = build(row({ posixPaths: true, gitAutocrlf: true, initScript: 'C:/env.sh' }))
  const merged = both.withInitScript(both.withParityEnv(spec())).dshEnv
  assert.equal(merged.BASH_ENV, 'C:/env.sh')
  assert.equal(merged.GIT_CONFIG_VALUE_0, 'input')
  // A describe() that throws degrades to "unset" — the command still runs.
  assert.equal(build({ describe: () => { throw new Error('boom') } }).withInitScript(spec()).dshEnv, undefined)
  // The settings card renders the field and writes the row key.
  assert.match(client, /t\("init\.label"\)/)
  assert.match(client, /writeField\("initScript", initDraft\.trim\(\)\)/)
})

test('Legacy run_code program literals ride the same MSYS mount table (v0.20.0)', async () => {
  const { _internal } = await import('../src/index.js')
  const { rewriteCodePaths, scanCodeLiterals } = _internal
  const env = { tmpDir: 'C:/Temp', home: 'C:/Users/kanna', gitRoot: 'C:/Program Files/Git' }
  // What the model writes stays what it means: the literal becomes the path a
  // native Node process can actually open.
  assert.equal(rewriteCodePaths("fs.readFileSync('/c/Users/kanna/x.txt')", env), "fs.readFileSync('C:/Users/kanna/x.txt')")
  assert.equal(rewriteCodePaths('const p = "/tmp/a.txt"', env), 'const p = "C:/Temp/a.txt"')
  assert.equal(rewriteCodePaths('x = `/c/Users/a/b`', env), 'x = `C:/Users/a/b`')
  assert.equal(rewriteCodePaths("const u = '/usr/bin/env'", env), "const u = 'C:/Program Files/Git/usr/bin/env'")
  assert.equal(rewriteCodePaths("const h = '~/notes.md'", env), "const h = 'C:/Users/kanna/notes.md'")
  // The NUL device lands as SOURCE text: it must cook back to the device path.
  const devSource = rewriteCodePaths("const dev = '/dev/null'", env)
  const devLiteral = devSource.slice(devSource.indexOf("'"), devSource.lastIndexOf("'") + 1)
  assert.equal(eval(devLiteral), '\\\\' + '.' + '\\' + 'NUL', 'escaped for the literal it is written into')
  // Anything that is not a path literal is left exactly as written.
  const untouched = [
    "// comment '/c/Users/meh'",
    "/* block '/c/Users/meh' */",
    "const url = 'http://x/c/y'",
    "const dollar = '$HOME/c/x'",
    "const win = 'C:/Users/kanna/ok'",
    "const rel = 'src/foo/bar'",
    'const tpl = `/c/${name}/x`',
    "const esc = '/c/Users/a\\\\nb'",
    "const quoted = \"see '/c/Users/kanna/inside'\"",
  ]
  for (const code of untouched) assert.equal(rewriteCodePaths(code, env), code, 'must stay verbatim: ' + code)
  // A program the scanner cannot walk is left WHOLE: never half-rewritten.
  const broken = "const a = '/c/Users/kanna/ok'\nconst b = '/c/Users/unterminated"
  assert.equal(scanCodeLiterals(broken), null)
  assert.equal(rewriteCodePaths(broken, env), broken)
  // Quotes inside a regex literal, and a division, must not desync the scan.
  assert.equal(rewriteCodePaths("const re = /['\"]/ ; const s = '/c/Users/kanna/y'", env), "const re = /['\"]/ ; const s = 'C:/Users/kanna/y'")
  assert.equal(rewriteCodePaths('const d = a / b; const s = "/c/Users/kanna/w"', env), 'const d = a / b; const s = "C:/Users/kanna/w"')
  // Drive roots are the base layer (no env needed); mounts need real facts and
  // are never invented.
  assert.equal(rewriteCodePaths("x = '/e/project/x'", null), "x = 'E:/project/x'")
  assert.equal(rewriteCodePaths("x = '/tmp/x'", null), "x = '/tmp/x'")
})

test('run_code defaults to Strict and the base path directive stays independent of PTC', async () => {
  const { POSIX_DIRECTIVE_TEXT, POSIX_DIRECTIVE_TEXT_STRICT, runCodeHintFor, translateDispatch } = await import('../src/path-dialect.js')
  const { listedTools } = await import('../src/tool-face.js')
  for (const text of [POSIX_DIRECTIVE_TEXT, POSIX_DIRECTIVE_TEXT_STRICT]) assert.doesNotMatch(text, /run_code/)
  const scope = {}
  for (const method of ['getAll', 'definitions']) {
    const offered = listedTools({ [method](request) { assert.equal(request, scope); return [{ name: 'run_code' }] } }, scope)
    assert.match(runCodeHintFor(offered, undefined, 'typescript'), /rewriting is OFF/)
    assert.match(runCodeHintFor(offered, true, 'typescript'), /best-effort/)
    for (const language of [undefined, 'unknown', 'python']) assert.equal(runCodeHintFor(offered, true, language), '')
  }
  const args = Object.freeze({ code: 'const a = "/c/中文 #1"; const b = "/dev/null"; const c = `/c/${name}`;' })
  const dispatch = { name: 'run_code', arguments: args }
  for (const mode of [undefined, 'smart', 'unknown', 'strict']) {
    assert.equal(translateDispatch(dispatch, { codePaths: true, programPathMode: mode }, null, 'typescript'), args)
  }
  for (const language of [undefined, 'unknown', 'python']) {
    assert.equal(translateDispatch(dispatch, { programTemp: true, programPathMode: 'legacy' }, { tmpDir: 'D:/Temp' }, language), args)
  }
})

test('the run_code sentence is injected only where the tool exists (v0.20.1)', async () => {
  const { runCodeHintFor } = await import('../src/index.js')
  assert.equal(runCodeHintFor(undefined), '', 'no tool list → nothing to say')
  assert.equal(runCodeHintFor([]), '')
  assert.equal(runCodeHintFor([{ name: 'bash' }, { name: 'read' }, { name: 'present' }]), '', 'a mode without run_code stays quiet')
  const hint = runCodeHintFor([{ name: 'bash' }, { name: 'run_code' }], true, 'typescript')
  assert.match(hint, /run_code program/, 'a mode WITH run_code gets the sentence')
  assert.match(hint, /translated/, 'and it says what the layer does')
  assert.equal(runCodeHintFor([{ name: 'run_code' }, { name: 'run_code' }], true, 'typescript'), hint, 'idempotent, one sentence')
})

test('run_code gets TEMP/TMP only — never a fake HOME or PATH (v0.21.0)', async () => {
  const { programPrelude } = await import('../src/index.js')
  assert.equal(programPrelude(null), '', 'no temp fact → no prelude at all')
  assert.equal(programPrelude({}), '')
  const prelude = programPrelude({ tmpDir: 'C:/Users/kanna/AppData/Local/Temp' })
  const seed = new Function('process', prelude)
  const fallback = 'C:/Users/kanna/AppData/Local/Temp'
  for (const [before, after] of [
    [{}, { TEMP: fallback, TMP: fallback }],
    [{ TEMP: 'D:/One' }, { TEMP: 'D:/One', TMP: 'D:/One' }],
    [{ TMP: 'D:/Two' }, { TEMP: 'D:/Two', TMP: 'D:/Two' }],
    [{ TEMP: '', TMP: 'D:/Two' }, { TEMP: '', TMP: 'D:/Two' }],
    [{ TEMP: 'D:/One', TMP: 'D:/Two', HOME: 'H', PATH: 'P' }, { TEMP: 'D:/One', TMP: 'D:/Two', HOME: 'H', PATH: 'P' }],
  ]) {
    const env = { ...before }
    seed({ env })
    seed({ env })
    assert.deepEqual(env, after)
  }
  assert.doesNotThrow(() => seed({ env: Object.freeze({}) }))
  assert.doesNotMatch(prelude, /HOME|PATH|USERPROFILE/, 'HOME/PATH stay untouched: seeding them would diverge from macOS')
  assert.ok(prelude.endsWith('\n'), 'the prelude is exactly one line')
  assert.equal(prelude.split('\n').length, 2, 'one line plus the terminator')
})

test('the model git gets Linux line endings from the executor (v0.21.1)', () => {
  const host = hostWiring()
  const shell = readFileSync(new URL('../src/shell.js', import.meta.url), 'utf8')
  assert.match(host, /gitAutocrlf: Schema\.boolean\(\)\.default\(true\)\.volatile\(\)/)
  // the injection lives where the child env is actually built
  assert.match(shell, /withParityEnv\(spec\)/)
  assert.match(shell, /GIT_CONFIG_COUNT: '2'/)
  assert.match(shell, /GIT_CONFIG_KEY_0: 'core\.autocrlf'/)
  assert.match(shell, /GIT_CONFIG_VALUE_0: 'input'/, 'input (not false): a CRLF worktree must read as CLEAN, not as whole-file churn')
  assert.match(shell, /GIT_CONFIG_KEY_1: 'core\.eol'/)
  assert.match(shell, /GIT_CONFIG_VALUE_1: 'lf'/)
  assert.match(shell, /value\.gitAutocrlf === false/, 'the switch must be able to turn it off')
  assert.match(shell, /dshEnv/, 'the facts ride the trusted dshEnv layer')
  // and nothing anywhere writes the user's global git config
  assert.doesNotMatch(shell, /GIT_CONFIG_VALUE_0: 'false'/, 'false showed every line of a CRLF worktree as modified (v0.22.0 evidence)')
  assert.doesNotMatch(host, /'--global'/)
  assert.doesNotMatch(shell, /'--global'/)
})

test('a failing run_code program reports paths in the MSYS dialect (v0.21.0)', async () => {
  const text = hostWiring()
  assert.match(text, /if \(exec\.name === 'run_code'\) \{/, 'run_code must ride the error-dialect branch')
  assert.match(text, /rewriteErrorContent\(result\.content, \{ nulHint: false, env \}\)/, 'paths only — the /dev/null hint is for file tools')
  const { rewriteErrorContent } = await import('../src/index.js')
  const err = rewriteErrorContent([{ type: 'text', text: "ENOENT: no such file or directory, open 'C:\\Users\\kanna\\x.txt'" }], { nulHint: false })
  assert.match(err[0].text, /\/c\/Users\/kanna\/x\.txt/, 'the Windows path comes back as an MSYS path')
  assert.match(err[0].text, /ENOENT: no such file or directory/, 'the diagnostic itself stays verbatim')
  assert.equal(err.length, 1, 'no guidance block is appended for a program error')
})

test('a failure speaks one dialect on BOTH faces (v0.22.0)', async () => {
  const { _internal } = await import('../src/index.js')
  const { rewriteErrorMessage, rewriteFailureMessage, rewriteErrorContent, msysEcho } = _internal
  const BS = String.fromCharCode(92)
  const Q = String.fromCharCode(34)
  const env = { tmpDir: 'C:/Users/u/AppData/Local/Temp', home: 'C:/Users/u', gitRoot: 'C:/Program Files/Git' }
  const raw = 'cannot read ' + Q + 'C:' + BS + 'Users' + BS + 'u' + BS + 'x.txt' + Q + ': not found'
  const posix = 'cannot read ' + Q + '/c/Users/u/x.txt' + Q + ': not found'
  // the message face: drive paths become MSYS, every diagnostic byte stays
  assert.equal(rewriteErrorMessage(raw), posix)
  assert.equal(rewriteErrorMessage(raw, { env }), posix)
  // and the /tmp mount echoes exactly like a successful result does
  const tmpMsg = 'ENOENT: no such file or directory, open ' + Q + env.tmpDir + '/x.txt' + Q
  assert.equal(rewriteErrorMessage(tmpMsg, { env }), 'ENOENT: no such file or directory, open ' + Q + '/tmp/x.txt' + Q)
  assert.equal(rewriteErrorMessage(tmpMsg), 'ENOENT: no such file or directory, open ' + Q + '/c/Users/u/AppData/Local/Temp/x.txt' + Q, 'no mount facts: the drive root still translates, the mount does not')
  assert.equal(rewriteErrorMessage('boom: no such file'), 'boom: no such file', 'nothing to translate → the same value')
  assert.equal(rewriteErrorMessage(''), '')
  assert.equal(rewriteErrorMessage(undefined), undefined)
  assert.equal(msysEcho(null), null, 'non-strings pass straight through')
  // the result owns the message: patched in place, identity preserved
  const result = { isError: true, error: { message: raw, info: { name: 'FsError', code: 'FS_NOT_FOUND' } } }
  assert.equal(rewriteFailureMessage(result, env), true)
  assert.equal(result.error.message, posix)
  assert.equal(result.error.info.code, 'FS_NOT_FOUND', 'the structured identity survives — this is why it is not a block decision')
  assert.equal(rewriteFailureMessage(result, env), false, 'idempotent: nothing left to rewrite')
  // someone else frozen result must not throw
  const frozen = Object.freeze({ isError: true, error: Object.freeze({ message: raw }) })
  assert.equal(rewriteFailureMessage(frozen, env), false)
  assert.equal(frozen.error.message, raw, 'a frozen error keeps the host form; the content face still carries the dialect')
  assert.equal(rewriteFailureMessage(undefined, env), false)
  assert.equal(rewriteFailureMessage({ isError: true }, env), false)
  // both faces come out of ONE helper, so they cannot disagree
  const blocks = rewriteErrorContent([{ type: 'text', text: raw }], { env })
  assert.equal(blocks[0].text, posix)
})

test('the post-execute branch patches both faces, and never forges a block (v0.22.0)', () => {
  const text = hostWiring()
  assert.match(text, /rewriteFailureMessage\(result, env\)/, 'the message face rides the same branch as the content face')
  assert.equal((text.match(/\n\s+rewriteFailureMessage\(result, env\)/g) ?? []).length, 2, 'run_code AND the file tools')
  assert.match(text, /rewriteErrorContent\(result\.content, \{ nulHint: false, env \}\)/, 'run_code still gets paths only')
  assert.doesNotMatch(text, /kind: 'block'/, 'a block decision rebuilds the error as a bare message and drops its identity')
})

test('glob patterns may open with a tilde (v0.22.0)', async () => {
  const { _internal } = await import('../src/index.js')
  const env = { tmpDir: 'C:/Users/u/AppData/Local/Temp', home: 'C:/Users/u', gitRoot: 'C:/Program Files/Git' }
  const tg = _internal.translateGlobArguments
  assert.deepEqual(tg({ pattern: '~/sandbox/*.md' }, env), { pattern: '*.md', path: 'C:/Users/u/sandbox' })
  assert.deepEqual(tg({ pattern: '~' }, env), { pattern: 'u', path: 'C:/Users' }, 'bare ~ is the home directory itself')
  const named = { pattern: '~other/x/*.md' }
  assert.equal(tg(named, env), named, '~user has no fact behind it → untouched, same reference')
  const noEnv = { pattern: '~/x/*.md' }
  assert.equal(tg(noEnv, undefined), noEnv, 'no mount facts → no expansion')
  const rel = { pattern: 'sub/*.md' }
  assert.equal(tg(rel, env), rel, 'relative patterns still return the same reference')
})

test('a whole-value path never goes through the prose rewriter (v0.23.0, issue #3)', async () => {
  const { _internal } = await import('../src/index.js')
  const BS = String.fromCharCode(92)
  const SL = String.fromCharCode(47)
  const d = _internal.driveToMsys
  const p = _internal.pathEcho
  assert.equal(d('C:' + BS + 'my dir' + BS + 'f.txt'), SL + 'c/my dir/f.txt', 'a spaced directory no longer leaks a backslash')
  assert.equal(d('C:/my dir/f.txt'), SL + 'c/my dir/f.txt')
  assert.equal(d('my dir' + BS + 'f.txt'), 'my dir/f.txt', 'relative values only normalize')
  assert.equal(d(SL + 'c/already/posix'), SL + 'c/already/posix', 'an MSYS path passes through')
  assert.equal(d('C:relative'), 'C:relative', 'a drive-relative path is not a root')
  assert.equal(d(''), '')
  assert.equal(d(undefined), undefined)
  assert.equal(p('C:' + BS + 'Users' + BS + 'u' + BS + 'Temp dir' + BS + 'x', { tmpDir: 'C:/Users/u/Temp dir' }), SL + 'tmp/x', 'the /tmp mount survives a spaced TEMP root')
  const rr = _internal.rewriteResultPaths
  assert.equal(rr('read', { path: 'C:' + BS + 'Users' + BS + 'u' + BS + 'my dir' + BS + 'f.txt' }).path, SL + 'c/Users/u/my dir/f.txt')
  assert.equal(rr('glob', { paths: ['C:' + BS + 'a b' + BS + 'c.txt'] }).paths[0], SL + 'c/a b/c.txt')
})

test('prose rewriting crosses a space only into a path token (v0.23.0)', async () => {
  const { _internal } = await import('../src/index.js')
  const BS = String.fromCharCode(92)
  const w = _internal.windowsToMsys
  assert.equal(w('C:' + BS + 'Program Files' + BS + 'Git' + BS + 'bin' + BS + 'bash.exe'), '/c/Program Files/Git/bin/bash.exe', 'a spaced program-files path comes back whole')
  assert.equal(w('see C:' + BS + 'Users' + BS + 'kanna for details'), 'see /c/Users/kanna for details', 'prose after a path is not swallowed')
  assert.equal(w('https://x.dev/a and file://C:/x stay'), 'https://x.dev/a and file://C:/x stay')
  assert.equal(w('no paths here'), 'no paths here')
})

test('the success echo rides tools/execute, so no decision can collide (v0.23.0, issue #2)', () => {
  const text = hostWiring()
  assert.match(text, /return next\(\)\.then\(\(result\) => \{/, 'the around-dispatch wrapper authors the result')
  assert.match(text, /rewriteResultPaths\(exec && exec\.name, result\.value, echoEnv\)/)
  assert.doesNotMatch(text, /value: patch/, 'the old post-execute value projection is gone')
  assert.doesNotMatch(text, /next\(\)\.catch/, 'a rejecting dispatch must still propagate')
  const from = text.indexOf('failure dialect on tools/post-execute')
  const post = text.slice(from, text.indexOf('tools/post-execute wiring failed', from))
  assert.doesNotMatch(post, /rewriteResultPaths/, 'the decision waterfall no longer authors a value')
  assert.doesNotMatch(post, /value:/, 'a decision here carries content only')
})

// ── dsh >=0.2.2-rc.1 declarative era ────────────────────────────────────────

test('compositions: full variants mirror the current host row split', async () => {
  const { pluginsFor, minimalPluginsFor, PRESET_META } = await import('../src/compositions.js')
  const row = (rows, id) => rows.find((r) => r.id === id)
  for (const kind of ['standard', 'cordis']) {
    // Every variant gates the manager on the live profile context (absent in
    // this fixture → off).
    const rows = pluginsFor({ kind, skillsDir: '/s' })
    const delegation = row(rows, 'delegation').config
    assert.notEqual(row(delegation, 'workflow-ptc').disabled, true)
    assert.notEqual(row(delegation, 'tool-workflow').disabled, true)
    assert.deepEqual(row(delegation, 'tool-subagent-control').config, { interrupt: false }, kind + ': alpha.3 always ships interrupt:false')
    // ralph is RETIRED: the official presets dropped the three disabled
    // placeholder rows (codex / claude-code / ralph); the codex/claude-code
    // providers moved to on-demand bundles.
    assert.equal(row(delegation, 'tool-ralph'), undefined)
    assert.equal(row(rows, 'tool-bash').disabled, process.platform === 'win32' ? true : undefined)
    assert.equal(row(rows, 'tool-pwsh').disabled, process.platform === 'win32' ? undefined : true)
    assert.equal(row(rows, 'tool-plugin-manager').disabled, true, 'no profile context in this fixture -> manager off')
    // alpha.3 keeps tool-cordis on standard as well; both full variants carry
    // the authoring skills directory.
    assert.equal(row(rows, 'tool-cordis').name, '@deepseek-ai/dsh-tool-cordis', kind)
    assert.deepEqual(row(rows, 'skill-filesystem').config.customSkillDirs, ['/s'], kind)
    if (kind === 'cordis') {
      assert.deepEqual(row(rows, 'tool-skill').config, { excludedSkills: ['official-plugins', 'personalized-pages'] })
    }
  }
  const ptc = pluginsFor({ kind: 'ptc', skillsDir: '/s' })
  const delegation = row(ptc, 'delegation').config
  assert.equal(row(delegation, 'workflow-ptc').disabled, true)
  assert.equal(row(delegation, 'tool-workflow').disabled, true)
  assert.deepEqual(row(delegation, 'tool-subagent-control').config, { interrupt: false })
  assert.deepEqual(row(ptc, 'tool-registry-ptc'), { id: 'tool-registry-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' })
  assert.equal(row(ptc, 'tool-cordis'), undefined)
  assert.deepEqual(row(ptc, 'skill-filesystem').config.customSkillDirs, ['/s'])
  const cordis = pluginsFor({ kind: 'cordis', skillsDir: '/s' })
  assert.equal(row(cordis, 'tool-cordis').name, '@deepseek-ai/dsh-tool-cordis')
  assert.deepEqual(row(cordis, 'skill-filesystem').config.customSkillDirs, ['/s'])
  // minimal: single-tool, bash rows pinned on, pwsh off
  const minimal = minimalPluginsFor()
  assert.equal(minimal.length, 2)
  const shell = minimal.find((r) => r.id === 'persistent-shell').config
  assert.equal(row(shell, 'persistent-bash').disabled, false)
  assert.equal(row(shell, 'persistent-pwsh').disabled, true)
  for (const id of ['standard-gitbash', 'code-gitbash', 'minimal-gitbash', 'cordis-gitbash']) {
    assert.ok(PRESET_META[id], id)
    assert.equal(typeof PRESET_META[id].name, 'string')
  }
})

test('compositions: optional host rows ride the probe, never the default', async () => {
  const { pluginsFor, minimalPluginsFor } = await import('../src/compositions.js')
  const row = (rows, id) => rows.find((r) => r.id === id)
  const ids = (rows) => rows.map((r) => r.id)
  // No host shape produces a subagent toolFilter any more: dsh 0.2.1-alpha.3
  // removed the schedule_* deny (reminders reach subagents again).
  for (const kind of ['standard', 'ptc', 'cordis']) {
    const rows = pluginsFor({ kind, skillsDir: undefined, hostExtras: { timeContext: true, toolSchedule: true, pluginMarket: true, compaction: true } })
    const delegation = row(rows, 'delegation').config
    assert.equal(row(delegation, 'tool-subagent').config.toolFilter, undefined, kind)
    assert.equal(row(delegation, 'tool-subagent-fork').config.toolFilter, undefined, kind)
  }
  // Without the probes none of the optional rows is emitted.
  for (const kind of ['standard', 'ptc', 'cordis']) {
    const rows = pluginsFor({ kind, skillsDir: undefined })
    assert.ok(!ids(rows).includes('time-context') && !ids(rows).includes('tool-schedule') && !ids(rows).includes('tool-plugin-market'), kind)
    // No live profile context in this fixture: rc.1 gates the manager off
    // everywhere (cordis included).
    assert.equal(row(rows, 'tool-plugin-manager').disabled, true, kind + ': manager needs profileContext')
  }
  // Probe on: rows in their official slots.
  const on = pluginsFor({ kind: 'standard', skillsDir: undefined, hostExtras: { timeContext: true, toolSchedule: true, pluginMarket: true } })
  assert.equal(ids(on).indexOf('time-context'), ids(on).indexOf('agent-instructions') + 1)
  assert.equal(ids(on).indexOf('tool-schedule'), ids(on).indexOf('tool-jobs') + 1)
  assert.equal(ids(on).indexOf('tool-plugin-market'), ids(on).indexOf('tool-plugin-manager') + 1)
  assert.equal(row(on, 'tool-plugin-market').disabled, true)
  const onCordis = pluginsFor({ kind: 'cordis', skillsDir: '/s', hostExtras: { timeContext: true, toolSchedule: true, pluginMarket: true, profileContext: true } })
  assert.equal(row(onCordis, 'tool-plugin-market').disabled, undefined, 'cordis keeps the market row on with a live profile context')
  // half-probe: plugin-market off keeps the row away
  const half = pluginsFor({ kind: 'cordis', skillsDir: '/s', hostExtras: { timeContext: true } })
  assert.ok(ids(half).includes('time-context') && !ids(half).includes('tool-plugin-market'))
  // minimal: the compaction probe adds the rc.1 rows ahead of the terminal
  // (tool-fs image-read-only + the pruner-less compaction group)
  const base = minimalPluginsFor()
  assert.equal(base.length, 2)
  const onMinimal = minimalPluginsFor({ hostExtras: { compaction: true } })
  assert.equal(onMinimal.length, 4)
  assert.equal(ids(onMinimal).indexOf('tool-fs'), ids(onMinimal).indexOf('persona') + 1)
  assert.deepEqual(row(onMinimal, 'tool-fs').config, { read: false, readImage: true, write: false, edit: false })
  const group = row(onMinimal, 'compaction')
  assert.deepEqual(group.isolate, { compaction: true })
  assert.equal(row(group.config, 'command-compact').name, '@deepseek-ai/dsh-command-compact')
  assert.equal(group.config.some((r) => r.id === 'tool-result-pruner'), false, 'the minimal group carries NO pruner')
  assert.equal(base.some((r) => r.id === 'tool-schedule' || r.id === 'time-context'), false)
})
test('compositions: current document, skills, and subagent rows match the official patches', async () => {
  const { pluginsFor } = await import('../src/compositions.js')
  const row = (rows, id) => rows.find((r) => r.id === id)
  const ids = (rows) => rows.map((r) => r.id)
  const control = (rows) => row(row(rows, 'delegation').config, 'tool-subagent-control')
  // alpha.3: the office probe only adds tool-document; interrupt:false is the
  // unconditional row dialect in every full-tool preset.
  for (const kind of ['standard', 'ptc']) {
    const rows = pluginsFor({ kind, skillsDir: '/skills', hostExtras: { office: true } })
    assert.deepEqual(control(rows).config, { interrupt: false }, kind)
    assert.equal(ids(rows).indexOf('tool-document'), ids(rows).indexOf('present') + 1, kind)
    assert.deepEqual(row(rows, 'tool-document'), { id: 'tool-document', name: '@deepseek-ai/dsh-tool-document' }, kind)
    assert.deepEqual(row(rows, 'skill-filesystem').config, { customSkillDirs: ['/skills'] }, kind + ': both standard and ptc carry the authoring skills dir')
  }
  // ptc has no tool-cordis; the full standard variant does.
  assert.equal(ids(pluginsFor({ kind: 'ptc', skillsDir: '/skills' })).includes('tool-cordis'), false)
  assert.equal(row(pluginsFor({ kind: 'standard', skillsDir: '/skills' }), 'tool-cordis').name, '@deepseek-ai/dsh-tool-cordis')
  // cordis mirrors the official cordis patch: tool-cordis BEFORE the skills
  // pair, the excludedSkills filter, interrupt:false, NO tool-document.
  const cordis = pluginsFor({ kind: 'cordis', skillsDir: '/skills', hostExtras: { office: true } })
  assert.deepEqual(control(cordis).config, { interrupt: false })
  assert.equal(ids(cordis).includes('tool-document'), false)
  assert.ok(ids(cordis).indexOf('tool-cordis') < ids(cordis).indexOf('skill-filesystem'))
  assert.deepEqual(row(cordis, 'tool-skill').config, { excludedSkills: ['official-plugins', 'personalized-pages'] })
  // The interrupt key does not depend on the office probe.
  const legacy = pluginsFor({ kind: 'standard', skillsDir: '/skills' })
  assert.deepEqual(control(legacy).config, { interrupt: false })
  assert.equal(ids(legacy).includes('tool-document'), false)
})

test('compositions: current registry shape and profile-context gates', async () => {
  const { pluginsFor } = await import('../src/compositions.js')
  const row = (rows, id) => rows.find((r) => r.id === id)
  const ids = (rows) => rows.map((r) => r.id)
  // alpha.3 registry architecture: list_agents folded into the control row, the
  // subagent config uses modelSelection/modelDiscovery, and PTC mounts the
  // explicit executor row instead of the retired presentation selector.
  const ptc = pluginsFor({ kind: 'ptc', skillsDir: undefined, hostExtras: { profileContext: true } })
  const delegation = row(ptc, 'delegation').config
  assert.equal(ids(delegation).includes('tool-subagent-list-agents'), false, 'no separate list-agents row')
  assert.deepEqual(row(delegation, 'tool-subagent').config, { provider: 'spawn', toolName: 'subagent', modelSelection: true, modelDiscovery: true })
  assert.equal(row(delegation, 'tool-subagent').config.modelSelectionSettings, undefined)
  assert.equal(row(delegation, 'tool-subagent').config.backgroundMode, undefined)
  assert.equal(row(ptc, 'tool-presentation'), undefined)
  assert.deepEqual(row(ptc, 'tool-registry-ptc'), { id: 'tool-registry-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' })

  // alpha.3 manager/market: EVERY full-tool preset gates the manager on the
  // live profile context; the market is cordis-only (standard/ptc keep it off).
  for (const kind of ['standard', 'ptc', 'cordis']) {
    const withProfile = pluginsFor({ kind, skillsDir: '/s', hostExtras: { profileContext: true, pluginMarket: true } })
    const marketOn = kind === 'cordis'
    assert.equal(row(withProfile, 'tool-plugin-manager').disabled, undefined, kind + ': manager follows the live profile context')
    assert.equal(row(withProfile, 'tool-plugin-market').disabled, marketOn ? undefined : true, kind)
    assert.equal(row(withProfile, 'tool-fs').config, undefined, kind + ' follows the alpha.3 apply_patch default (on)')
    const without = pluginsFor({ kind, skillsDir: '/s', hostExtras: { profileContext: false, pluginMarket: true } })
    assert.equal(row(without, 'tool-plugin-manager').disabled, true, kind)
    assert.equal(row(without, 'tool-plugin-market').disabled, true, kind)
  }
})
test('compositions: the 0.2.2-rc.5 row dialect follows the probed host generation', async () => {
  const { pluginsFor } = await import('../src/compositions.js')
  const row = (rows, id) => rows.find((r) => r.id === id)
  const ids = (rows) => rows.map((r) => r.id)
  // 0.2.2-rc.5 ships tool-executor-ptc + tool-office, keeps tool-cordis off
  // standard, and hard-disables the manager on PTC.
  const legacy = { toolExecutorPtc: true, toolOffice: true, profileContext: true, pluginMarket: true }
  const standard = pluginsFor({ kind: 'standard', skillsDir: '/s', hostExtras: legacy })
  assert.equal(ids(standard).includes('tool-cordis'), false, 'the older standard preset has no tool-cordis row')
  assert.deepEqual(row(standard, 'tool-office'), { id: 'tool-office', name: '@deepseek-ai/dsh-tool-office' })
  assert.equal(ids(standard).includes('tool-document'), false)
  assert.equal(row(standard, 'tool-plugin-manager').disabled, undefined, 'standard follows the live profile context')
  const ptc = pluginsFor({ kind: 'ptc', skillsDir: undefined, hostExtras: legacy })
  assert.deepEqual(row(ptc, 'tool-executor-ptc'), { id: 'tool-executor-ptc', name: '@deepseek-ai/dsh-tool-executor-ptc' })
  assert.equal(ids(ptc).includes('tool-registry-ptc'), false)
  assert.equal(row(ptc, 'tool-plugin-manager').disabled, true, 'the older PTC preset hard-disables the manager')
  assert.deepEqual(row(ptc, 'tool-office'), { id: 'tool-office', name: '@deepseek-ai/dsh-tool-office' })
  const cordis = pluginsFor({ kind: 'cordis', skillsDir: '/s', hostExtras: legacy })
  assert.equal(row(cordis, 'tool-cordis').name, '@deepseek-ai/dsh-tool-cordis', 'cordis keeps tool-cordis on both generations')
  assert.equal(ids(cordis).includes('tool-office'), false)
  // The rc.1 generation keeps the newer dialect byte for byte.
  const modern = { toolRegistryPtc: true, office: true, profileContext: true }
  assert.equal(row(pluginsFor({ kind: 'standard', skillsDir: '/s', hostExtras: modern }), 'tool-cordis').name, '@deepseek-ai/dsh-tool-cordis')
  assert.deepEqual(row(pluginsFor({ kind: 'ptc', skillsDir: undefined, hostExtras: modern }), 'tool-registry-ptc'), { id: 'tool-registry-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' })
  assert.deepEqual(row(pluginsFor({ kind: 'ptc', skillsDir: undefined, hostExtras: modern }), 'tool-document'), { id: 'tool-document', name: '@deepseek-ai/dsh-tool-document' })
})

test('compositions: alpha.1 moves progress updates and subagents to the root with the host layout', async () => {
  const { pluginsFor, presetMetaFor } = await import('../src/compositions.js')
  const row = (rows, id) => rows.find((r) => r.id === id)
  const modern = { office: true, toolRegistryPtc: true, profileContext: true, progressUpdates: true, workflow: false }
  const base = 'You are a coding agent powered by the {{model}} model.'
  const subagents = [
    { id: 'tool-subagent-control', name: '@deepseek-ai/dsh-tool-subagent-control', config: { interrupt: false } },
    { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn', toolName: 'subagent', modelSelection: true, modelDiscovery: true } },
    { id: 'tool-subagent-fork', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'fork', toolName: 'subagent_fork' } },
  ]
  for (const kind of ['standard', 'ptc', 'cordis']) {
    const rows = pluginsFor({ kind, skillsDir: '/skills', hostExtras: modern })
    assert.deepEqual(rows.slice(0, 2), [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: base + (kind === 'cordis' ? ' You help the user customize DeepSeek Harness itself.' : '') } },
      { id: 'progress-updates', name: '@deepseek-ai/dsh-progress-updates' },
    ], kind)
    assert.equal(row(rows, 'delegation'), undefined, kind)
    assert.equal(rows.some((r) => r.id === 'workflow-ptc' || r.id === 'tool-workflow'), false, kind)
    const at = rows.findIndex((r) => r.id === 'tool-subagent-control')
    assert.ok(at > rows.findIndex((r) => r.id === 'compaction'), kind + ': subagents follow compaction')
    assert.deepEqual(rows.slice(at, at + 3), subagents, kind + ': root subagent rows and configs')
    assert.equal(rows[at + 3].id, 'tool-ask-user', kind + ': subagents immediately precede ask-user')
  }
  // Either capability selects the root layout; the old layout remains the default.
  const option = { skillsDir: '/skills' }
  for (const hostExtras of [{ progressUpdates: true }, { workflow: false }]) {
    const rows = pluginsFor({ ...option, kind: 'standard', hostExtras })
    assert.equal(row(rows, 'progress-updates') !== undefined, hostExtras.progressUpdates === true, 'the progress row requires its package')
    assert.equal(row(rows, 'tool-subagent-control').config.interrupt, false)
    assert.equal(row(rows, 'delegation'), undefined)
  }
  assert.ok(Array.isArray(row(pluginsFor({ ...option, kind: 'standard' }), 'delegation').config))
  const modernStandard = presetMetaFor('standard-gitbash', modern)
  assert.match(modernStandard.description, /进度更新和子代理/)
  assert.doesNotMatch(modernStandard.description, /工作流|workflow/)
  assert.equal(Object.hasOwn(modernStandard, 'rootSubagentDescription'), false)
  const modernPtc = presetMetaFor('code-gitbash', modern)
  assert.match(modernPtc.description, /通过 PTC 模式 SDK 呈现/)
  assert.doesNotMatch(modernPtc.description, /工作流|workflow/i)
  assert.equal(presetMetaFor('unknown', modern), undefined)
})

test('compositions: rc hosts retain workflow delegation, persona text and variant descriptions', async () => {
  const { pluginsFor, presetMetaFor } = await import('../src/compositions.js')
  const row = (rows, id) => rows.find((r) => r.id === id)
  const base = 'You are a coding agent powered by the {{model}} model.'
  const oldHosts = [
    { office: true, toolRegistryPtc: true, profileContext: true, progressUpdates: false, workflow: true },
    { toolOffice: true, toolExecutorPtc: true, profileContext: true, progressUpdates: false, workflow: true },
  ]
  for (const hostExtras of oldHosts) {
    for (const kind of ['standard', 'ptc', 'cordis']) {
      const rows = pluginsFor({ kind, skillsDir: '/skills', hostExtras })
      assert.equal(rows.some((r) => r.id === 'progress-updates'), false)
      assert.equal(rows.some((r) => r.id === 'tool-subagent-control'), false, kind + ': subagents stay in delegation')
      assert.deepEqual(row(rows, 'persona').config, { prefix: base }, kind + ': rc cordis has no customization sentence')
      const delegation = row(rows, 'delegation')
      assert.deepEqual(delegation.isolate, { workflowEngine: true })
      assert.deepEqual(delegation.config.map((r) => r.id), ['tool-subagent-control', 'tool-subagent', 'tool-subagent-fork', 'workflow-ptc', 'tool-workflow'])
      assert.equal(row(delegation.config, 'workflow-ptc').disabled === true, kind === 'ptc')
      assert.equal(row(delegation.config, 'tool-workflow').disabled === true, kind === 'ptc')
    }
    const standard = presetMetaFor('standard-gitbash', hostExtras)
    assert.match(standard.description, /子代理和工作流/)
    assert.match(presetMetaFor('code-gitbash', hostExtras).description, /默认不提供 workflow 工具/)
  }
})

test('tool-face: one observation spans both host generations', async () => {
  const { listedTools, listedToolNames } = await import('../src/tool-face.js')
  const modern = { getAll: (scope) => [{ name: 'bash' }, { name: 'run_code', scope }] }
  assert.deepEqual(listedToolNames(modern), ['bash', 'run_code'])
  assert.deepEqual(listedToolNames(modern, 'scope-1'), ['bash', 'run_code'])
  // 0.2.2-rc.5: no getAll, definitions(scope) answers instead.
  const legacy = { definitions: () => [{ name: 'read' }, { name: 'bash' }] }
  assert.deepEqual(listedToolNames(legacy), ['read', 'bash'])
  assert.deepEqual(listedTools(legacy).map((tool) => tool.name), ['read', 'bash'])
  // schemas() is the last generation's fallback.
  assert.deepEqual(listedToolNames({ schemas: () => [{ name: 'grep' }] }), ['grep'])
  let projections = 0
  assert.equal(listedToolNames({ definitions() { throw Error('busy') }, schemas() { projections++; return [] } }, undefined, { definitionsOnly: true }), undefined)
  assert.equal(projections, 0, 'description getters must not recursively project schemas')
  // getAll wins when a host carries both.
  assert.deepEqual(listedToolNames({ getAll: () => [{ name: 'a' }], definitions: () => [{ name: 'b' }] }), ['a'])
  // A throwing view degrades to the next API; nothing inspectable is undefined,
  // never an empty face (callers must distinguish "no tools" from "no API").
  assert.deepEqual(listedToolNames({ getAll: () => { throw new Error('boom') }, definitions: () => [{ name: 'x' }] }), ['x'])
  assert.equal(listedToolNames({}), undefined)
  assert.equal(listedToolNames(undefined), undefined)
  assert.equal(listedTools(null), undefined)
  assert.deepEqual(listedToolNames({ getAll: () => [{}, { name: 'ok' }] }), ['ok'], 'nameless entries are skipped')
})

test('probeHostExtras resolves from the host base and degrades to false', async () => {
  const { probeHostExtras } = await import('../src/index.js')
  const all = { timeContext: true, toolSchedule: true, pluginMarket: true, compaction: true, office: true, toolOffice: true, toolRegistryPtc: true, toolExecutorPtc: true, progressUpdates: true, workflow: true, profileContext: false }
  const none = { timeContext: false, toolSchedule: false, pluginMarket: false, compaction: false, office: false, toolOffice: false, toolRegistryPtc: false, toolExecutorPtc: false, progressUpdates: false, workflow: false, profileContext: false }
  assert.deepEqual(await probeHostExtras(undefined, () => true), all)
  assert.deepEqual(await probeHostExtras(undefined, (spec) => spec === '@deepseek-ai/dsh-tool-schedule'), { ...none, toolSchedule: true })
  assert.deepEqual(await probeHostExtras(undefined, (spec) => spec === '@deepseek-ai/dsh-tool-document'), { ...none, office: true })
  // Generation dialects are separate package facts (0.3.0-rc.1 vs 0.2.2-rc.5).
  assert.deepEqual(await probeHostExtras(undefined, (spec) => spec === '@deepseek-ai/dsh-tool-office'), { ...none, toolOffice: true })
  assert.deepEqual(await probeHostExtras(undefined, (spec) => spec === '@deepseek-ai/dsh-tool-registry-ptc'), { ...none, toolRegistryPtc: true })
  assert.deepEqual(await probeHostExtras(undefined, (spec) => spec === '@deepseek-ai/dsh-tool-executor-ptc'), { ...none, toolExecutorPtc: true })
  assert.deepEqual(await probeHostExtras(undefined, (spec) => spec === '@deepseek-ai/dsh-progress-updates'), { ...none, progressUpdates: true })
  assert.equal((await probeHostExtras(undefined, (spec) => spec === '@deepseek-ai/dsh-workflow-ptc')).workflow, false, 'workflow needs both retired packages')
  assert.equal((await probeHostExtras(undefined, (spec) => spec === '@deepseek-ai/dsh-tool-workflow')).workflow, false, 'workflow needs both retired packages')
  // a throwing resolver reads as "absent" — never rejects the boot
  assert.deepEqual(await probeHostExtras(undefined, (spec) => { if (spec === '@deepseek-ai/dsh-time-context') throw new Error('boom'); return false }), none)
  // default resolver from this test file's base: official host packages absent → all false
  assert.deepEqual(await probeHostExtras({}), none)
  // profileContext is a LIVE service read, not a package fact (alpha.3 rows gate on it)
  assert.deepEqual(await probeHostExtras({ get: (name) => (name === 'profileContext' ? {} : undefined) }, () => false), { ...none, profileContext: true })
  assert.deepEqual(await probeHostExtras({ get: () => { throw new Error('boom') } }, () => false), none)
})

test('host half: lazy Config with the single-generation schemastery loader', async () => {
  const mod = await import('../src/index.js')
  assert.equal(typeof mod.Config, 'function')
  assert.equal(typeof mod.valueOf, 'function')
  const hostSource = hostWiring()
  // Lazy peer load: a static import makes an unresolvable schemastery kill the
  // whole row silently (the Loader skips a failed plugin import non-fatally),
  // which for this plugin means no presets, no executor and no client half.
  assert.doesNotMatch(hostSource, /^import .*'@deepseek-ai\/schemastery'/m, 'no static peer import in the host half')
  assert.match(hostSource, /Schema = \(await loadSchemastery\(\)\)\.z \?\? null/)
  // The peer is still imported lazily — inside the resolver, one domain at a time.
  const resolver = readFileSync(new URL('../src/schemastery.js', import.meta.url), 'utf8')
  assert.match(resolver, /await import\(pathToFileURL\(entry\)\.href\)/)
  assert.match(hostSource, /export const Config = Schema === null \? undefined : Schema\.object\(/)
  assert.match(hostSource, /export const inject = \['agentPresets'\]/, 'the preset registry is a hard dependency')
  assert.match(hostSource, /await runDeclarativeEra\(ctx, presetIds, \(\) => liveSettings\.suppressPeerCordis\(\), readBashResolution, \(\) => liveSettings\.variantPresets\(\)\)/)
})

test('client half: settings acquisition through configForms only, no dead inject', () => {
  const clientSource = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  assert.match(clientSource, /exports\.inject = \["locale", "slots"\]/)
  assert.match(clientSource, /ctx\.inject\(\["configForms"\]/)
  assert.match(clientSource, /forms\.get\(ROW_NAMESPACE\)/)
})

test('package meta: icon, locales, and the renamed patch row', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.icon, './icon.svg')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.ok(pkg.files.includes('locale'))
  readFileSync(new URL('../icon.svg', import.meta.url), 'utf8')
  for (const tag of ['en', 'zh']) {
    const meta = JSON.parse(readFileSync(new URL(`../locale/${tag}.json`, import.meta.url), 'utf8'))
    assert.equal(typeof meta.meta?.title, 'string')
  }
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /id: gitbash-shell$/m)
  assert.doesNotMatch(patch, /id: gitbash-presets/)
})

test('the manifest subpath is exported, so desktop discovery can read it (v0.24.3)', () => {
  // packages/client/modules/src/index.ts locatePkgJson(): the Electron
  // renderer has no `ctx.loader.internal` and falls back to
  // `createRequire(baseUrl).resolve('<pkg>/package.json')`, which honours the
  // exports map. Without this row the lookup throws
  // ERR_PACKAGE_PATH_NOT_EXPORTED, the surrounding catch swallows it, and the
  // package is cached as "not a client package" FOR THE LIFETIME OF THE
  // RENDERER: the client half never enters the desktop boot graph while every
  // host log stays green. Same defect class as dsh-better-workspace #9.
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.exports['./package.json'], './package.json', 'the manifest subpath must be exported')
  // The other specifiers the host resolves by name must stay exported too.
  assert.equal(pkg.exports['.'], './src/index.js')
  assert.equal(pkg.exports['./shell'], './src/shell.js')
  assert.equal(pkg.exports['./client'], './src/client.js')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  // Runtime twin: Node's package self-reference resolves through the very same
  // exports map, so this is the desktop lookup in miniature — it throws the
  // real ERR_PACKAGE_PATH_NOT_EXPORTED when the row is missing. Both sides go
  // through realpath: a checkout reached through a symlink (tmpdir, CI cache)
  // must not turn this into a false failure.
  const resolved = createRequire(new URL('../tests/smoke.mjs', import.meta.url)).resolve('dsh-gitbash-shell/package.json')
  assert.equal(realpathSync(resolved), realpathSync(fileURLToPath(new URL('../package.json', import.meta.url))))
})

test('the dsh peer requirement covers every supported host (v0.24.3)', () => {
  // The host compatibility gate (packages/boot/app-boot/src/plugin-compatibility.ts)
  // reads `engines.dsh` first and evaluates it with `includePrerelease: true`,
  // ignoring peerDependencies whenever `engines.dsh` exists; only without
  // `engines.dsh` does it check `@deepseek-ai/dsh` and `@deepseek-ai/dsh-*` peer
  // ranges. `dsh.compatibility` is this repository's own ledger and is never read
  // by the host. Keeping the peer range equal to `engines.dsh` keeps that fallback
  // consistent with the declared engine floor without enumerating releases.
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh'], pkg.engines.dsh, 'one source of truth for the dsh floor')
  assert.match(pkg.peerDependencies['@deepseek-ai/dsh'], /^>=\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/u, 'an open lower bound (prerelease tag allowed): no enumeration, no ceiling')
  // OPTIONAL keeps the gate intact while removing the install hazard: without
  // `engines.dsh` the gate falls back to peer ranges, and a package manager with autoInstallPeers
  // (pnpm's default) resolves the range against the registry — and every
  // published @deepseek-ai/dsh version is a prerelease, which a plain range
  // excludes (ERR_PNPM_NO_MATCHING_VERSION for the whole install).
  assert.equal(pkg.peerDependenciesMeta?.['@deepseek-ai/dsh']?.optional, true)
})

test('minimal descriptions keep the official block-scalar shape (v0.24.3)', async () => {
  // The official minimal preset writes both descriptions as `|-` block
  // scalars (packages/bundle/web-app/presets/minimal.patch.yml), so the
  // parsed value carries NO trailing newline; the committed old-era asset
  // spells the same. v0.24.1 appended one to the pwsh row, which made the two
  // eras of this plugin feed the model two different strings.
  const { minimalPluginsFor } = await import('../src/compositions.js')
  const group = minimalPluginsFor().find((row) => row.id === 'persistent-shell')
  for (const id of ['persistent-bash', 'persistent-pwsh']) {
    const description = group.config.find((row) => row.id === id).config.description
    assert.equal(typeof description, 'string', id + ': description must be a string')
    assert.notEqual(description.trim(), '', id + ': description must not be blank')
    assert.equal(description, description.trim(), id + ': a `|-` scalar has no leading or trailing whitespace')
    assert.ok(!description.endsWith('\n'), id + ': the official text has no trailing newline')
  }
})

test('regression (v0.24.2): apply() mounts — adoptSidebarShell never reaches into apply() scope', () => {
  // v0.24.0's makeLiveReader refactor left `run()` inside the module-level
  // adoptSidebarShell() referencing the apply()-local `liveSettings`:
  // every win32 mount threw `ReferenceError: liveSettings is not defined`
  // and the host reported "failed to apply loader entry gitbash-shell
  // (dsh-gitbash-shell)" — the plugin could not load AT ALL on Windows.
  // The 60 smoke items missed it because none of them ever executed
  // apply(); the two `liveSettings.…` source greps even blessed the
  // refactor's wording. Guard both the scope boundary and the wiring.
  const source = hostWiring()
  const body = source.slice(
    source.indexOf('function adoptSidebarShell('),
    source.indexOf('export function mountTerminalEditor('),
  )
  assert.ok(body.includes('function adoptSidebarShell('), 'adoptSidebarShell must exist')
  assert.doesNotMatch(body, /\bliveSettings\b/, 'the module-level helper must receive the gate, not reach into apply() scope')
  assert.match(
    source,
    /adoptSidebarShell\(ctx, resolution\.path, \(\) => liveSettings\.adoptSidebar\(\)\)/,
    'apply() must hand its live gate getter to the helper, and only adopt with a RESOLVED bash (via the settle notification since issue #13)',
  )
})

test('regression (v0.24.2): a full apply() mount completes on a stub ctx', async () => {
  // The runtime twin of the guard above: actually run the mount path the
  // loader runs. On win32 this exercises the sidebar adoption branch whose
  // synchronous `void run()` used to throw during mount.
  const { apply } = await import('../src/index.js')
  const updates = []
  const ctx = {
    effect: () => {},
    provide: () => () => {},
    inject: () => {},
    on: () => {},
    // The live settings surface: describe() is the only read shape, and
    // update() the only write. A get-only stub left readShell reading null.
    get: (name) => (name === 'settings'
      ? {
          describe: () => [{ ns: 'better-sidebar', value: { terminalShell: '' } }],
          update: async (ns, patch) => { updates.push([ns, patch]) },
        }
      : undefined),
    agentPresets: { defaultId: undefined, list: async () => [], register: async () => {} },
  }
  await assert.doesNotReject(() => apply(ctx, {}), 'apply() must not throw on mount')
  if (process.platform === 'win32') {
    assert.ok(
      updates.some(([ns, patch]) => ns === 'better-sidebar' && patch && typeof patch.terminalShell === 'string'),
      'the sidebar adoption must hand Git Bash to the settings seam',
    )
  }
})

test('better-sidebar 0.32 terminal selection rides webTerminals (issue #47)', async () => {
  const client = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  // The old terminalShell setting is gone; the sidebar's terminal now uses the
  // terminal service's remembered browser preference. The client half adopts
  // that channel only with a verified Windows Git Bash and the live switch on.
  assert.match(client, /ctx\.inject\(\["webTerminals"\]/, 'the optional terminal service is injected')
  assert.match(client, /service\.selectShell\(path\)/, 'the client selects the verified shell')
  assert.match(client, /data\.platform !== "win32"/, 'non-Windows hosts are never touched')
  assert.match(client, /value\.adoptSidebar === false/, 'the live adoptSidebar switch gates the write')
  assert.match(client, /dsh-gitbash-shell\/api\/status/, 'the verified path comes from the host status route')

  const start = client.indexOf('function installTerminalShellAdoption(')
  const end = client.indexOf('function MissingBashPopup(', start)
  const body = client.slice(start, end)
  const selected = []
  const fetches = []
  const installFor = (value, fetchOverride, selectShellOverride) => {
    const current = { ...value }
    let notify = () => {}
    const service = { selectShell: (path) => selectShellOverride ? selectShellOverride(path) : selected.push(path) }
    const ctx = {
      inject: (names, callback) => callback({ get: (name) => (name === 'webTerminals' ? service : undefined) }),
      effect: (factory) => { factory() },
    }
    const scope = {
      getSnapshot: () => ({ status: 'ready', value: current }),
      subscribe: (callback) => { notify = callback; return () => {} },
    }
    const fetchStub = fetchOverride || (async (url) => {
      fetches.push(url)
      return { ok: true, json: async () => ({ platform: 'win32', ok: true,
        resolved: current.bashPath === 'R:/Git/bin/bash.exe' ? current.bashPath : 'C:/Git/bin/bash.exe' }) }
    })
    const install = new Function('fetch', 'API_PATH', 'TAG', body + '\nreturn installTerminalShellAdoption')(fetchStub, 'status', 'test')
    install(ctx, scope)
    return { update(patch) { Object.assign(current, patch); notify() } }
  }
  const settings = installFor({ adoptSidebar: true, bashPath: 'Q:/Git/bin/bash.exe' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(selected, ['C:/Git/bin/bash.exe'], 'the live switch adopts the verified path')
  assert.equal(fetches.length, 1)
  settings.update({ experimentalNative: false })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(fetches.length, 1, 'unrelated setting changes do not refetch the status route')
  settings.update({ bashPath: 'R:/Git/bin/bash.exe' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(fetches.length, 2, 'a path change rechecks the resolver')
  assert.deepEqual(selected, ['C:/Git/bin/bash.exe', 'R:/Git/bin/bash.exe'])
  selected.length = 0
  installFor({ adoptSidebar: false })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(selected, [], 'adoptSidebar: false stays untouched')
  assert.equal(fetches.length, 2, 'disabled sidebar adoption makes no status request')

  selected.length = 0
  let attempts = 0
  const retry = installFor({ adoptSidebar: true, bashPath: 'T:/Git/bin/bash.exe' }, async () => {
    attempts++
    if (attempts === 1) throw new Error('transient status failure')
    return { ok: true, json: async () => ({ platform: 'win32', ok: true, resolved: 'T:/Git/bin/bash.exe' }) }
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(attempts, 1)
  retry.update({ experimentalNative: false })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(attempts, 2, 'a transient fetch failure leaves the relevant status read retryable')
  assert.deepEqual(selected, ['T:/Git/bin/bash.exe'])

  selected.length = 0
  let selectAttempts = 0
  const retrySelect = installFor({ adoptSidebar: true, bashPath: 'U:/Git/bin/bash.exe' }, null, (path) => {
    if (selectAttempts++ === 0) throw new Error('transient sidebar write failure')
    selected.push(path)
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(selectAttempts, 1)
  retrySelect.update({ experimentalNative: false })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(selected, ['C:/Git/bin/bash.exe'], 'a failed sidebar write can retry with unchanged relevant settings')

  let missingRouteCalls = 0
  const missingRoute = installFor({ adoptSidebar: true, bashPath: 'W:/Git/bin/bash.exe' }, async () => {
    missingRouteCalls++
    return { ok: false, status: 404 }
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  missingRoute.update({ experimentalNative: false })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(missingRouteCalls, 1, 'an older host without the status route does not retry every settings update')

  let serverAttempts = 0
  const serverRetry = installFor({ adoptSidebar: true, bashPath: 'X:/Git/bin/bash.exe' }, async () => {
    serverAttempts++
    return serverAttempts === 1
      ? { ok: false, status: 503 }
      : { ok: true, json: async () => ({ platform: 'win32', ok: true, resolved: 'X:/Git/bin/bash.exe' }) }
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  serverRetry.update({ experimentalNative: false })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(serverAttempts, 2, 'a server failure remains retryable')
  assert.deepEqual(selected, ['C:/Git/bin/bash.exe', 'X:/Git/bin/bash.exe'])

  selected.length = 0
  let deferredAttempts = 0
  let releaseFirst
  const sameKeyWhileBusy = installFor({ adoptSidebar: true, bashPath: 'Y:/Git/bin/bash.exe' }, () => {
    deferredAttempts++
    if (deferredAttempts === 1) return new Promise((resolve) => { releaseFirst = () => resolve({ ok: false, status: 503 }) })
    return Promise.resolve({ ok: true, json: async () => ({ platform: 'win32', ok: true, resolved: 'Y:/Git/bin/bash.exe' }) })
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(deferredAttempts, 1)
  sameKeyWhileBusy.update({ adoptSidebar: true, bashPath: 'Y:/Git/bin/bash.exe' })
  releaseFirst()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(deferredAttempts, 2, 'a same-key notification during a failed request remains queued for retry')
  assert.deepEqual(selected, ['Y:/Git/bin/bash.exe'])

  selected.length = 0
  let releaseStatus
  const pending = installFor({ adoptSidebar: true, bashPath: 'V:/Git/bin/bash.exe' }, () => new Promise((resolve) => { releaseStatus = resolve }))
  await new Promise((resolve) => setTimeout(resolve, 0))
  pending.update({ adoptSidebar: false })
  releaseStatus({ ok: true, json: async () => ({ platform: 'win32', ok: true, resolved: 'V:/Git/bin/bash.exe' }) })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(selected, [], 'a late response cannot adopt after the switch is turned off')
})

// ── peer dedupe against dsh-ptc-cordis-preset (v0.25.0, their issue #7) ──────

test('effectivePresetIds drops only the peer-covered variant, and only when both facts hold', () => {
  const { effectivePresetIds, PRESET_IDS, PEER_COVERED_PRESET_ID } = _internal
  assert.equal(PEER_COVERED_PRESET_ID, 'cordis-gitbash')
  // default: nothing changes — the historical four-variant roster, byte for byte
  assert.deepEqual(effectivePresetIds(PRESET_IDS), [...PRESET_IDS])
  assert.deepEqual(effectivePresetIds(undefined), [...PRESET_IDS])
  // either fact alone is not enough
  assert.deepEqual(effectivePresetIds(PRESET_IDS, { suppress: false, peerGitBash: true }), [...PRESET_IDS])
  assert.deepEqual(effectivePresetIds(PRESET_IDS, { suppress: true, peerGitBash: false }), [...PRESET_IDS])
  assert.deepEqual(effectivePresetIds(PRESET_IDS, {}), [...PRESET_IDS])
  // both facts → exactly the peer-covered variant leaves, order preserved
  assert.deepEqual(
    effectivePresetIds(PRESET_IDS, { suppress: true, peerGitBash: true }),
    ['standard-gitbash', 'minimal-gitbash', 'code-gitbash'],
  )
  // an explicit row list is still honored, and an empty one falls back to the default
  assert.deepEqual(effectivePresetIds(['cordis-gitbash'], { suppress: true, peerGitBash: true }), [])
  assert.deepEqual(
    effectivePresetIds([], { suppress: true, peerGitBash: true }),
    ['standard-gitbash', 'minimal-gitbash', 'code-gitbash'],
  )
  // the caller's array is never mutated (the row config is shared state)
  const configured = [...PRESET_IDS]
  effectivePresetIds(configured, { suppress: true, peerGitBash: true })
  assert.deepEqual(configured, PRESET_IDS)
})

test('host half: the dedupe switch is wired and defaults OFF', () => {
  const src = hostWiring()
  // declared on the row Config (volatile)
  assert.match(src, /suppressPeerCordis: Schema\.boolean\(\)\.default\(false\)\.volatile\(\)/)
  // reactive — peer capability arrival + the volatile switch itself
  assert.match(src, /ctx\.inject\(\[PEER_CAPABILITY\]/)
  assert.match(src, /ctx\.on\('loader\/volatile-update'/)
  assert.match(src, /const unregister = await registerVariant\(ctx, presetId/)
  assert.match(src, /live\.delete\(presetId\)/, 'a suppressed variant is retired, not merely skipped')
})

test('client card: the dedupe row is peer-gated and writes THIS row\'s field', () => {
  const src = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  // the peer plugin key is a named constant (no scattered literals)
  assert.match(src, /var PEER_PLUGIN_KEY = "dsh-ptc-cordis-preset"/)
  // alpha.3: the empty peer Config no longer opens a configForms namespace;
  // the keyed plugins.bundle.config slot entry is the durable existence signal
  assert.match(src, /props\.ctx\.get\("slots"\)/)
  assert.match(src, /slots\.entries\("plugins\.bundle\.config"\)/)
  assert.match(src, /slots\.subscribe\("plugins\.bundle\.config", read\)/)
  // the value stays on THIS plugin's row: read from the bound snapshot, written
  // through the card's own writeField (never a second copy of the state)
  assert.match(src, /var dedupe = snap\.value\.suppressPeerCordis === true;/)
  assert.match(src, /writeField\("suppressPeerCordis", true\)/)
  assert.match(src, /writeField\("suppressPeerCordis", false\)/)
  // drawn only while the peer's entry is served (an absent peer hides it);
  // v0.36.0 regroup: the dedupe row rides under ONE `peerSection` heading
  assert.match(src, /var peerSection = peerInstalled \? fold\("sec\.peer"/)
  assert.match(src, /\n\t\t\t\tpeerSection,/)
  // the ctx reaches the component: the inject factory carries it as a plain member
  assert.match(src, /return \{ scope: scope, ctx: ctx \};/)
  // hooks stay before the scope's early return (a conditional hook would throw)
  const hookAt = src.indexOf('var peerState = useState(false);')
  const earlyReturnAt = src.indexOf('if (snap.status !== "ready") return null;')
  assert.ok(hookAt > 0 && earlyReturnAt > hookAt, 'the peer hooks must run before the early return')
  // all three copy keys exist in every dictionary (the parity test also guards this)
  for (const key of ['dedupe.label', 'dedupe.hint']) {
    const occurrences = [...src.matchAll(new RegExp('"' + key.replace('.', '\\.') + '":', 'g'))].length
    assert.ok(occurrences >= 21, key + ' must exist in all 21 dictionaries, saw ' + occurrences)
  }
})

test('client card: the body groups switches into eight labelled sections', () => {
  const src = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  // Every section title reads its dictionary key; the three new headings exist
  // in all 21 dictionaries (the parity test cross-checks the key SETS).
  for (const key of ['sec.dialect', 'sec.inline', 'sec.executor', 'sec.terminal', 'sec.peer', 'sec.diag']) {
    const occurrences = [...src.matchAll(new RegExp('"' + key.replace(/\./g, '\\.') + '":', 'g'))].length
    assert.ok(occurrences >= 21, key + ' must exist in all 21 dictionaries, saw ' + occurrences)
  }
  // The body mounts each custom fold in display order, collapsed by default.
  const order = [
    'var modeSection = fold("sec.mode"',
    'var inlineSection = fold("sec.inline"',
    'var dialectSection = fold("sec.dialect"',
    'var executorSection = fold("sec.executor"',
    'var terminalSection = fold("sec.terminal"',
    'var toolsSection = fold("sec.tools"',
    'var diagnosticsSection = fold("sec.diag"',
    'var peerSection = peerInstalled ? fold("sec.peer"',
  ].map((marker) => src.indexOf(marker))
  for (let i = 0; i < order.length; i++) {
    assert.ok(order[i] > 0, 'section ' + i + ' is defined')
  }
  const bodyAt = src.indexOf('var bodyContent = E("div"')
  const bodyText = src.slice(bodyAt, src.indexOf('if (pageView)', bodyAt))
  const sequenceNames = ['modeSection', 'inlineSection', 'dialectSection', 'executorSection', 'terminalSection', 'toolsSection', 'diagnosticsSection', 'peerSection']
  const sequence = sequenceNames.map((name) => bodyText.indexOf(name))
  for (let i = 0; i < sequence.length; i++) {
    assert.ok(sequence[i] > 0, sequenceNames[i] + ' rides in the body')
    if (i > 0) assert.ok(sequence[i] > sequence[i - 1], 'the body mounts sections in display order')
  }
  // Regroup invariants: the dialect section no longer swallows the
  // executor/terminal rows; the inline tools section carries its title.
  const dialectBlock = src.slice(src.indexOf('var dialectSection = E("div"'), src.indexOf('var executorSection = E("div"'))
  assert.doesNotMatch(dialectBlock, /autoTerminalShell/)
  assert.doesNotMatch(dialectBlock, /gitAutocrlf/)
  assert.doesNotMatch(dialectBlock, /bashPath/)
  const terminalBlock = src.slice(src.indexOf('var terminalSection = fold("sec.terminal"'), src.indexOf('var toolsSection = fold("sec.tools"'))
  assert.match(terminalBlock, /autoTerminalShell/)
  assert.match(terminalBlock, /adoptSidebar/)
  assert.match(src, /var inlineSection = fold\("sec\.inline"/)
  // v0.38.4: the fold is HAND-DRAWN (button header + conditional body) —
  // the official DisclosureRow is not reachable through the plugin's
  // restricted require on real hosts, and the silent static degradation was
  // exactly the "one flat pile" the user rejected. No external component.
  assert.doesNotMatch(src, /DisclosureRowComponent|icon\("DisclosureRow"\)/)
  assert.match(src, /var open = folds\[titleKey\] === true/)
  assert.match(src, /className: "gb-foldHead"/)
  assert.match(src, /onClick: function \(\) \{ toggleFold\(titleKey\); \}/)
  assert.match(src, /open \? E\("div", \{ className: "gb-stack" \}, body\) : null/)
  // sec.mode exists in every dictionary (the fold header for the mode section).
  {
    const occurrences = [...src.matchAll(new RegExp('"sec\\.mode":', 'g'))].length
    assert.ok(occurrences >= 21, 'sec.mode must exist in all 21 dictionaries, saw ' + occurrences)
  }
})

// ── issue #8: the DISPATCH face (not just the pure helpers) ──────────────────

test('translateDispatch covers every argument face issue #8 reported', () => {
  const { translateDispatch } = _internal
  const env = { tmpDir: 'C:/Users/x/AppData/Local/Temp', home: 'C:/Users/x', gitRoot: 'C:/Program Files/Git' }
  const dialect = { posixPaths: true, virtualMounts: true, globSplit: true, codePaths: true, programPathMode: 'legacy' }
  const t = (name, args) => translateDispatch({ name, arguments: args }, dialect, env, 'typescript')
  // ① MSYS drive root: the double root `/c/c/...` came from NOT translating here
  assert.equal(t('read', { file_path: '/c/Users/x/.dsh/.anonymous-user-id' }).file_path, 'C:/Users/x/.dsh/.anonymous-user-id')
  assert.equal(t('write', { file_path: '/c/Users/x/.dsh/p.txt', content: 'hi' }).file_path, 'C:/Users/x/.dsh/p.txt')
  // ② `~` expands to the home mount
  assert.equal(t('read', { file_path: '~/.anonymous-user-id' }).file_path, 'C:/Users/x/.anonymous-user-id')
  // ③ `/tmp` rides the TEMP mount
  assert.equal(t('read', { file_path: '/tmp/a.txt' }).file_path, 'C:/Users/x/AppData/Local/Temp/a.txt')
  // ④ glob/grep `path` reaches the tool translated (it went to native rg raw)
  assert.deepEqual(t('glob', { path: '/c/Users/x/.dsh/profiles/web', pattern: '*.json' }), { path: 'C:/Users/x/.dsh/profiles/web', pattern: '*.json' })
  assert.deepEqual(t('grep', { path: '/c/Users/x/.dsh', pattern: 'x' }), { path: 'C:/Users/x/.dsh', pattern: 'x' })
  // ⑤ bash `workdir` translated (untranslated it became a bogus cwd → ENOENT)
  const bash = t('bash', { command: 'pwd', workdir: '/c/Users/x/.dsh' })
  assert.equal(bash.workdir, 'C:/Users/x/.dsh')
  assert.equal(bash.command, 'pwd', 'the command field is the shell mother tongue — never rewritten')
  // the other two faces still ride the same entry point
  const split = t('glob', { pattern: '/c/Users/x/docs/*.md' })
  assert.equal(split.path, 'C:/Users/x/docs')
  assert.equal(split.pattern, '*.md')
  assert.match(t('run_code', { code: "const p = '/c/Users/x/a.txt'; console.log(p)" }).code, /C:\/Users\/x\/a\.txt/)
  // an already-native or relative argument keeps its IDENTITY (no needless re-render)
  const native = { file_path: 'C:/Users/x/a.txt' }
  assert.equal(translateDispatch({ name: 'read', arguments: native }, dialect, env), native)
  const relative = { file_path: 'rel/a.txt' }
  assert.equal(translateDispatch({ name: 'read', arguments: relative }, dialect, env), relative)
})

test('issue #48: only tools that run on this machine get the MSYS rewrite', async () => {
  const { translateDispatch } = _internal
  const { isLocalToolName } = await import('../src/path-dialect.js')
  const env = { tmpDir: 'C:/Users/x/AppData/Local/Temp', home: 'C:/Users/x', gitRoot: 'C:/Program Files/Git' }
  const dialect = { posixPaths: true, virtualMounts: true, globSplit: true, codePaths: true, programPathMode: 'legacy' }
  const t = (name, args, d = dialect) => translateDispatch({ name, arguments: args }, d, env, 'typescript')
  // The reported bug: a Linux guest path handed to a WSL tool was rewritten
  // to C:/Program Files/Git/home/... and written on the host.
  const wsl = { file_path: '/home/u/notes.txt', path: '/home/u' }
  assert.equal(t('wsl_write', wsl), wsl, 'a foreign tool keeps its argument object')
  assert.deepEqual(wsl, { file_path: '/home/u/notes.txt', path: '/home/u' })
  // The destination is unknowable for these too, so they pass through.
  for (const name of ['ssh_exec', 'docker_cp', 'mcp__fs__write', 'remote_download_file', 'some_future_tool']) {
    const args = { file_path: '/home/u/a.txt', path: '/home/u/a.txt', workdir: '/home/u' }
    assert.equal(t(name, args), args, name + ' must not be rewritten')
  }
  // A foreign glob keeps its absolute pattern: no split, no path field.
  const foreignGlob = { pattern: '/home/u/**/*.js' }
  assert.equal(t('wsl_glob', foreignGlob), foreignGlob)
  // Switch-style hosts retain the local tool name, also for PTC bindings.
  for (const target of [{ host: { id: 'remote' } }, { environment: { id: 'previous' } }]) {
    for (const [name, args] of [['bash', { workdir: '/tmp/中文 项目' }], ['read', wsl], ['glob', foreignGlob], ['run_code', { code: 'const x="/c/remote"' }]]) {
      assert.equal(translateDispatch({ name, arguments: args, ...target }, dialect, env, 'typescript'), args)
    }
  }
  assert.equal(t('bash', { workdir: '/tmp/中文 项目' }).workdir, env.tmpDir + '/中文 项目')
  // The SAME fields on a local tool still translate (the gate is per tool).
  assert.equal(t('read', { file_path: '/home/u/notes.txt' }).file_path, 'C:/Program Files/Git/home/u/notes.txt')
  // Settings additions are additive: exact names and prefix* wildcards.
  const extra = { ...dialect, localTools: ['my_tool', 'team_*'] }
  assert.equal(t('my_tool', { path: '/c/x' }, extra).path, 'C:/x')
  assert.equal(t('team_sync', { path: '/c/x' }, extra).path, 'C:/x')
  assert.equal(t('my_tool', { path: '/c/x' }).path, '/c/x', 'not local without the setting')
  assert.equal(isLocalToolName('read', undefined), true)
  assert.equal(isLocalToolName('wsl_write', []), false)
  assert.equal(isLocalToolName('my_tool', ['my_*']), true)
  assert.equal(isLocalToolName('other', ['my_*']), false)
  assert.equal(isLocalToolName('x', [42, '', 'x']), true, 'non-string entries are ignored')
})

test('run_code Strict protects route/search data while typed local paths still translate', () => {
  const { translateDispatch, programPrelude } = _internal
  const env = { tmpDir: 'D:/TestTemp', home: 'C:/Users/x', gitRoot: 'C:/Program Files/Git' }
  const strict = { posixPaths: true, virtualMounts: true, globSplit: true, codePaths: true, programPathMode: 'strict' }
  const source = 'const route = "/c/orders"; await tools.grep({ pattern: "/tmp/cache" })'
  const args = Object.freeze({ code: source })
  const out = translateDispatch({ name: 'run_code', arguments: args }, strict, env, 'typescript')
  assert.equal(out.code, programPrelude(env) + source, 'program data is not guessed to be a host filesystem path')
  assert.notEqual(out, args, 'the independently enabled temp prelude may still produce a new argument object')
  const read = translateDispatch({ name: 'read', arguments: { file_path: '/c/orders' } }, strict, env)
  assert.equal(read.file_path, 'C:/orders', 'declared local filesystem path fields still use the mount table')
  const remote = { name: 'run_code', arguments: args, host: { id: 'remote' } }
  assert.equal(translateDispatch(remote, strict, env, 'typescript'), args, 'remote program source remains byte-identical')
  const disabled = translateDispatch({ name: 'run_code', arguments: args }, { ...strict, programTemp: false }, env, 'typescript')
  assert.equal(disabled.code, source, 'an explicit programTemp=false suppresses the temp prelude')
  const legacyTempOff = translateDispatch({ name: 'run_code', arguments: args }, { ...strict, programPathMode: 'legacy', programTemp: false }, env, 'typescript')
  assert.match(legacyTempOff.code, /C:\/orders/, 'the explicit legacy mode is independent of temp initialization')
  assert.doesNotMatch(legacyTempOff.code, /try\{const e=process\.env/, 'programTemp=false never injects environment setup')
  const fallback = translateDispatch({ name: 'run_code', arguments: args }, { ...strict, programTemp: undefined, codePaths: false }, env, 'typescript')
  assert.equal(fallback.code, source, 'older explicit codePaths=false remains the temp fallback')
  const explicitTemp = translateDispatch({ name: 'run_code', arguments: args }, { ...strict, programTemp: true, codePaths: false }, env, 'typescript')
  assert.equal(explicitTemp.code, programPrelude(env) + source, 'new explicit temp setting takes precedence')
  const legacy = translateDispatch({ name: 'run_code', arguments: args }, { ...strict, programPathMode: 'legacy' }, env, 'typescript')
  assert.match(legacy.code, /C:\/orders/, 'legacy mode preserves the opt-in scanner')
  assert.match(legacy.code, /D:\/TestTemp\/cache/, 'legacy mode retains virtual mount rewriting')
})

test('Strict protects frozen search, native literal and guest data at the outer and nested call', () => {
  const { translateDispatch } = _internal
  const dialect = { posixPaths: true, virtualMounts: true, codePaths: true, programTemp: false }
  const env = { tmpDir: 'D:/TestTemp' }
  const dispatch = (name, args, target = {}) => translateDispatch({ name, arguments: args, ...target }, dialect, env, 'typescript')
  const source = [
    'const literal = "/tmp/cache"; const rx = /orders/;',
    'await tools.read({file_path:"/c/中文 #1"})',
    'await tools.ssh_exec({path:"/tmp/cache"})',
    'await tools.gitbash_native({argv:[{kind:"literal",value:"/dev/null"}]})',
    'await tools.grep({pattern:"/tmp/cache"})',
  ].join('\n')
  const program = Object.freeze({ code: source, path: '/tmp/cache' })
  assert.equal(dispatch('run_code', program), program)
  const grep = Object.freeze({ pattern: '/tmp/cache', path: '/c/中文 #1', file_path: '/c/text' })
  assert.deepEqual(dispatch('grep', grep), { ...grep, path: 'C:/中文 #1' })
  const native = Object.freeze({ argv: Object.freeze([Object.freeze({ kind: 'literal', value: '/dev/null' })]) })
  assert.equal(dispatch('gitbash_native', native), native)
  for (const path of ['//server/share/中文 #1', '\\\\server\\share\\file']) {
    const args = Object.freeze({ file_path: path })
    assert.equal(dispatch('read', args), args)
  }
  for (const target of [{ host: { id: 'guest' } }, { environment: { id: 'legacy-guest' } }]) {
    assert.equal(dispatch('run_code', program, target), program)
    assert.equal(dispatch('grep', grep, target), grep)
  }
  assert.equal(dispatch('ssh_exec', grep), grep)
  assert.equal(translateDispatch({ name: 'grep', arguments: grep }, { ...dialect, posixPaths: false }, env), grep)
})

test('issue #8 root cause stays fixed: the dispatch face reads the LIVE dialect', () => {
  const src = hostWiring()
  // The legacy namespace reader is GONE (v0.32.1): the namespace API no longer
  // exists, so a reader that went through it returned the all-off fallback and
  // silently disabled the whole translation layer while the directive text and
  // the shell env (both on the live reader) kept working — issue #8's
  // "half-alive dialect". The dispatch face must read the live reader, and the
  // dead registration path must stay dead.
  const applyBody = src.slice(src.indexOf('export async function apply'))
  // strip line comments first: the history documents the old call in a
  // comment, and the assertion is about CODE, not prose
  const codeOnly = applyBody.replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(codeOnly, /readDialectSettings\(ctx\)/, 'the dispatch face must not use the legacy reader')
  assert.match(applyBody, /const dialect = liveSettings\.dialect\(\)/)
  // and the sidebar revert (its own stale read, found in the same audit) goes
  // through the live reader instead of a namespace lookup
  assert.match(src, /const now = readShell\(\)/)
  assert.doesNotMatch(src, /now = s\.get\(SIDEBAR_NS\)/)
  // v0.32.1: the whole legacy namespace surface is deleted — the registration
  // block and the four namespace readers are gone. A stray `settings.register`
  // would be dead-on-arrival code on every supported host.
  const code = src.replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(code, /settings\.register/, 'the legacy settings registration must stay deleted')
  assert.doesNotMatch(code, /SETTINGS_NAMESPACE/, 'the legacy namespace constant must stay deleted')
})

// ── Python PTC removal (dsh 0.2.3-alpha.1) ──────────────────────────────────

test('python PTC integration is gone (the official backend was dropped)', () => {
  for (const file of ['../src/index.js', '../src/client.js', '../src/compositions.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8')
    assert.doesNotMatch(src, /pythonRuntime|pythonBackend|PEER_PYTHON|CPython|experimental-ptc-runtime-python/, file)
  }
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(patch, /ptc-runtime/)
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
    assert.equal(pkg[field]?.['@deepseek-ai/dsh-experimental-ptc-runtime-python'], undefined, field)
  }
  // The native executor's own Python support is NOT the retired PTC backend:
  // it recognizes a Python program and leaves its source alone.
  const nativeSrc = readFileSync(new URL('../src/native-executor.js', import.meta.url), 'utf8')
  assert.match(nativeSrc, /python/)
})

// ── delegated agents (subagents / team members) and the dialect (v0.27.0) ────

test('subagent switch: a delegated agent is recognised by its session header', () => {
  const { isDelegatedAgent, dialectApplies } = _internal
  const agent = (header) => ({ session: { header } })
  // dsh stamps BOTH when the subagent driver creates a child
  // (packages/subagent/subagent/src/child-agent.ts:139-155); either is enough.
  assert.equal(isDelegatedAgent(agent({ origin: 'subagent' })), true)
  assert.equal(isDelegatedAgent(agent({ origin: 'subagent', delegationDepth: 1 })), true)
  assert.equal(isDelegatedAgent(agent({ delegationDepth: 1 })), true, 'a nested child without the origin flag still counts')
  assert.equal(isDelegatedAgent(agent({ delegationDepth: 2 })), true)
  // a root session carries neither
  assert.equal(isDelegatedAgent(agent({})), false)
  assert.equal(isDelegatedAgent(agent({ delegationDepth: 0 })), false)
  assert.equal(isDelegatedAgent(agent({ origin: 'user' })), false)
  // unknown shapes are NEVER delegated: keeping the dialect is the helpful side
  assert.equal(isDelegatedAgent(undefined), false)
  assert.equal(isDelegatedAgent(null), false)
  assert.equal(isDelegatedAgent({}), false)
  assert.equal(isDelegatedAgent({ session: {} }), false)
  assert.equal(isDelegatedAgent({ session: { header: null } }), false)
  assert.equal(isDelegatedAgent({ get session() { throw new Error('nope') } }), false)
  // default ON: both a root agent and a delegated one participate
  assert.equal(dialectApplies({ subagentDialect: true }, agent({ origin: 'subagent' })), true)
  assert.equal(dialectApplies({ subagentDialect: true }, agent({})), true)
  assert.equal(dialectApplies(undefined, agent({ origin: 'subagent' })), true, 'an absent dialect object must never suppress')
})

test('subagent switch: OFF keeps the dialect to the main agent', () => {
  const { dialectApplies } = _internal
  const main = { session: { header: {} } }
  const sub = { session: { header: { origin: 'subagent' } } }
  const nested = { session: { header: { delegationDepth: 2 } } }
  assert.equal(dialectApplies({ subagentDialect: false }, main), true, 'the main agent always keeps it')
  assert.equal(dialectApplies({ subagentDialect: false }, sub), false)
  assert.equal(dialectApplies({ subagentDialect: false }, nested), false)
  assert.equal(dialectApplies({ subagentDialect: false }, undefined), true, 'unknown agent = main agent = dialect on')
  // the card exposes the switch on the SAME row (writeField -> this row's Config)
  const client = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  assert.match(client, /var subagents = snap\.value\.subagentDialect !== false;/)
  assert.match(client, /writeField\("subagentDialect", false\)/)
  assert.match(client, /writeField\("subagentDialect", true\)/)
  for (const key of ['sub.label', 'sub.hint']) {
    const occurrences = [...client.matchAll(new RegExp('"' + key.replace(/\./g, '\\.') + '":', 'g'))].length
    assert.ok(occurrences >= 21, key + ' must exist in all 21 dictionaries, saw ' + occurrences)
  }
  // every dialect consumer asks the SAME gate, with its own agent
  const src = hostWiring()
  assert.match(src, /dialectApplies\(dialect, assembleContext && assembleContext\.agent\)/, 'prompt assembly')
  assert.match(src, /dialectApplies\(dialect, exec && exec\.agent\)/, 'dispatch + failure faces')
  assert.match(src, /dialectApplies\(dialect, execution && execution\.agent\)/, 'the shell-env fact')
  assert.match(src, /const applies = dialectApplies\(dialect, assembleContext && assembleContext\.agent\)/)
  // the post-execute early exit RETURNS the downstream promise: swallowing it
  // would hand the caller `undefined` instead of the decision
  assert.match(src, /if \(!dialectApplies\(dialect, exec && exec\.agent\)\) return next\(\)/)
  assert.doesNotMatch(src, /\{ next\(\); return \}/, 'a waterfall listener never drops its chain')
})

test('subagent switch: a missing key defaults to ON', () => {
  const src = hostWiring()
  // declared volatile with default true on the row Config
  assert.match(src, /subagentDialect: Schema\.boolean\(\)\.default\(true\)\.volatile\(\)/)
  // the live reader keeps the opt-out semantics (only an explicit false turns it off)
  assert.match(src, /subagentDialect: valueOf\(config\.subagentDialect\) !== false/)
  // and the no-Config fallback keeps delegations covered
  assert.match(src, /subagentDialect: true/)
})

// ── issue #11: the ONE bash resolution chain, and the two hard rules ─────────

/** A case-insensitive fake filesystem for the resolver tests. */
function fakeIo(files, options = {}) {
  const norm = (value) => String(value).replace(/\\/g, '/').toLowerCase()
  const set = new Set(files.map(norm))
  return {
    exists: (path) => set.has(norm(path)),
    defaults: () => options.defaults ?? [],
    pathBashCandidates: () => options.path ?? [],
    gitReverseCandidates: () => options.reverse ?? [],
    execPathBashCandidates: () => options.execPath ?? [],
    registryBashCandidates: () => options.registry ?? [],
    gitVersion: options.version ?? (() => 'git version 2.54.0.windows.1'),
    uname: options.uname ?? (() => 'MINGW64_NT-10.0-22631'),
  }
}
/** A complete, valid Git for Windows tree at `root`. */
const gitTree = (root) => [
  root + '/bin/bash.exe', root + '/cmd/git.exe', root + '/usr/bin/bash.exe', root + '/mingw64',
]

test('bash resolution: explicit setting wins, and a rejected explicit value is never substituted', async () => {
  const { resolveGitBash } = await import('../src/bash-path.js')
  // explicit + valid → used, whatever the defaults say
  const good = resolveGitBash({ configured: 'Q:/Git/bin/bash.exe', io: fakeIo(gitTree('Q:/Git'), { defaults: ['C:/Program Files/Git/bin/bash.exe'] }) })
  assert.equal(good.ok, true)
  assert.equal(good.path, 'Q:/Git/bin/bash.exe')
  assert.equal(good.source, 'configured')
  // explicit + invalid → FAIL, and the chain does NOT continue into a default:
  // the user's answer is the answer (and no other shell is substituted).
  const bad = resolveGitBash({ configured: 'Q:/Git/bin/bash.exe', io: fakeIo(gitTree('C:/Program Files/Git'), { defaults: ['C:/Program Files/Git/bin/bash.exe'] }) })
  assert.equal(bad.ok, false, 'an explicit-but-broken path must fail, not silently resolve elsewhere')
  assert.equal(bad.path, '', 'the failure carries NO substitute interpreter')
  assert.equal(bad.tried.length, 1)
  assert.equal(bad.tried[0].code, 'missing')
})

test('bash resolution: defaults, then PATH — with the WSL traps rejected on the way', async () => {
  const { resolveGitBash } = await import('../src/bash-path.js')
  // empty setting → the historical default still resolves first
  const byDefault = resolveGitBash({ configured: '', io: fakeIo(gitTree('C:/Program Files/Git'), { defaults: ['C:/Program Files/Git/bin/bash.exe'] }) })
  assert.equal(byDefault.ok, true)
  assert.equal(byDefault.source, 'default')
  // default missing → PATH, after refusing System32's WSL starter and the
  // WindowsApps alias (System32 is always on PATH and sorts first)
  const byPath = resolveGitBash({
    configured: '',
    io: fakeIo(gitTree('Q:/Git'), {
      defaults: ['C:/Program Files/Git/bin/bash.exe'],
      path: ['C:/Windows/System32/bash.exe', 'C:/Users/x/AppData/Local/Microsoft/WindowsApps/bash.exe', 'C:/tools/msys64/usr/bin/bash.exe', 'C:/tools/cygwin/bin/bash.exe', 'Q:/Git/bin/bash.exe'],
    }),
  })
  assert.equal(byPath.ok, true)
  assert.equal(byPath.path, 'Q:/Git/bin/bash.exe')
  assert.equal(byPath.source, 'path')
  assert.deepEqual(byPath.tried.map((row) => row.code), ['missing', 'rejected-shell', 'rejected-shell', 'rejected-shell', 'rejected-shell'])
  // the git.exe reverse lookup and the registry PATH are the last two steps
  const byReverse = resolveGitBash({ configured: '', io: fakeIo(gitTree('D:/Tools/Git'), { reverse: ['D:/Tools/Git/bin/bash.exe'] }) })
  assert.equal(byReverse.ok, true)
  assert.equal(byReverse.source, 'path-git')
  const byRegistry = resolveGitBash({ configured: '', io: fakeIo(gitTree('E:/Git'), { registry: ['E:/Git/bin/bash.exe'] }) })
  assert.equal(byRegistry.ok, true)
  assert.equal(byRegistry.source, 'registry')
})

// ── issue #13: shimmed Git layouts (Scoop, portable) and the lazy tier ──────

test('bash resolution: `git --exec-path` covers Scoop layouts the PATH tiers cannot see (issue #13)', async () => {
  const { resolveGitBash, execPathBashCandidates } = await import('../src/bash-path.js')
  // The reporter's machine: Git under E:/Scoop/apps/git/2.56.0 (ucrt64
  // runtime), only SHIMS on PATH — no bash.exe anywhere on it, and the shim
  // directory is neither <root>/cmd nor <root>/bin, so every pre-existing
  // tier probes dead air. The real git still reports its home.
  const scoop = 'E:/Scoop/apps/git/2.56.0'
  const scoopTree = [
    ...gitTree(scoop).filter((p) => !p.endsWith('/mingw64')), // ucrt64 layout: no mingw64/
    scoop + '/ucrt64', scoop + '/usr/bin/msys-2.0.dll',
  ]
  // pure root-finder: ucrt64, mingw64 and the old flat libexec layouts
  const exists = (path) => scoopTree.concat(['C:/msys64/usr/bin/bash.exe']).map((p) => p.toLowerCase()).includes(path.toLowerCase())
  assert.deepEqual(execPathBashCandidates(scoop + '/ucrt64/libexec/git-core', exists), [scoop + '/bin/bash.exe'])
  assert.deepEqual(execPathBashCandidates(scoop + '/mingw64/libexec/git-core', exists), [scoop + '/bin/bash.exe'])
  // the OLD flat layout: --exec-path is <root>/libexec/git-core, one level up
  const flatTree = gitTree('C:/Git')
  const flatExists = (path) => flatTree.map((p) => p.toLowerCase()).includes(path.toLowerCase())
  assert.deepEqual(execPathBashCandidates('C:/Git/libexec/git-core', flatExists), ['C:/Git/bin/bash.exe'])
  // MSYS2's git reports <msys64>/usr/libexec/git-core: the root has bash but
  // NO cmd/git.exe, so the pair requirement never fires
  assert.deepEqual(execPathBashCandidates('C:/msys64/usr/libexec/git-core', exists), [])
  // garbage / absent input is inert
  assert.deepEqual(execPathBashCandidates(undefined, exists), [])
  assert.deepEqual(execPathBashCandidates('', exists), [])
  assert.deepEqual(execPathBashCandidates('E:/', exists), [])
  // the full chain: shims on PATH (bash.exe missing there), nothing in
  // defaults or reverse, the exec-path tier finds the real install
  const verdict = resolveGitBash({
    configured: '',
    io: fakeIo(scoopTree, {
      defaults: ['C:/Program Files/Git/bin/bash.exe'],
      path: ['E:/Scoop/shims/bash.exe', 'C:/WINDOWS/system32/bash.exe'],
      execPath: [scoop + '/bin/bash.exe'],
    }),
  })
  assert.equal(verdict.ok, true, 'the Scoop install resolves without any manual bashPath')
  assert.equal(verdict.source, 'exec-path')
  assert.equal(verdict.path, scoop + '/bin/bash.exe')
  // and the exec-path tier still refuses a tree that fails the fingerprint
  const vetoed = resolveGitBash({
    configured: '',
    io: fakeIo(scoopTree, { defaults: [], path: [], execPath: [scoop + '/bin/bash.exe'], uname: () => 'Linux' }),
  })
  assert.equal(vetoed.ok, false, 'a WSL bash reached through exec-path is still refused')
  assert.equal(vetoed.tried[0].code, 'not-git-bash')
})

test('bash resolution: the explicit tier is LAZY, never frozen at apply time (issue #13)', async () => {
  const { rowBashPath } = await import('../src/index.js')
  const { effectiveConfiguredBashPath } = await import('../src/bash-path.js')
  const src = hostWiring()
  // the freeze itself is gone: no apply()-time const snapshot of the merged tier
  assert.doesNotMatch(src, /const configuredBashPath = effectiveConfiguredBashPath\(/, 'the merged explicit tier must not be frozen (issue #13)')
  assert.doesNotMatch(src, /const bashResolution = resolveGitBashCached\(/, 'the boot verdict must not be frozen (issue #13)')
  // every consumer reads through the lazy reader instead
  assert.match(src, /const readConfiguredBashPath = \(\) => effectiveConfiguredBashPath\(executorConfiguredBashPath\(ctx\), rowBashPath\(config\)\)/)
  assert.match(src, /const readBashResolution = \(\) => resolveGitBashCached\(\{ configured: readConfiguredBashPath\(\) \}\)/)
  // the own row's live value comes from apply()'s config (volatile refs), not
  // the settings-service detour that reads '' before the service is injected
  assert.match(src, /rowBashPath\(config\)/)
  assert.doesNotMatch(src, /settingsBashPath\(ctx\)/, 'the settings detour is retired from the host half')
  // Routine status reads share the live-path-keyed resolver cache. Only an
  // explicit popup recheck bypasses it.
  assert.match(src, /const read = \(fresh = false\) => \{/)
  assert.match(src, /resolveGitBashCached\(\{ configured: readConfiguredBashPath\(\), fresh \}\)/)
  assert.match(src, /searchParams\.get\('fresh'\) === '1'/)
  const client = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  assert.match(client, /API_PATH \+ "\?fresh=1"/)
  // a boot failure with an EMPTY explicit tier is not final: the settle poll
  // re-reads and notifies the adoptions
  assert.match(src, /printBashResolution\('settled', settled\)/)
  assert.match(src, /onBashSettled\(\(resolution\) => \{/)
  // rowBashPath: volatile ref OR plain value OR absent config — never throws
  assert.equal(rowBashPath({ bashPath: { get: () => 'Q:/Git/bin/bash.exe' } }), 'Q:/Git/bin/bash.exe')
  assert.equal(rowBashPath({ bashPath: 'Q:/Git/bin/bash.exe' }), 'Q:/Git/bin/bash.exe')
  assert.equal(rowBashPath({ bashPath: '  ' }), '')
  assert.equal(rowBashPath(undefined), '')
  assert.equal(rowBashPath({ get bashPath() { throw new Error('nope') } }), '')
  // and the merged tier still prefers the executor row's own config
  assert.equal(effectiveConfiguredBashPath('E:/exec/bin/bash.exe', 'E:/row/bin/bash.exe'), 'E:/exec/bin/bash.exe')
  assert.equal(effectiveConfiguredBashPath('', 'E:/row/bin/bash.exe'), 'E:/row/bin/bash.exe')
})

test('bash resolution cache reuses a verdict until the configured path changes or refresh is explicit', async () => {
  const { resolveGitBashCached, resetGitBashMemo } = await import('../src/bash-path.js')
  resetGitBashMemo()
  let probes = 0
  const base = fakeIo(gitTree('Q:/Git'))
  const io = new Proxy(base, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver)
      if (typeof value !== 'function') return value
      return (...args) => { probes++; return value(...args) }
    },
  })
  try {
    const first = resolveGitBashCached({ configured: 'Q:/Git/bin/bash.exe', platform: 'win32', io })
    const afterFirst = probes
    assert.equal(first.ok, true)
    assert.ok(afterFirst > 0)
    const reused = resolveGitBashCached({ configured: 'Q:/Git/bin/bash.exe', platform: 'win32', io: new Proxy({}, { get() { throw Error('cached result must not probe') } }) })
    assert.equal(reused, first)
    assert.equal(probes, afterFirst)

    const changed = resolveGitBashCached({ configured: 'R:/Git/bin/bash.exe', platform: 'win32', io })
    assert.equal(changed.ok, false)
    assert.ok(probes > afterFirst, 'a changed configured path resolves immediately')

    const beforeRefresh = probes
    resolveGitBashCached({ configured: 'Q:/Git/bin/bash.exe', platform: 'win32', io, fresh: true })
    assert.ok(probes > beforeRefresh, 'an explicit refresh bypasses the memo')

    const originalNow = Object.getOwnPropertyDescriptor(globalThis.performance, 'now')
    let now = 10_000
    Object.defineProperty(globalThis.performance, 'now', { configurable: true, value: () => now })
    try {
      resetGitBashMemo()
      const missing = resolveGitBashCached({ configured: 'R:/Git/bin/bash.exe', platform: 'win32', io })
      const afterMissing = probes
      assert.equal(missing.ok, false)
      now += 29_999
      assert.equal(resolveGitBashCached({ configured: 'R:/Git/bin/bash.exe', platform: 'win32', io }), missing)
      assert.equal(probes, afterMissing, 'a negative resolution is reused during its short TTL')
      now += 1
      const retried = resolveGitBashCached({ configured: 'R:/Git/bin/bash.exe', platform: 'win32', io })
      assert.equal(retried.ok, false)
      assert.notEqual(retried, missing)
      assert.ok(probes > afterMissing, 'a negative resolution expires so a changed environment can recover')

      resetGitBashMemo()
      let slowProbes = 0
      const slowBase = fakeIo(gitTree(''))
      const slowIo = new Proxy(slowBase, {
        get(target, key, receiver) {
          const value = Reflect.get(target, key, receiver)
          if (typeof value !== 'function') return value
          return (...args) => {
            slowProbes++
            if (slowProbes === 1) now += 31_000
            return value(...args)
          }
        },
      })
      const slowMissing = resolveGitBashCached({ configured: 'S:/Git/bin/bash.exe', platform: 'win32', io: slowIo })
      const afterSlow = slowProbes
      assert.equal(slowMissing.ok, false)
      assert.equal(resolveGitBashCached({ configured: 'S:/Git/bin/bash.exe', platform: 'win32', io }), slowMissing,
        'the negative TTL starts after a slow synchronous probe finishes')
      assert.equal(slowProbes, afterSlow)
      now += 29_999
      assert.equal(resolveGitBashCached({ configured: 'S:/Git/bin/bash.exe', platform: 'win32', io }), slowMissing)
      assert.equal(slowProbes, afterSlow)
      const beforeSlowRetry = probes
      now += 1
      assert.notEqual(resolveGitBashCached({ configured: 'S:/Git/bin/bash.exe', platform: 'win32', io }), slowMissing)
      assert.ok(probes > beforeSlowRetry)
    } finally {
      if (originalNow) Object.defineProperty(globalThis.performance, 'now', originalNow)
      else delete globalThis.performance.now
    }
  } finally {
    resetGitBashMemo()
  }
})

test('executor row lookup reads entries() only (dsh >=0.2.2-rc.1 subtree layout)', async () => {
  const { executorConfiguredBashPath } = await import('../src/bash-path.js')
  const row = (bashPath) => ({ options: { id: 'gitbash-executor', config: bashPath === undefined ? {} : { bashPath } } })
  // The bundle-inserted row lives in the OWNING PLUGIN'S SUBTREE: resolve(id)
  // throws from the root tree forever. entries() iterates subtrees, so it is
  // the only read path; a root-only resolve() answer is deliberately ignored.
  const rootCtx = { loader: { resolve: (id) => (id === 'gitbash-executor' ? row('D:/root/bin/bash.exe') : undefined) } }
  assert.equal(executorConfiguredBashPath(rootCtx), '', 'resolve() must no longer supply the explicit tier')
  const subtreeCtx = {
    loader: {
      resolve: () => { throw new Error('cannot resolve entry gitbash-executor') },
      entries: function* () { yield row('E:/scoop/apps/git/2.56.0/bin/bash.exe') },
    },
  }
  assert.equal(executorConfiguredBashPath(subtreeCtx), 'E:/scoop/apps/git/2.56.0/bin/bash.exe')
  // an empty string on the row is a REAL answer (= automatic chain), not a miss
  assert.equal(executorConfiguredBashPath({ loader: { entries: function* () { yield row('') } } }), '')
  // the row genuinely absent (disabled / not inserted) reads ''
  const absentCtx = { loader: { entries: function* () { yield { options: { id: 'gitbash-shell', config: {} } } } } }
  assert.equal(executorConfiguredBashPath(absentCtx), '')
  // no loader / broken entries never throw
  assert.equal(executorConfiguredBashPath({}), '')
  assert.equal(executorConfiguredBashPath({ loader: { resolve: () => row('F:/x/bin/bash.exe'), entries: () => { throw new Error('boom') } } }), '')
})

test('minimal PTY shellPath rides the resolution chain; unresolved keeps the visible default (issue #15)', async () => {
  const { minimalPluginsFor } = await import('../src/compositions.js')
  const { minimalPtyBashPath } = await import('../src/index.js')
  const src = hostWiring()
  const shellPathOf = (plugins) => plugins
    .find((row) => row.id === 'persistent-shell').config
    .find((row) => row.id === 'terminal-bash').config.shellPath
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  try {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    // the reporter's layout: Git on a custom drive — the PTY spawns the
    // RESOLVED binary (the hardcoded DEFAULT_GIT_BASH was the whole bug)
    assert.equal(shellPathOf(minimalPluginsFor({ bashPath: 'D:/git/Git/bin/bash.exe' })), 'D:/git/Git/bin/bash.exe')
    // an unresolved chain (or a blank one) keeps the historical default: a
    // VISIBLE spawn failure, never a substitute shell (the two hard rules)
    for (const bashPath of [undefined, '', null]) {
      assert.equal(shellPathOf(minimalPluginsFor({ bashPath })), 'C:/Program Files/Git/bin/bash.exe', 'unresolved keeps the visible default (' + String(bashPath) + ')')
    }
    // Explicitly simulate the non-Windows branch, even on a Windows runner.
    Object.defineProperty(process, 'platform', { value: 'linux' })
    assert.equal(shellPathOf(minimalPluginsFor({ bashPath: 'D:/git/Git/bin/bash.exe' })), '/bin/bash')
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
  // the reader adapter: only a VERIFIED resolution passes; a failed verdict,
  // a throwing reader or a missing one degrades to the visible default
  assert.equal(minimalPtyBashPath(() => ({ ok: true, path: 'D:/git/Git/bin/bash.exe' })), 'D:/git/Git/bin/bash.exe')
  assert.equal(minimalPtyBashPath(() => ({ ok: true, path: '' })), undefined)
  assert.equal(minimalPtyBashPath(() => ({ ok: false, path: '', tried: [] })), undefined)
  assert.equal(minimalPtyBashPath(() => { throw new Error('boom') }), undefined)
  assert.equal(minimalPtyBashPath(), undefined)
  // the wiring: the row is fed from the SAME lazy chain the executor uses —
  // the explicit tier first (not the bare automatic chain), read per
  // registration, never frozen at apply time
  assert.match(src, /minimalPluginsFor\(\{ bashPath: minimalPtyBashPath\(readBashResolution\), hostExtras \}\)/)
  assert.match(src, /await runDeclarativeEra\(ctx, presetIds, \(\) => liveSettings\.suppressPeerCordis\(\), readBashResolution, \(\) => liveSettings\.variantPresets\(\)\)/)
})

test('bash resolution: ONLY Git for Windows counts — WSL, MSYS2, Cygwin and non-Windows git are refused', async () => {
  const { resolveGitBash, rejectedBashMarker } = await import('../src/bash-path.js')
  // the blacklist is a location rule, applied before any filesystem probe
  assert.equal(rejectedBashMarker('C:/Windows/System32/bash.exe'), 'system32')
  assert.equal(rejectedBashMarker('C:/Users/x/AppData/Local/Microsoft/WindowsApps/bash.exe'), 'windowsapps')
  assert.equal(rejectedBashMarker('C:/tools/msys64/usr/bin/bash.exe'), 'msys')
  assert.equal(rejectedBashMarker('C:/tools/cygwin64/bin/bash.exe'), 'cygwin')
  assert.equal(rejectedBashMarker('C:/Users/x/AppData/Local/wsl/bash.exe'), 'wsl')
  assert.equal(rejectedBashMarker('Q:/Git/bin/bash.exe'), undefined)
  // a WSL bash dressed in a Git-like tree still fails the `uname -s` veto
  const wslUname = resolveGitBash({ configured: '', io: fakeIo(gitTree('Q:/Git'), { defaults: ['Q:/Git/bin/bash.exe'], uname: () => 'Linux' }) })
  assert.equal(wslUname.ok, false)
  assert.equal(wslUname.path, '', 'a WSL bash must never be returned')
  assert.equal(wslUname.tried[0].code, 'not-git-bash')
  for (const uname of ['MSYS_NT-10.0-22631', 'CYGWIN_NT-10.0', 'Darwin']) {
    const verdict = resolveGitBash({ configured: '', io: fakeIo(gitTree('Q:/Git'), { defaults: ['Q:/Git/bin/bash.exe'], uname: () => uname }) })
    assert.equal(verdict.ok, false, uname + ' is not Git Bash')
  }
  assert.equal(resolveGitBash({ configured: '', io: fakeIo(gitTree('Q:/Git'), { defaults: ['Q:/Git/bin/bash.exe'], uname: () => 'MINGW64_NT-10.0-22631' }) }).ok, true)
  assert.equal(resolveGitBash({ configured: '', io: fakeIo(gitTree('Q:/Git'), { defaults: ['Q:/Git/bin/bash.exe'], uname: () => 'MINGW32_NT-10.0' }) }).ok, true)
  // the git version fingerprint must carry `.windows`; custom builds may replace
  // the trailing `.1` with a hyphenated suffix (issue #39)
  for (const version of ['git version 2.54.0.windows.1', 'git version 2026.01.12.windows-dceep']) {
    assert.equal(
      resolveGitBash({ configured: '', io: fakeIo(gitTree('Q:/Git'), { defaults: ['Q:/Git/bin/bash.exe'], version: () => version }) }).ok,
      true,
      'Git for Windows version: ' + version,
    )
  }
  const notWindowsGit = resolveGitBash({ configured: '', io: fakeIo(gitTree('Q:/Git'), { defaults: ['Q:/Git/bin/bash.exe'], version: () => 'git version 2.43.0' }) })
  assert.equal(notWindowsGit.ok, false)
  assert.equal(notWindowsGit.tried[0].code, 'not-windows-git')
  const lookalike = resolveGitBash({ configured: '', io: fakeIo(gitTree('Q:/Git'), { defaults: ['Q:/Git/bin/bash.exe'], version: () => 'git version 2.54.0.windowsfoo' }) })
  assert.equal(lookalike.ok, false, 'a bare .windows prefix without a separator is not a Git for Windows marker')
  assert.equal(lookalike.tried[0].code, 'not-windows-git')
  // …and the Git layout itself must be complete
  for (const missing of ['Q:/Git/usr/bin/bash.exe', 'Q:/Git/cmd/git.exe']) {
    const io = fakeIo(gitTree('Q:/Git').filter((path) => path !== missing), { defaults: ['Q:/Git/bin/bash.exe'] })
    assert.equal(resolveGitBash({ configured: '', io }).ok, false, 'incomplete Git tree: missing ' + missing)
  }
})

test('bash resolution: everything fails -> a report with the chain, the fix and NO fallback', async () => {
  const { resolveGitBash, bashResolutionReport, GIT_BASH_DOWNLOAD_URL } = await import('../src/bash-path.js')
  const verdict = resolveGitBash({
    configured: '',
    io: fakeIo([], { defaults: ['C:/Program Files/Git/bin/bash.exe'], path: ['C:/Windows/System32/bash.exe'] }),
  })
  assert.equal(verdict.ok, false)
  assert.equal(verdict.path, '')
  const report = bashResolutionReport(verdict)
  assert.ok(report.includes('never falls back to PowerShell'), 'the report states the design: ' + report)
  assert.ok(report.includes('C:/Program Files/Git/bin/bash.exe'), 'the report lists every probed location')
  assert.ok(report.includes('Settings') || report.includes('settings'), 'the report says where to fix it')
  assert.ok(report.includes(GIT_BASH_DOWNLOAD_URL), 'the report links the download')
  assert.ok(report.includes('only Git for Windows'), 'the report says what IS accepted')
  // an explicit failure names the configured value instead of a default
  const explicit = resolveGitBash({ configured: 'Q:/nope/bin/bash.exe', io: fakeIo([]) })
  assert.ok(bashResolutionReport(explicit).includes('Q:/nope/bin/bash.exe'))
})

test('no-fallback guards: the plugin never swaps in another shell (patch + executor source)', () => {
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  // ROUTE B (v0.39.0): the patch no longer withdraws pwsh-sandbox at all —
  // the official PowerShell executor keeps its place, so there is no
  // substitution left to gate on bash health. The patch is ADDITIVE ONLY.
  assert.doesNotMatch(patch, /pwsh-sandbox/, 'the official executor row is never touched')
  assert.doesNotMatch(patch, /gitbash-executor/, 'no executor row is inserted (the executor is a private runtime instance now)')
  assert.doesNotMatch(patch, /disabled: true/, 'the additive patch disables nothing')
  assert.doesNotMatch(patch, /bashPath: "C:\/Program Files\/Git\/bin\/bash\.exe"/, 'no hard-coded C: default survives in the patch')
  assert.match(patch, /- insert:/, 'the patch stays purely additive')
  const shell = readFileSync(new URL('../src/shell.js', import.meta.url), 'utf8')
  // Only the PROGRAM itself is inspected: comments explain the surrounding
  // history (and legitimately mention the shipped pwsh executor it replaces).
  const shellCode = shell.replace(/^\s*\*.*$/gm, '').replace(/^\s*\/\/.*$/gm, '')
  for (const needle of ['pwsh.exe', 'powershell.exe', 'cmd.exe', 'wsl.exe', "'bash'", '"bash"']) {
    assert.ok(!shellCode.includes(needle), 'src/shell.js must not spawn a substitute shell: ' + needle)
  }
  assert.ok(!/\/bin\/bash(?!\.exe)/.test(shellCode.replace(/DEFAULT_GIT_BASH = '[^']*'/g, '')), 'no bare POSIX bash path survives')
  assert.match(shell, /requireBashPath\(\)/, 'every argv goes through the resolved-path guard')
  // the guard THROWS on an unresolved bash instead of returning something runnable
  assert.match(shell, /if \(!resolution\.ok\) \{\s*throw new Error\('dsh-gitbash-shell: no Git for Windows bash found/)
  // Full variants preserve official platform gates. On Windows that pwsh-only
  // face receives the private Git Bash tool; keeping PowerShell is NOT a
  // fallback for an unresolved bash, which still throws through the guard above.
  const compositions = readFileSync(new URL('../src/compositions.js', import.meta.url), 'utf8')
  assert.match(compositions, /const bashDisabled = win/)
  assert.match(compositions, /const pwshDisabled = !win/)
})

test('missing-bash popup: registered globally, win32-only, once per boot, with both actions', () => {
  const src = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  assert.match(src, /slots\.inject\("shell\.overlay", function \(\) \{/)
  assert.match(src, /id: "gitbash-shell:bash-missing"/)
  assert.match(src, /var API_PATH = "dsh-gitbash-shell\/api\/status";/, 'mount-relative route (dsh serves the shell with <base href="./">)')
  assert.match(src, /data\.platform !== "win32" \|\| data\.ok !== false/, 'win32-only, and only when resolution failed')
  assert.match(src, /window\.sessionStorage\.getItem\(DISMISS_KEY\)/, 'per-boot dismissal')
  assert.match(src, /window\.open\(status\.downloadUrl/, 'the download action')
  assert.match(src, /form\.set\("bashPath", draft\.trim\(\)\)/, 'the inline editor writes the settings field')
  // the fetch happens in an effect, never cached at apply time (apply cannot
  // see the services yet on some boots — family lesson)
  assert.match(src, /useEffect\(function \(\) \{\s*var alive = true;/, 'the probe runs per mount, not at apply')
  for (const key of ['bashmiss.title', 'bashmiss.body', 'bashmiss.tried', 'bashmiss.download', 'bashmiss.where', 'bashmiss.close']) {
    const occurrences = [...src.matchAll(new RegExp('"' + key.replace(/\./g, '\\.') + '":', 'g'))].length
    assert.ok(occurrences >= 21, key + ' must exist in all 21 dictionaries, saw ' + occurrences)
  }
  const zh = [...src.matchAll(/"bashmiss\.body": ("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]))
  assert.ok(zh[0].includes('不会回退到 PowerShell'), 'the zh copy fixes the design, not just the symptom')
  assert.ok(zh[1].includes('never falls back to PowerShell'), 'the en copy says the same')
})

test('bash status route + capability expose the verdict to the client and to peers', () => {
  const src = hostWiring()
  const pathSrc = readFileSync(new URL('../src/path-dialect.js', import.meta.url), 'utf8')
  assert.match(src, /ctx\.inject\(\['webServer'\]/, 'the route is an optional service, never a hard inject')
  assert.match(src, /const route = '\/dsh-gitbash-shell\/api\/status'/)
  assert.match(src, /wctx\.webServer\.register\(\{ kind: 'prefix', path: route, handler \}\)/)
  // the capability keeps `bashPath` for existing peers and adds the verdict.
  // Getters since issue #13: a frozen snapshot at apply() time disagreed with
  // the executor's own lazy resolution (same boot, opposite verdicts).
  assert.match(src, /const gitBashCapability = \{/)
  assert.match(src, /get ok\(\) \{ return readBashResolution\(\)\.ok \}/)
  assert.match(src, /get tried\(\) \{ return readBashResolution\(\)\.tried \}/)
  // v0.35.1: peers drop the roster suffix while the inline patch is live.
  assert.match(src, /get inlinePatched\(\) \{ return process\.platform === 'win32' \}/)
  // v0.40.3: the capability answers the masking layer's EXACT pwsh verdict,
  // and the live reader is declared before the capability (getter reach).
  assert.match(src, /get pwshToolEnabled\(\) \{ return liveSettings\.pwshTool\(\) === true \}/)
  const capabilityIdx = src.indexOf('const gitBashCapability = {')
  const readerIdx = src.indexOf('const liveSettings = makeLiveReader(ctx, config)')
  assert.ok(readerIdx !== -1 && readerIdx < capabilityIdx, 'liveSettings precedes gitBashCapability so the pwshToolEnabled getter cannot hit a TDZ read')
  assert.match(src, /downloadUrl: GIT_BASH_DOWNLOAD_URL,/)
  // ONE resolver for the executor and the translation layer (issue #11's split)
  assert.match(pathSrc, /const resolution = resolveGitBashCached\(\{ configured: cacheKey \}\)/)
  assert.match(src, /buildTranslateEnv\(readConfiguredBashPath\(\)\)/, 'the path map reads the LIVE explicit tier')
  const shell = readFileSync(new URL('../src/shell.js', import.meta.url), 'utf8')
  assert.match(shell, /resolveGitBashCached\(\{ configured \}\)/, 'the executor resolves through the same shared memo')
})

test('write verdicts: a host REFUSAL never reads as "saved" (no silent false success)', () => {
  const src = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  // the popup: the boolean IS the verdict
  assert.match(src, /if \(accepted === true\) \{ setSaved\(true\); return; \}/, 'the popup honours the accepted boolean')
  assert.match(src, /setSaved\(false\);\s*\n\s*setSaveError\(t\("error"\) \+ ": " \+ t\("bash\.saveFailed"\)\);/,
    'a refusal renders an explicit failure line')
  assert.match(src, /saveError !== "" \? E\("p", \{ className: "gb-error" \}, saveError\) : null/)
  // the card: same verdict, and the save button no longer claims success unconditionally
  assert.match(src, /writeField\(key, next\)[\s\S]{0,400}if \(accepted !== true\) \{/, 'writeField checks the verdict')
  assert.match(src, /if \(accepted !== true\) \{[\s\S]{0,120}setError\(t\("error"\) \+ ": " \+ t\("bash\.saveFailed"\)\);/)
  assert.match(src, /writeField\("bashPath", bashDraft\.trim\(\)\)\.then\(function \(accepted\) \{ setBashSaved\(accepted === true\); \}\)/)
  assert.doesNotMatch(src, /writeField\("bashPath", bashDraft\.trim\(\)\); setBashSaved\(true\);/, 'the old unconditional success is gone')
  // a missing seat is a refusal too — never a pretend success
  assert.match(src, /if \(!scope \|\| typeof scope\.set !== "function"\) \{/)
  assert.match(src, /if \(!form \|\| typeof form\.set !== "function"\) \{/)
  // and the failure copy exists in every shipped dictionary
  const copies = [...src.matchAll(/"bash\.saveFailed": ("(?:[^"\\]|\\.)*")/g)].map((match) => JSON.parse(match[1]))
  assert.equal(copies.length, 21, 'one failure copy per shipped dictionary')
  assert.ok(copies[0].includes('宿主拒绝'), 'zh says the host refused: ' + copies[0])
  assert.ok(copies[1].includes('host refused'), 'en says the host refused: ' + copies[1])
})

// ── task-25: the official sidebar terminal must not stay on WSL ──────────────

/** A recording stand-in for `ctx.configEditor` (the official write channel). */
function fakeEditor(options = {}) {
  const state = {
    config: {
      ...(options.extra ?? {}),
      ...(options.shell === undefined ? {} : { shell: { ...options.shell } }),
    },
  }
  const calls = []
  const row = () => ({
    entry: { options: { id: 'terminal-controller' } },
    override: options.shellInherited === true ? {} : structuredClone(state.config),
    inherited: options.shellInherited === true ? structuredClone(state.config) : {},
  })
  return {
    calls,
    state,
    configuration: () => (options.rowAbsent === true ? [] : [row()]),
    edit: async (entry, change) => {
      if (options.fail === true) throw new Error('the editor refused this write')
      const next = change(structuredClone(state.config))
      calls.push(next)
      // `sticky: false` simulates a write the row never picked up.
      if (options.sticky !== false) state.config = next
    },
  }
}

test('sidebar terminal: an unset shell is adopted with the official bash profile', async () => {
  const { adoptTerminalShell, terminalAdoptReport, TERMINAL_SHELL_ARGS, TERMINAL_SHELL_NAME } = await import('../src/terminal-shell.js')
  assert.equal(TERMINAL_SHELL_NAME, 'Git Bash', 'the display name is Git Bash, never bare bash (v0.29.1)')
  const editor = fakeEditor({ extra: { scrollback: 1000 } })
  const result = await adoptTerminalShell(editor, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })
  assert.equal(result.status, 'adopted')
  assert.equal(editor.calls.length, 1, 'exactly one write')
  assert.deepEqual(editor.calls[0].shell, { path: 'Q:/Git/bin/bash.exe', name: 'Git Bash', args: ['-i'] })
  // the profile matches the official `profile()` convention for a bash path…
  assert.deepEqual(editor.calls[0].shell.args, TERMINAL_SHELL_ARGS)
  // …and every other row config field survives the merge
  assert.equal(editor.calls[0].scrollback, 1000, 'unrelated config keys are preserved')
  assert.match(terminalAdoptReport(result), /switched to Git Bash/)
  assert.match(terminalAdoptReport(result), /new terminals use it immediately/)
})

test('sidebar terminal: same path is left alone, another path is never overwritten', async () => {
  const { adoptTerminalShell, terminalAdoptReport } = await import('../src/terminal-shell.js')
  // already ours under the right name (case/separator-insensitive) → no write at all
  const same = fakeEditor({ shell: { path: 'q:\\git\\bin\\BASH.EXE', name: 'Git Bash', args: ['-i'] } })
  const unchanged = await adoptTerminalShell(same, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })
  assert.equal(unchanged.status, 'unchanged')
  assert.equal(same.calls.length, 0, 'idempotent: nothing written')
  // an explicit choice (here: the WSL launcher) → log only, never overwrite
  const other = fakeEditor({ shell: { path: 'C:/Windows/System32/bash.exe', name: 'bash', args: ['-i'] } })
  const kept = await adoptTerminalShell(other, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })
  assert.equal(kept.status, 'kept-user-choice')
  assert.equal(other.calls.length, 0, 'a user choice is never overwritten')
  assert.equal(other.state.config.shell.path, 'C:/Windows/System32/bash.exe')
  assert.match(terminalAdoptReport(kept), /NOT adopted/)
  assert.match(terminalAdoptReport(kept), /C:\/Windows\/System32\/bash\.exe/)
  assert.match(terminalAdoptReport(kept), /Settings/, 'the log says how to hand it over')
})

test('sidebar terminal: switch off, non-Windows, unresolved and absent row all stay read-only', async () => {
  const { adoptTerminalShell } = await import('../src/terminal-shell.js')
  const cases = [
    [{ enabled: false, platform: 'win32', resolved: 'Q:/Git/bin/bash.exe' }, 'skip-disabled'],
    [{ enabled: true, platform: 'darwin', resolved: 'Q:/Git/bin/bash.exe' }, 'skip-platform'],
    [{ enabled: true, platform: 'win32', resolved: '' }, 'skip-unresolved'],
  ]
  for (const [input, expected] of cases) {
    const editor = fakeEditor({})
    const result = await adoptTerminalShell(editor, input)
    assert.equal(result.status, expected, JSON.stringify(input))
    assert.equal(editor.calls.length, 0, 'nothing written for ' + expected)
  }
  const absent = fakeEditor({ rowAbsent: true })
  assert.equal((await adoptTerminalShell(absent, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })).status, 'skip-row-absent')
  assert.equal(absent.calls.length, 0)
  // a host without the editor service at all is an expected condition, not a crash
  assert.equal((await adoptTerminalShell(undefined, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })).status, 'skip-row-absent')
})

test('sidebar terminal: a refused or non-sticky write is reported, never claimed as success', async () => {
  const { adoptTerminalShell, terminalAdoptReport } = await import('../src/terminal-shell.js')
  // the editor throws
  const refused = fakeEditor({ fail: true })
  const failed = await adoptTerminalShell(refused, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })
  assert.equal(failed.status, 'write-failed')
  assert.match(failed.detail, /refused this write/)
  assert.match(terminalAdoptReport(failed), /adoption FAILED/)
  // the editor resolves but the row never carries the value (read-back check)
  const notSticky = fakeEditor({ sticky: false })
  const stuck = await adoptTerminalShell(notSticky, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })
  assert.equal(stuck.status, 'write-failed', 'resolving edit() is not proof the write landed')
  assert.match(stuck.detail, /did not stick/)
})

test('sidebar terminal: the host reaches configEditor, never the settings service', () => {
  const src = hostWiring()
  assert.match(src, /ctx\.inject\(\['configEditor'\], \(editorCtx\) => \{/, 'the editor is an optional service')
  assert.match(src, /adoptTerminalShell\(editorCtx\.configEditor, \{/)
  assert.match(src, /enabled: liveSettings\.autoTerminalShell\(\)/, 'the switch gates the write')
  assert.match(src, /resolved: resolution\.ok \? resolution\.path : ''/, 'only a VERIFIED bash is offered — re-read LAZILY per attempt (issue #13)')
  assert.match(src, /terminalAdoptReport\(result\)/)
  assert.doesNotMatch(src, /settings\.update\('terminal'/, 'the settings service cannot write a non-volatile field (measured)')
  // the better-sidebar channel stays independent
  assert.match(src, /adoptSidebarShell\(ctx, resolution\.path/)
  // the switch is declared volatile with default ON on the row Config
  assert.match(src, /autoTerminalShell: Schema\.boolean\(\)\.default\(true\)\.volatile\(\)/)
})

test('sidebar terminal: writes go through the official editor only — no fs path to the profile patch', async () => {
  // v0.41.0: index.js is EXEMPT from the blanket ban — the persistent-terminal
  // bundle adoption legitimately edits the profile patch file, because
  // configEditor can neither see bundle group children nor write a row-level
  // `disabled` (measured, packages/boot/config-editor). Its safety rails are
  // asserted below; the OTHER files stay under the original rule, and the
  // sidebar adopt itself must remain on configEditor.
  const files = ['terminal-shell.js', 'shell.js', 'bash-path.js', 'client.js', 'compositions.js']
  for (const name of files) {
    const code = readFileSync(new URL('../src/' + name, import.meta.url), 'utf8')
    // The profile patch is the USER's file. We reach it only through
    // `configEditor.edit()`, which the official settings UI uses as well; a
    // direct fs write from this repository would race that editor's lock and
    // clobber hand-written comments/rows.
    assert.doesNotMatch(code, /cordis\.patch/, name + ' must not name the profile patch file')
    assert.doesNotMatch(code, /patchPath/, name + ' must not touch the profile patch path')
    const nearFs = /(writeFile|appendFile|writeFileSync|appendFileSync|createWriteStream)[^\n]*\n?[^\n]*patch/i
    assert.doesNotMatch(code, nearFs, name + ' must not fs-write anything patch-shaped')
  }
  // index.js reaches the patch ONLY through the guarded terminal-bundle writer,
  // and the sidebar terminal keeps riding the official editor.
  const indexCode = hostWiring()
  assert.match(indexCode, /adoptTerminalBundlePatch\(/, 'bundle adoption goes through the guarded writer')
  assert.doesNotMatch(indexCode, /adoptTerminalShell\([\s\S]{0,200}(readFile|writeFile)/, 'sidebar adopt must not fs-write')
  const bundle = readFileSync(new URL('../src/terminal-bundle.js', import.meta.url), 'utf8')
  assert.match(bundle, /writeFileAtomic/, 'patch writes go through the atomic writer')
  assert.match(bundle, /roll(ed)? back|rolled back/, 'verification failure rolls back to the previous bytes')
  assert.match(bundle, /QUOTE_DOUBLE|rowFromFragment/, 'written rows keep the hand-written shape')
  assert.match(bundle, /parseDocument/, 'edits preserve comments and !!js via document parsing')
  // the terminal module itself carries no filesystem import at all
  const terminal = readFileSync(new URL('../src/terminal-shell.js', import.meta.url), 'utf8')
  assert.doesNotMatch(terminal, /node:fs|from 'fs'/, 'terminal-shell.js performs no filesystem work')
  assert.match(terminal, /await editor\.edit\(row\.entry, \(raw\) => \(\{ \.\.\.raw, shell: plan\.shell \}\)\)/,
    'the single write site is configEditor.edit()')
  // and the failure path hands the user an executable next step
  assert.match(terminal, /next steps: \(1\)/)
  assert.match(terminal, /turn this plugin\\'s "autoTerminalShell" switch off/, 'log hands over an executable next step')
  // the revert semantics sentence is in the card hint for every language
  const client = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  const hints = [...client.matchAll(/"term\.hint": ("(?:[^"\\]|\\.)*")/g)].map((match) => JSON.parse(match[1]))
  assert.equal(hints.length, 21, 'one hint per dictionary')
  for (const hint of hints) assert.match(hint, /terminal-controller/, 'every hint names the field to delete: ' + hint.slice(0, 40))
  assert.match(hints[0], /只会阻止/, 'zh hint says the switch only stops future writes')
  assert.match(hints[1], /only stops FUTURE writes/)
})

test('sidebar terminal: a historical `bash` label is migrated to Git Bash, then stays put', async () => {
  const { adoptTerminalShell, terminalAdoptReport, planTerminalAdopt } = await import('../src/terminal-shell.js')
  // v0.29.0 wrote `name: 'bash'` — the whole point of v0.29.1 is that an
  // existing install gets renamed WITHOUT touching path or args.
  const editor = fakeEditor({ shell: { path: 'Q:/Git/bin/bash.exe', name: 'bash', args: ['-i'] }, extra: { scrollback: 1000 } })
  const renamed = await adoptTerminalShell(editor, { platform: 'win32', enabled: true, resolved: 'q:\\git\\bin\\bash.exe' })
  assert.equal(renamed.status, 'renamed')
  assert.equal(editor.calls.length, 1, 'exactly one write for the migration')
  assert.deepEqual(editor.calls[0].shell, { path: 'Q:/Git/bin/bash.exe', name: 'Git Bash', args: ['-i'] }, 'only the name changes')
  assert.equal(editor.calls[0].scrollback, 1000, 'unrelated row config preserved')
  assert.equal(editor.state.config.shell.path, 'Q:/Git/bin/bash.exe', 'the path is left exactly as it was')
  assert.match(terminalAdoptReport(renamed), /renamed to "Git Bash"/)
  assert.match(terminalAdoptReport(renamed), /no longer confusable with the WSL candidate/)
  // running again over the migrated row is a no-op (idempotent → patch md5 stable)
  const again = await adoptTerminalShell(editor, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })
  assert.equal(again.status, 'unchanged')
  assert.equal(editor.calls.length, 1, 'no second write after the migration')
  // the pure decision only migrates OUR legacy default name
  const legacy = planTerminalAdopt({
    platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe',
    current: { path: 'Q:/Git/bin/bash.exe', name: 'bash', args: [] },
  })
  assert.equal(legacy.action, 'rename')
  assert.deepEqual(legacy.shell, { path: 'Q:/Git/bin/bash.exe', name: 'Git Bash', args: [] })
  // a rename whose name does not stick is a failure, never a success
  const notSticky = fakeEditor({ shell: { path: 'Q:/Git/bin/bash.exe', name: 'bash', args: ['-i'] }, sticky: false })
  const stuck = await adoptTerminalShell(notSticky, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })
  assert.equal(stuck.status, 'write-failed')
  assert.match(stuck.detail, /name mismatch/)
})

test('sidebar terminal: a name the USER chose is never rewritten', async () => {
  const { adoptTerminalShell, planTerminalAdopt, terminalAdoptReport } = await import('../src/terminal-shell.js')
  // path is ours, but the label is the user's own → read-only, exactly like an
  // explicit shell-path choice. Only v0.29.0's own `bash` default is migrated.
  for (const label of ['My Bash', 'Git', 'Zsh-like', '']) {
    const editor = fakeEditor({ shell: { path: 'Q:/Git/bin/bash.exe', name: label, args: ['-i'] } })
    const result = await adoptTerminalShell(editor, { platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe' })
    assert.equal(result.status, 'kept-user-name', 'name "' + label + '" must be left alone')
    assert.equal(editor.calls.length, 0, 'zero writes for a user-chosen name: ' + label)
    assert.equal(editor.state.config.shell.name, label, 'the name is untouched')
    assert.match(terminalAdoptReport(result), /NOT renamed/)
    assert.match(terminalAdoptReport(result), /never rewritten/)
  }
  const plan = planTerminalAdopt({
    platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe',
    current: { path: 'Q:/Git/bin/bash.exe', name: 'My Bash', args: [] },
  })
  assert.equal(plan.action, 'kept-user-name')
  assert.equal(plan.shell, undefined, 'a kept name produces no write payload')
  // and the boundary: our own legacy default IS migrated, a correct name is not touched
  assert.equal(planTerminalAdopt({
    platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe',
    current: { path: 'Q:/Git/bin/bash.exe', name: 'bash', args: [] },
  }).action, 'rename')
  assert.equal(planTerminalAdopt({
    platform: 'win32', enabled: true, resolved: 'Q:/Git/bin/bash.exe',
    current: { path: 'Q:/Git/bin/bash.exe', name: 'Git Bash', args: [] },
  }).action, 'unchanged')
})

// ── winget toolchain (v0.30.0) ───────────────────────────────────────────────
// Every fact these tests pin was MEASURED on winget 1.29.380 / Windows 11:
// the full-HRESULT exit codes, the GNU-vs-MSVC ripgrep ids, 7-Zip being
// winget-owned while `7z` is not on PATH, and `winget export` being the only
// machine-readable inventory.

test('toolchain: the catalog is structurally sound and fully provenance-tagged', () => {
  assert.ok(TOOLCHAIN.length >= 20, 'catalog size')
  const seen = new Set()
  for (const tool of TOOLCHAIN) {
    assert.ok(typeof tool.id === 'string' && tool.id !== '', 'id')
    assert.ok(typeof tool.cmd === 'string' && tool.cmd !== '', tool.id + ' cmd')
    assert.ok(Array.isArray(tool.ids) && tool.ids.length > 0, tool.id + ' ids')
    for (const id of tool.ids) {
      // A community-repo id: Publisher.Package, nothing exotic.
      assert.match(id, /^[A-Za-z0-9-]+\.[A-Za-z0-9._-]+$/, tool.id + ' id shape')
      assert.ok(!seen.has(id), 'duplicate winget id ' + id)
      seen.add(id)
    }
    assert.ok(['base', 'cli', 'managed', 'admin'].includes(tool.group), tool.id + ' group')
    // Provenance is rendered to the user, so it may not be blank or invented.
    assert.ok(typeof tool.publisher === 'string' && tool.publisher !== '', tool.id + ' publisher')
    assert.ok(typeof tool.source === 'string' && tool.source !== '', tool.id + ' source')
    assert.equal(tool.admin === true, tool.group === 'admin', tool.id + ' admin flag matches group')
  }
  // Exactly the two manifests that say Scope: machine.
  const admin = TOOLCHAIN.filter((tool) => tool.admin === true).map((tool) => tool.id).sort()
  assert.deepEqual(admin, ['7zip', 'tree'])
})

test('toolchain: every argv pins the exact id AND the official source', () => {
  for (const tool of TOOLCHAIN) {
    const install = installArgv(tool)
    assert.equal(install[0], 'install')
    assert.ok(install.includes('--exact'), tool.id + ' install --exact')
    assert.ok(install.includes('--source'), tool.id + ' install --source')
    assert.ok(install.includes(WINGET_SOURCE), tool.id + ' install source value')
    // The id is the catalog's own; a caller can never substitute one.
    assert.ok(install.includes(tool.ids[0]), tool.id + ' install id')
    const upgrade = upgradeArgv(tool)
    assert.equal(upgrade[0], 'upgrade')
    assert.ok(upgrade.includes('--exact') && upgrade.includes(WINGET_SOURCE), tool.id + ' upgrade pins')
  }
  // ripgrep ships as two separate packages: a fresh install takes the first,
  // an upgrade must target whatever the machine actually has.
  const rg = toolById('rg')
  assert.equal(rg.ids[0], 'BurntSushi.ripgrep.MSVC')
  assert.ok(installArgv(rg).includes('BurntSushi.ripgrep.MSVC'))
  assert.ok(upgradeArgv(rg, 'BurntSushi.ripgrep.GNU').includes('BurntSushi.ripgrep.GNU'))
})

test('toolchain: the PATH scan resolves commands, first hit wins, bad dirs are skipped', () => {
  const io = {
    pathDirs: () => ['C:/a', 'C:/b'],
    readdir: (dir) => (dir === 'C:/a' ? ['make.exe', 'README.md'] : ['make.cmd', 'yq.exe']),
  }
  const hits = scanCommands(io, TOOLCHAIN)
  // The scan keeps each PATH directory's own spelling and always joins with a
  // WINDOWS backslash (this plugin only ever runs the toolchain scan on win32),
  // so the expectation pins the literal separator — building it from
  // process.platform's sep made this test fail on every non-Windows host.
  assert.equal(hits.get('make'), 'C:/a' + '\\' + 'make.exe', 'earlier PATH entry wins')
  assert.equal(hits.get('yq'), 'C:/b' + '\\' + 'yq.exe')
  assert.equal(hits.has('wget'), false)
  const broken = { pathDirs: () => ['C:/nope'], readdir: () => { throw new Error('EACCES') } }
  assert.equal(scanCommands(broken, TOOLCHAIN).size, 0, 'an unreadable directory is not fatal')
})

test('toolchain: only executable extensions resolve — a man page is not the command', () => {
  // issue #31: the scan used to strip ANY extension, so a man page sitting
  // beside the real binary won the first-hit race. MEASURED: readdir sorts
  // `just.1` before `just.exe` in winget's portable package directory, so the
  // card's path column pointed at the man page.
  const io = {
    pathDirs: () => ['C:/pkg'],
    readdir: () => ['just.1', 'just.exe', 'make.1', 'tree.txt', 'jq.md', 'gdu.d', 'fzf', 'bat.EXE'],
  }
  const hits = scanCommands(io, TOOLCHAIN)
  // The extension-less executable still resolves: Git for Windows PATH
  // directories are full of them (`/usr/bin/make` carries no extension), and a
  // portable package can drop one beside its own docs.
  assert.equal(hits.get('fzf'), 'C:/pkg' + '\\' + 'fzf')
  // `just.1` sorts BEFORE `just.exe`, so this pins "first EXECUTABLE hit wins"
  // rather than "first entry sharing the stem wins".
  assert.equal(hits.get('just'), 'C:/pkg' + '\\' + 'just.exe')
  // Case-insensitive, the way Windows itself resolves the extension.
  assert.equal(hits.get('bat'), 'C:/pkg' + '\\' + 'bat.EXE')
  // A man page / document / directory is NOT the command.
  assert.equal(hits.has('make'), false, 'a man page must not resolve as make')
  assert.equal(hits.has('tree'), false, 'a text file must not resolve as tree')
  assert.equal(hits.has('jq'), false, 'a markdown file must not resolve as jq')
  assert.equal(hits.has('gdu'), false, 'a directory named gdu.d must not resolve as gdu')
  // The decision layer follows the scan: with no executable found the row stays
  // installable, instead of claiming somebody else's toolchain provides it.
  const state = classifyToolState({ hasCommand: hits.has('make'), wingetOwned: false, upgradable: false })
  assert.equal(state, 'missing')
  assert.equal(isActionable(state), true)
})

test('toolchain: the state machine — winget inventory first, others never touched', () => {
  assert.equal(classifyToolState({ hasCommand: false, wingetOwned: false, upgradable: false }), 'missing')
  // Somebody else's toolchain: present but NOT ours to install or upgrade.
  assert.equal(classifyToolState({ hasCommand: true, wingetOwned: false, upgradable: false }), 'external')
  // MEASURED: 7-Zip is winget-owned while `7z` is absent from PATH. Deciding by
  // command presence would offer to install a package that is already there.
  assert.equal(classifyToolState({ hasCommand: false, wingetOwned: true, upgradable: false }), 'current')
  assert.equal(classifyToolState({ hasCommand: true, wingetOwned: true, upgradable: true }), 'managed')
  // Only absent and upgradable rows may be selected.
  assert.equal(isActionable('missing'), true)
  assert.equal(isActionable('managed'), true)
  assert.equal(isActionable('external'), false)
  assert.equal(isActionable('current'), false)
})

test('toolchain: winget export JSON is the inventory, winget source only', () => {
  const json = JSON.stringify({
    Sources: [
      // A Store copy must never masquerade as the community-repo package.
      { SourceDetails: { Name: 'msstore' }, Packages: [{ PackageIdentifier: 'jqlang.jq', Version: '9.9.9' }] },
      { SourceDetails: { Name: 'winget' }, Packages: [
        { PackageIdentifier: 'BurntSushi.ripgrep.GNU', Version: '15.2.0' },
        { PackageIdentifier: 'jqlang.jq', Version: '1.8.2' },
      ] },
    ],
  })
  const found = parseExportJson(json, TOOLCHAIN)
  assert.equal(found.get('rg').pkgId, 'BurntSushi.ripgrep.GNU', 'the sibling build is recognized')
  assert.equal(found.get('rg').version, '15.2.0')
  assert.equal(found.get('jq').version, '1.8.2', 'the winget source wins, not msstore')
  assert.equal(parseExportJson('not json', TOOLCHAIN).size, 0)
  assert.equal(parseExportJson('', TOOLCHAIN).size, 0)
})

test('toolchain: measured exit codes are classified, and the two no-ops never read as failures', () => {
  // MEASURED: upgrading a current package exits 0x8A15002B ("nothing newer").
  const fresh = classifyWingetResult(0x8A15002B, '找不到可用的升级。')
  assert.equal(fresh.ok, false)
  assert.equal(fresh.kind, 'up-to-date')
  // MEASURED: an absent package exits 0x8A150014.
  assert.equal(classifyWingetResult(0x8A150014, '找不到与输入条件匹配的已安装程序包。').kind, 'not-found')
  // Node reports the full HRESULT; a POSIX shell shows only its low byte.
  assert.equal(isNoMatchExit(0x8A150014), true)
  assert.equal(isNoMatchExit(20), true)
  assert.equal(isNoMatchExit(0x8A15002B), false, 'the two must not collide')
  // Success is the ONLY ok:true; an unrecognized non-zero stays failed.
  assert.equal(classifyWingetResult(0, 'ok').ok, true)
  assert.equal(classifyWingetResult(1, 'something odd').kind, 'failed')
})

test('toolchain: only loopback + same-origin may install (the CSRF fence)', () => {
  const call = (o) => fenceToolRequest(o)
  assert.equal(call({ socket: { remoteAddress: '127.0.0.1' }, method: 'GET', headers: {} }).ok, true)
  assert.equal(call({ socket: { remoteAddress: '::1' }, method: 'GET', headers: {} }).ok, true)
  const lan = call({ socket: { remoteAddress: '192.168.1.5' }, method: 'GET', headers: {} })
  assert.equal(lan.ok, false)
  assert.equal(lan.reason, 'not-loopback')
  const sameOrigin = { host: '127.0.0.1:19387', origin: 'http://127.0.0.1:19387' }
  assert.equal(call({ socket: { remoteAddress: '127.0.0.1' }, method: 'POST', headers: sameOrigin }).ok, true)
  const blocked = call({ socket: { remoteAddress: '127.0.0.1' }, method: 'POST', headers: { host: '127.0.0.1:19387', origin: 'https://evil.example' } })
  assert.equal(blocked.ok, false)
  assert.equal(blocked.reason, 'cross-origin')
  // A LAN peer stays refused even with a perfect same-origin header: the
  // loopback check is the real fence and runs first.
  const lanPost = call({ socket: { remoteAddress: '192.168.1.5' }, method: 'POST', headers: sameOrigin })
  assert.equal(lanPost.ok, false)
  assert.equal(lanPost.reason, 'not-loopback')
  // Issue #33: the desktop Electron renderer's same-origin fetch carries NO
  // Origin/Referer — browsers always attach Origin to mutating requests, so a
  // missing header cannot be web-page CSRF. It passes; a CARRIED cross-origin
  // value is still refused (asserted above).
  assert.equal(call({ socket: { remoteAddress: '127.0.0.1' }, method: 'POST', headers: { host: '127.0.0.1:19387' } }).ok, true)
})

test('tool-runner: a request can only ever name catalog entries', async () => {
  const calls = []
  const io = {
    run: async (file, args) => { calls.push([file].concat(args).join(' ')); return { code: 0, output: 'v1.29.380' } },
    pathDirs: () => [], readdir: () => [], readFile: () => JSON.stringify({ Sources: [] }),
    tmpFile: (name) => join(tmpdir(), name), remove: () => {},
  }
  await runToolJob(io, { action: 'install', ids: ['make', 'NOT-IN-CATALOG', '../../etc/passwd', 'make'] })
  const installs = calls.filter((line) => line.includes(' install '))
  assert.equal(installs.length, 1, 'unknown ids are dropped and duplicates collapse')
  assert.ok(installs[0].includes('ezwinports.make'))
  assert.ok(calls.every((line) => !line.includes('NOT-IN-CATALOG')))
  assert.ok(calls.every((line) => !line.includes('passwd')))
})

test('tool-runner: auto upgrades what winget owns and installs the rest', async () => {
  const calls = []
  const inventory = JSON.stringify({ Sources: [{ SourceDetails: { Name: 'winget' }, Packages: [{ PackageIdentifier: 'jqlang.jq', Version: '1.8.2' }] }] })
  const io = {
    run: async (file, args) => { calls.push([file].concat(args).join(' ')); return { code: 0, output: 'v1.29.380' } },
    pathDirs: () => [], readdir: () => [], readFile: () => inventory,
    tmpFile: (name) => join(tmpdir(), name), remove: () => {},
  }
  const job = await runToolJob(io, { action: 'auto', ids: ['jq', 'make'] })
  assert.equal(job.total, 2)
  assert.equal(job.results.find((r) => r.id === 'jq').action, 'upgrade', 'installed means upgraded')
  assert.equal(job.results.find((r) => r.id === 'make').action, 'install', 'absent means installed')
  assert.ok(calls.some((line) => line.includes('upgrade --id jqlang.jq')))
  assert.ok(calls.some((line) => line.includes('install --id ezwinports.make')))
})

test('toolchain route: wired, fenced, and read by the client half', () => {
  const host = hostWiring()
  assert.match(host, /\/dsh-gitbash-shell\/api\/tools/)
  assert.match(host, /fenceToolRequest\(req\)/)
  assert.match(host, /if \(!fence\.ok\)/, 'a refused request must not fall through to the work')
  const client = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  assert.match(client, /dsh-gitbash-shell\/api\/tools/)
  assert.match(client, /"sec\.tools":/)
  assert.match(client, /"tools\.state\.external":/)
  // Issue #33: runTools must surface non-2xx answers instead of parsing the
  // error body and silently finding no job in it (loadTools already does).
  const runBlock = client.slice(client.indexOf('function runTools'), client.indexOf('var toolsSection'))
  assert.match(runBlock, /if \(!res\.ok\) throw new Error\("HTTP " \+ res\.status\)/, 'a refused install must show, not vanish')
})

/* ── native right-sidebar path rescue (v0.31.0) ──────────────────────────────
   The plugin makes every tool speak MSYS drive roots; dsh's own file links then
   carry that spelling into the right Sidebar, whose Host resolves it with
   node:path against the session cwd — '/c/Users/x' becomes
   '<current drive>:\c\Users\x' and the preview says "file not found". The client
   half wraps `ctx.sidebarRight.openResource`, the ONE entry every way into that
   column passes through, and hands it the Host's own spelling. These tests drive
   the real bundle against a fake cordis ctx, so they cover the address grammar,
   the host-driven gate, and the reversible install — not a copy of the logic. */

const PATHMAP_FACTS = {
  platform: 'win32',
  home: 'C:/Users/kanna',
  tmpDir: 'C:/Users/kanna/AppData/Local/Temp',
  gitRoot: 'C:/Program Files/Git',
  mounts: { '/usr': 'usr', '/bin': 'usr/bin', '/etc': 'etc', '/var': 'var', '/home': 'home', '/root': 'root', '/mnt': 'mnt' },
}

const reactStub = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: (effect) => effect(),
  Component: class Component { constructor(props) { this.props = props; this.state = {} } },
}

/** One address segment, encoded exactly the way dsh's own builder encodes it. */
const addressSegment = (segment) => encodeURIComponent(segment).replace(/%3A/gi, ':')

/** Build a session-scoped file address the way dsh's fileAddressFor does. */
const sessionAddress = (sessionId, path) => 'dsh-resource://file/session/' + addressSegment(sessionId) + '/'
  + path.split('/').map(addressSegment).join('/')

/** Read one address back into its path, the way dsh's parseFileAddress does. */
function addressPath(address) {
  const rest = address.slice('dsh-resource://file/'.length).split('/')
  const scope = rest.shift()
  if (scope === 'session') rest.shift()
  return rest.map(decodeURIComponent).join('/')
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * Load src/client.js the way the browser does and mount it on a fake cordis ctx
 * whose `sidebarRight` records the address it is handed. `facts` is what
 * /api/pathmap answers with; `null` keeps the fetch pending forever, which is
 * the "host has not answered yet" state.
 */
function mountClientHalf(facts) {
  const text = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  let bundle = null
  const fetchStub = () => facts === null
    ? new Promise(() => {})
    : Promise.resolve({ ok: true, json: () => Promise.resolve(facts) })
  new Function('window', 'navigator', 'fetch', text)(
    { __ModuleLoader__: { load: (value) => { bundle = value } } },
    { language: 'zh-CN' },
    fetchStub,
  )
  const client = bundle.factory((specifier) => (specifier === 'react' ? reactStub : {}))

  const controller = {
    calls: [],
    openResource(address, options) { controller.calls.push({ method: 'openResource', address, options }); return 'opened' },
    openResourceIn(sessionId, address, options) {
      controller.calls.push({ method: 'openResourceIn', sessionId, address, options })
      return 'opened'
    },
  }
  const disposers = []
  const locale = {
    register: () => () => {},
    getSnapshot: () => ({ active: 'en' }),
    subscribe: () => () => {},
  }
  const scope = { getSnapshot: () => ({ status: 'ready', value: { posixPaths: true } }), set: async () => {} }
  const ctx = {
    get: (name) => (name === 'locale' ? locale : undefined),
    settingsScope: { bind: () => scope },
    inject: (names, callback) => {
      if (names.includes('settingsScope')) callback({ settingsScope: ctx.settingsScope })
      if (names.includes('sidebarRight')) {
        callback({
          sidebarRight: controller,
          // cordis calls the body at once and keeps its RETURN value as the
          // disposer — same contract here, so an uninstall is observable.
          effect: (body) => { disposers.push(body()); return () => {} },
        })
      }
    },
    slots: { inject: (hole, callback) => { callback() }, register: () => () => {} },
    locale,
    effect: (body) => body(),
  }
  const original = { openResource: controller.openResource, openResourceIn: controller.openResourceIn }
  client.apply(ctx)
  return { controller, original, disposers, client }
}

test('path rescue: the Host spelling is restored on every file address', async () => {
  const { controller, original } = mountClientHalf(PATHMAP_FACTS)
  await tick()
  assert.notEqual(controller.openResource, original.openResource, 'the navigation entry must be wrapped once the host answers')

  const open = (address) => {
    controller.calls.length = 0
    controller.openResource(address)
    return controller.calls[0].address
  }
  const unchanged = (address) => assert.equal(open(address), address, 'must pass through untouched: ' + address)

  // The reported bug: an absolute MSYS path outside the session workspace keeps
  // its absolute spelling in the address, so only the drive root can be wrong.
  assert.equal(
    open(sessionAddress('s-1', '/c/Users/kanna/sandbox/dsh-remote-app/AGENTS.md')),
    sessionAddress('s-1', 'C:/Users/kanna/sandbox/dsh-remote-app/AGENTS.md'),
    'a drive root becomes the Windows spelling the Host understands',
  )
  // The same mounts the host's own tool-argument translation resolves.
  assert.equal(open(sessionAddress('s-1', '/tmp/note.txt')), sessionAddress('s-1', PATHMAP_FACTS.tmpDir + '/note.txt'))
  assert.equal(open(sessionAddress('s-1', '/usr/bin/bash')), sessionAddress('s-1', PATHMAP_FACTS.gitRoot + '/usr/bin/bash'))
  assert.equal(open(sessionAddress('s-1', '/etc/hosts')), sessionAddress('s-1', PATHMAP_FACTS.gitRoot + '/etc/hosts'))
  assert.equal(open(sessionAddress('s-1', '~/notes.md')), sessionAddress('s-1', PATHMAP_FACTS.home + '/notes.md'))
  assert.equal(open(sessionAddress('s-1', '/c')), sessionAddress('s-1', 'C:/'))
  // A whole-value path only: a mid-word '/tmpfoo' or '/usrx' is not a mount.
  unchanged(sessionAddress('s-1', '/tmpfoo/x'))
  unchanged(sessionAddress('s-1', '/usrx'))
  unchanged(sessionAddress('s-1', '/Tmp/x'))
  unchanged(sessionAddress('s-1', '/ab/c'))
  // Already in the Host's spelling — the dialect may be off, or the link may
  // have been written by Windows in the first place.
  unchanged(sessionAddress('s-1', 'C:/Users/kanna/x.md'))
  // A workspace-relative link is resolved by the Host against the session cwd
  // and needs no rewrite at all.
  unchanged(sessionAddress('s-1', 'AGENTS.md'))
  unchanged(sessionAddress('s-1', ''))
  // Absolute-scope addresses (present / deliverables) carry the same grammar.
  assert.equal(open('dsh-resource://file/absolute/c/Users/kanna/x.md'), 'dsh-resource://file/absolute/C:/Users/kanna/x.md')
  unchanged('dsh-resource://file/absolute//server/share/x.md')
  // Not a file address, not decodable, or not a file at all: the ORIGINAL string
  // is forwarded, so nothing we did not translate can be altered.
  unchanged('dsh-resource://browser/https%3A%2F%2Fexample.com')
  unchanged('session/s-1//c/x')
  unchanged('dsh-resource://file/session/s-1/%ZZ')
  unchanged('dsh-resource://file/other/s-1/c/x')
  // A navigation suffix survives the rebuild.
  assert.equal(
    open(sessionAddress('s-1', '/c/Users/kanna/x.md') + '?line=12'),
    sessionAddress('s-1', 'C:/Users/kanna/x.md') + '?line=12',
  )
  // The per-session twin goes through the same rewrite.
  controller.calls.length = 0
  controller.openResourceIn('s-9', sessionAddress('s-1', '/c/x.md'))
  assert.equal(controller.calls[0].address, sessionAddress('s-1', 'C:/x.md'))
  assert.equal(controller.calls[0].sessionId, 's-9')
})

test('path rescue: nothing is rewritten until the HOST reports win32', async () => {
  // A macOS/Linux Host must never see its paths translated — the client's own
  // user agent says nothing about whose filesystem the path belongs to. The
  // wrapper may be in place; the GATE is the host's own platform fact, so on a
  // foreign host it forwards the original string byte for byte.
  const foreign = mountClientHalf({ ...PATHMAP_FACTS, platform: 'linux' })
  await tick()
  const linuxAddress = sessionAddress('s-1', '/c/Users/kanna/x.md')
  foreign.controller.openResource(linuxAddress)
  assert.equal(foreign.controller.calls[0].address, linuxAddress,
    'a non-Windows host must never have its paths translated')

  // The host has not answered yet (or never will): the dialect rewrite stays off
  // rather than guessing, so a failed fetch degrades to the unpatched behaviour.
  const pending = mountClientHalf(null)
  await tick()
  const address = sessionAddress('s-1', '/c/Users/kanna/x.md')
  pending.controller.openResource(address)
  assert.equal(pending.controller.calls[0].address, address,
    'an unanswered path map must leave the dialect alone')
})

test('path rescue: installed on the instance, removed with the fiber, never hard-injected', async () => {
  const client = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  // A HARD inject of a service this plugin does not own would leave the fiber
  // PENDING forever on a host without it (the settingsScope lesson, v0.24.0),
  // taking the pluggable card down with it — so sidebarRight is acquired
  // optionally, exactly like the settings face.
  assert.match(client, /exports\.inject = \["locale", "slots"\]/)
  assert.doesNotMatch(client, /exports\.inject = \[[^\]]*sidebarRight/)
  assert.match(client, /ctx\.inject\(\["sidebarRight"\]/)
  assert.match(client, /controller\.openResource = function/)
  assert.match(client, /sctx\.effect\(function \(\) \{ return restore; \}/)

  const { controller, original, disposers } = mountClientHalf(PATHMAP_FACTS)
  await tick()
  assert.equal(disposers.length, 1, 'the wrapper must register exactly one disposer')
  assert.notEqual(controller.openResource, original.openResource)
  disposers[0]()
  assert.equal(controller.openResource, original.openResource, 'the disposer restores the original method')
  assert.equal(controller.openResourceIn, original.openResourceIn)
  assert.equal(controller.gbPathRescue, undefined, 'the marker must be gone so a remount can wrap again')
})

test('path rescue: the browser mirror tracks the host translator case for case', async () => {
  const { controller } = mountClientHalf(PATHMAP_FACTS)
  await tick()
  const hostEnv = { home: PATHMAP_FACTS.home, tmpDir: PATHMAP_FACTS.tmpDir, gitRoot: PATHMAP_FACTS.gitRoot }
  const cases = [
    '/c/Users/x', '/c', '/tmp/x', '/tmp', '/usr/bin/x', '/bin/x', '/etc/x', '/var/x',
    '/home/x', '/root/x', '/mnt/x', '~/x', '~', '/dev/null', 'C:/x', 'relative/x',
    '/tmpfoo/x', '/Tmp/x', '/usrx', '/ab/c', '//server/share/x', '/c/',
  ]
  for (const value of cases) {
    const expected = _internal.translateMsysPath(value, hostEnv)
    const address = sessionAddress('s-1', value)
    controller.calls.length = 0
    controller.openResource(address)
    const seen = controller.calls[0].address
    // The wrapper forwards the ORIGINAL string when nothing changed, so an
    // unchanged case is compared against the input itself.
    const actual = seen === address ? value : addressPath(seen)
    assert.equal(actual, expected, 'client mirror must match translateMsysPath for ' + value)
  }
})

test('path rescue (measured): the rewritten path is the file the user actually clicked', { skip: process.platform !== 'win32' }, async () => {
  // The bug as the Host experiences it, on a real file: dsh resolves the link
  // with node:path against the session cwd, and an MSYS drive root is not
  // absolute to node — it lands on the CURRENT drive as '<drive>:\c\...'.
  const real = fileURLToPath(new URL('../package.json', import.meta.url))
  const msys = '/' + real.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, drive) => drive.toLowerCase())
  assert.ok(existsSync(real), 'fixture: this repository is on disk')
  assert.equal(existsSync(resolvePath(process.cwd(), msys)), false,
    'the MSYS spelling resolves to a path that does not exist — this is the reported "file not found"')

  const { controller } = mountClientHalf(PATHMAP_FACTS)
  await tick()
  controller.openResource(sessionAddress('s-1', msys))
  const opened = addressPath(controller.calls[0].address)
  assert.equal(opened, real.replace(/\\/g, '/'), 'the Sidebar is handed the Windows spelling instead')
  assert.ok(existsSync(opened), 'and that spelling IS the file, so the preview can read it')
})

test('path map route: registered, loopback-fenced, and reporting the host facts', async () => {
  // The browser half is only allowed to rewrite while the HOST says win32, so
  // the fact has to actually reach it. Drive the real apply() and serve the
  // route the way the web server would.
  const { apply } = await import('../src/index.js')
  const routes = []
  const ctx = {
    effect: () => {},
    provide: () => () => {},
    inject: (names, callback) => {
      if (names.includes('webServer')) {
        callback({
          webServer: { register: (registration) => { routes.push(registration); return () => {} } },
          effect: () => {},
        })
      }
    },
    on: () => {},
    get: (name) => (name === 'settings'
      ? { get: () => ({ terminalShell: '' }), update: async () => {} }
      : undefined),
    agentPresets: { roots: [] },
  }
  await assert.doesNotReject(() => apply(ctx, {}), 'apply() must not throw on mount')

  const route = routes.find((entry) => entry.path === '/dsh-gitbash-shell/api/pathmap')
  assert.ok(route, 'the browser half reads its facts from this route')
  assert.equal(route.kind, 'prefix')

  const serve = (remoteAddress) => {
    const captured = { code: 0, body: '' }
    const res = {
      writeHead: (code) => { captured.code = code },
      end: (text) => { captured.body = text },
    }
    route.handler({ method: 'GET', url: route.path, socket: { remoteAddress }, headers: { host: '127.0.0.1:3080' } }, res)
    return captured
  }

  const allowed = serve('127.0.0.1')
  assert.equal(allowed.code, 200)
  const facts = JSON.parse(allowed.body)
  assert.equal(facts.platform, process.platform, 'the client gate reads THIS value')
  assert.deepEqual(Object.keys(facts.mounts), ['/usr', '/bin', '/etc', '/var', '/home', '/root', '/mnt'],
    'the client mirror walks these mounts in exactly this order')
  for (const key of ['home', 'tmpDir', 'gitRoot']) {
    assert.ok(facts[key] === null || typeof facts[key] === 'string', key + ' must be a path or null')
  }

  // The web server may be bound to 0.0.0.0, and this route reports the account's
  // own directories — so it is fenced like the toolchain route.
  const refused = serve('192.168.1.20')
  assert.equal(refused.code, 403)
  assert.equal(JSON.parse(refused.body).reason, 'not-loopback')
})

/* ── schemastery resolution domain (v0.31.1, issue #12) ──────────────────────
   The plugin must agree with the executor base class it extends. On dsh >=0.2.2-rc.1
   that base declares its shell limits with `.volatile()` and reads them through
   `.get()`; a Config built from a copy WITHOUT `volatile()` therefore yields
   plain values and every shell call dies with
   `TypeError: config.timeoutMs.get is not a function`, taking the whole
   ctx.shell down. Our own resolution walk can land on an older copy another
   dependency hoisted to the profile root, so the copy is chosen semantically:
   the first one that can produce Volatile refs. These tests drive that decision
   without a filesystem. */

test('schemastery: hasVolatile recognizes exactly the copies that can serve the host', async () => {
  const { hasVolatile, isSchemastery } = await import('../src/schemastery.js')
  const capable = { object: () => ({}), string: () => ({ volatile: () => ({}) }) }
  const legacy = { object: () => ({}), string: () => ({}) }
  const broken = { object: () => ({}), string: () => ({ get volatile() { throw new Error('nope') } }) }

  assert.equal(hasVolatile(capable), true)
  assert.equal(hasVolatile(legacy), false, '3.18.2 is exactly this shape (published without volatile)')
  assert.equal(hasVolatile(broken), false, 'a throwing getter must not take the plugin down')
  assert.equal(hasVolatile(null), false)
  assert.equal(hasVolatile({}), false)
  assert.equal(isSchemastery(legacy), true)
  assert.equal(isSchemastery({ object: 'not-a-function' }), false)
})

test('schemastery: a volatile-capable copy is served from the shell packages when our own walk lands on a legacy copy', async () => {
  const { chooseCopy } = await import('../src/schemastery.js')
  const capable = { object: () => ({}), string: () => ({ volatile: () => ({}) }) }
  const legacy = { object: () => ({}), string: () => ({}) }
  const own = { where: 'this plugin', entry: 'own', z: legacy }
  const beside = { where: 'the shell packages', entry: 'beside', z: capable }

  // THE reported case (issue #12): the profile root hoisted an old copy that our
  // own walk hits first, while the host runs the capable one beside its shell
  // packages. The capable copy — not the first one found — must win.
  const rescue = chooseCopy({ ownEntry: 'own', copies: [beside, own] })
  assert.equal(rescue.chosen, beside)
  assert.equal(rescue.reason, 'redirected')

  // Order must not decide it: the same answer when our own copy is tried first.
  assert.equal(chooseCopy({ ownEntry: 'own', copies: [own, beside] }).chosen, beside)

  // Our own copy can serve too — then there is nothing to redirect.
  const ownCapable = { where: 'this plugin', entry: 'own', z: capable }
  const kept = chooseCopy({ ownEntry: 'own', copies: [beside, ownCapable] })
  assert.equal(kept.chosen, ownCapable, 'a capable own copy is never swapped for another capable one')
  assert.equal(kept.reason, 'own-volatile')

  // No copy provides volatile(): keep our own copy (so nothing else changes)
  // but report the reason; the loader turns that into the fail-loud Config gap.
  const hopeless = chooseCopy({ ownEntry: 'own', copies: [own] })
  assert.equal(hopeless.chosen, own)
  assert.equal(hopeless.reason, 'no-volatile-anywhere')

  // Nothing resolved anywhere: the caller reports the absent Config surface.
  assert.equal(chooseCopy({ ownEntry: 'own', copies: [] }).chosen, undefined)
  assert.equal(chooseCopy({ ownEntry: 'own', copies: [] }).reason, 'unresolved')
})

test('schemastery: the loader resolves the real peer here and reports where it came from', async () => {
  const { loadSchemastery, resetSchemasteryCache, SCHEMASTERY_PEER, SCHEMASTERY_PARENT } = await import('../src/schemastery.js')
  assert.equal(SCHEMASTERY_PEER, '@deepseek-ai/schemastery')
  assert.equal(SCHEMASTERY_PARENT, '@deepseek-ai/dsh-bash-sandbox')

  resetSchemasteryCache()
  const resolved = await loadSchemastery()
  assert.equal(typeof resolved.z?.object, 'function', 'this repo carries the peer as a devDependency, so it resolves')
  assert.ok(resolved.reason === 'own-volatile' || resolved.reason === 'redirected', 'a usable copy says where it came from')
  assert.equal(resolved.source, resolved.reason === 'own-volatile' ? 'this plugin' : 'the shell packages')
  assert.notEqual(resolved.entry, '')

  // One answer per process: both call sites must see the same copy, or the
  // row Config and the executor would disagree about the vocabulary.
  const again = await loadSchemastery()
  assert.equal(again, resolved, 'the second call must reuse the cached resolution, not re-decide')
  resetSchemasteryCache()
})

test('schemastery: both halves resolve through the shared loader, and neither statically imports the peer', () => {
  for (const file of ['src/shell.js', 'src/row-config.js']) {
    const src = readFileSync(file, 'utf8')
    assert.doesNotMatch(src, /^import .*'@deepseek-ai\/schemastery'/m,
      file + ' must not statically import the peer (a failed import silently kills the row)')
    assert.match(src, /loadSchemastery\(/, file + ' must resolve through the shared loader')
  }
  // Both halves call the same zero-argument loader; the choice is semantic
  // (can this copy produce Volatile refs?), never an oracle handed in by us.
  assert.match(readFileSync('src/shell.js', 'utf8'), /await loadSchemastery\(\)/)
  assert.match(readFileSync('src/row-config.js', 'utf8'), /await loadSchemastery\(\)\)\.z \?\? null/)
})

// ── v0.39.0: inline tool patch (route B — the plugin's OWN bash tool) ──────

test('inline tools: the face verdict keys on pwsh-without-bash; hiding keys on the row switch', async () => {
  const { inlineNeeds } = await import('../src/inline-tools.js')
  // The official win32 composition: pwsh present, bash absent -> own bash tool.
  assert.deepEqual(inlineNeeds(['pwsh', 'read', 'edit']), { needsBash: true, hidePwsh: true, opsPresent: false })
  // Switch ON (pwshVisible): the REAL pwsh tool stays visible.
  assert.deepEqual(inlineNeeds(['pwsh'], { pwshVisible: true }), { needsBash: true, hidePwsh: false, opsPresent: false })
  // A face that already has bash (variant presets ON) needs no bash tool;
  // hiding still follows the switch.
  assert.deepEqual(inlineNeeds(['bash', 'pwsh']), { needsBash: false, hidePwsh: true, opsPresent: false })
  assert.deepEqual(inlineNeeds(['bash']), { needsBash: false, hidePwsh: false, opsPresent: false })
  // dsh-ops tools in the face stand our surfaces down.
  assert.equal(inlineNeeds(['bash', 'ops_grep', 'ops_bash']).opsPresent, true)
  assert.equal(inlineNeeds(['ops_inspect_local_file']).opsPresent, true)
  assert.equal(inlineNeeds(['pwsh', 'ops_grep'], { pwshVisible: true }).opsPresent, true)
  // Garbage in: no crash, no verdict.
  assert.deepEqual(inlineNeeds(undefined), { needsBash: false, hidePwsh: false, opsPresent: false })
})

test('inline tools: code_run PTC roots are observed like run_code', async () => {
  const { observeToolFace, inlineNeeds } = await import('../src/inline-tools.js')
  const compositions = [{ modules: [{ moduleName: '@deepseek-ai/dsh-tool-pwsh' }] }]
  const ctx = { get: name => name === 'agentPresets' ? { inspectCompositions: () => compositions } : undefined }
  const agent = { ctx: {} }
  // Subscription Hub's code-mode: code_run plus a native whitelist, no pwsh at
  // the top level. It must still read the preset composition and discover pwsh.
  const custom = {
    getAll: () => [
      { name: 'code_run' },
      { name: 'cache_warmup_result' },
      { name: 'dispatch_ledger' },
      { name: 'progress_update' },
      { name: 'structured_output' },
      { name: 'consult_advisor' },
    ],
  }
  const customFace = observeToolFace(ctx, custom, agent)
  assert.deepEqual(customFace.slice(-1), ['pwsh'])
  assert.deepEqual(inlineNeeds(customFace), { needsBash: true, hidePwsh: true, opsPresent: false })
  // The official PTC root keeps its existing behaviour.
  assert.deepEqual(observeToolFace(ctx, { getAll: () => [{ name: 'run_code' }] }, agent), ['run_code', 'pwsh'])
  // A face without a PTC run tool must not read the composition inventory.
  let probes = 0
  const nativeCtx = { get: () => ({ inspectCompositions: () => { probes += 1; return compositions } }) }
  assert.deepEqual(observeToolFace(nativeCtx, { getAll: () => [{ name: 'pwsh' }, { name: 'read' }] }, agent), ['pwsh', 'read'])
  assert.equal(probes, 0)
})

test('inline tools: the routing sentence is present and dialect-split', async () => {
  const mod = await import('../src/inline-tools.js')
  assert.match(mod.GITBASH_ROUTE_ADDENDUM, /Prefer this bash tool/)
  assert.match(mod.GITBASH_ROUTE_ADDENDUM, /Never embed `pwsh -Command`/)
  assert.match(mod.GITBASH_ROUTE_ADDENDUM, /Use pwsh only for PowerShell/, 'the ON variant names the REAL pwsh tool')
  assert.doesNotMatch(mod.GITBASH_ROUTE_ADDENDUM, /pwsh7/, 'the retired side-channel name is gone')
  assert.doesNotMatch(mod.GITBASH_ROUTE_ADDENDUM, /gitbash_pwsh/, 'the misleading name is gone')
  // The OFF variant (the default) must NOT name the pwsh tool: a route to a
  // tool the agent cannot see only teaches the model to call a hidden name.
  assert.match(mod.GITBASH_ROUTE_ADDENDUM_NO_PWSH, /Prefer this bash tool/)
  assert.doesNotMatch(mod.GITBASH_ROUTE_ADDENDUM_NO_PWSH, /pwsh/)
  // The MSYS sentence describes ONLY the dialect world; a delegate with the
  // dialect off must not be told it lives in /c/.
  assert.match(mod.GITBASH_MSYS_ADDENDUM, /\/c\/Users/)
})

test('inline tools: index.js wires the patch, the three switches, and the owned routing options', () => {
  const hostSource = hostWiring()
  assert.match(hostSource, /mountInlineTools\(ctx, \{/)
  assert.match(hostSource, /mountFastctx\(ctx, \{/)
  assert.match(hostSource, /variantPresets: Schema\.boolean\(\)\.default\(false\)\.volatile\(\)/)
  // The pwsh switch keeps its id and default; route B made it a visibility
  // switch for the REAL tool.
  assert.match(hostSource, /pwshTool: Schema\.boolean\(\)\.default\(false\)\.volatile\(\)/)
  // Default OFF (v0.39.4): dsh-ops 0.3.0 replaced FastCtx with native ops_*
  // file tools — the bridge retires to an explicit opt-in.
  assert.match(hostSource, /fastctxTools: Schema\.boolean\(\)\.default\(false\)\.volatile\(\)/)
  assert.match(hostSource, /fastctxTools: valueOf\(config\.fastctxTools\) === true/)
  // Routing options flow into the per-agent owned Bash definition; the
  // assembly waterfall no longer attempts to edit a detached schema list.
  assert.match(hostSource, /routingOptions: \(agent\)/)
  assert.match(hostSource, /pwshEnabled: \(\) => liveSettings\.pwshTool\(\) === true/)
  assert.match(hostSource, /routingOptions: \(agent\) => \{\s+const dialect = liveSettings\.dialect\(\)\s+return \{\s+msys: dialect\.posixPaths && dialectApplies\(dialect, agent\),\s+legacy: dialect\.programPathMode === 'legacy'/)
  // The desired set collapses to [] while the switch is off — the cleanup
  // still runs, but nothing registers.
  assert.match(hostSource, /readVariants && readVariants\(\) === true\s*\?\s*effectivePresetIds/)
  // Mount-time sweep wiring (v0.35.2) survives.
  assert.match(hostSource, /agents: \(c\) => \{ try \{ return c\.get\('agents'\) \} catch \{ return undefined \} \}/)
  // Route B: the retired seams are GONE from the host half.
  assert.doesNotMatch(hostSource, /resolveHostPwsh7/, 'the pwsh7 resolver is retired')
  assert.doesNotMatch(hostSource, /pwshPath:/, 'no pwsh path is handed to the inline layer any more')
  assert.doesNotMatch(hostSource, /allowed: \(session\)/, 'the full-access gate rode only the retired pwsh7 channel')
})

test('inline tools: the executor is PRIVATE, and both guard layers exist (route B)', () => {
  const source = readFileSync(new URL('../src/inline-tools.js', import.meta.url), 'utf8')
  // The executor mounts through cordis's class-plugin path in a PRIVATE
  // scope — never as the root ctx.shell service.
  assert.match(source, /executorScope\.ctx\.plugin\(GitBashSandboxExecutor\)/)
  assert.match(source, /createScope\(ctx\.isolate\('shell'\)\)/, 'a child fiber alone does not isolate services')
  assert.match(source, /executorScope\.ctx\.get\('shell'\)/, 'the empty scope reads the active provider without property-access inject')
  assert.doesNotMatch(source, /return executorScope\.ctx\.shell/, 'the scope has no shell inject declaration')
  assert.doesNotMatch(source, /ctx\.plugin\('\.\/shell'\)/)
  assert.doesNotMatch(source, /name: 'dsh-gitbash-shell\/shell'/, 'no executor ROW is inserted from the runtime layer')
  // Layer 1 — the mount-time sweep (v0.35.2): an agent that exists before
  // this row mounts never fires agent/created.
  assert.match(source, /for \(const agent of agents\?\.\(ctx\)\?\.list\?\.\(\) \?\? \[\]\)/)
  // Layer 2 — the independent call-layer guard on tools/pre-execute. Route B
  // wording: the pwsh tool is REAL, merely hidden while the switch is off.
  assert.match(source, /tools\/pre-execute/)
  assert.match(source, /hiddenPwshDenyReason\(\)/)
  assert.match(source, /pwshVisible: deps\.pwshEnabled\?\.\(\) === true/)
  assert.match(source, /exec\?\.name === 'pwsh' && lazyState\?\.hidePwsh/)
  assert.doesNotMatch(source.slice(source.indexOf("ctx.on('tools/pre-execute'")), /deps\.pwshEnabled/, 'calls use the per-agent decision')
  // Regression lock: the per-agent state map must NOT be named `agents` —
  // that identifier is the destructured host service.
  assert.match(source, /const tracked = new Map\(\)/)
  assert.doesNotMatch(source, /const agents = new Map\(\)/)
})

test('inline tools: the hidden-pwsh deny reason points at the switch, not a lie', async () => {
  const { hiddenPwshDenyReason } = await import('../src/inline-tools.js')
  const reason = hiddenPwshDenyReason()
  assert.match(reason, /hidden on this host/)
  assert.match(reason, /pwsh tool switch/)
  assert.match(reason, /Use the bash tool/)
  assert.doesNotMatch(reason, /would run Git Bash/, 'route B: the pwsh tool is REAL now — the old lie wording must be gone')
})

test('inline tools: the three issue-#18 root causes stay fixed (route B forms)', () => {
  const hostSource = hostWiring()
  const toolsSource = readFileSync(new URL('../src/inline-tools.js', import.meta.url), 'utf8')
  const bridgeSource = readFileSync(new URL('../src/fastctx-bridge.js', import.meta.url), 'utf8')
  // Root cause 1 (retired with the pwsh7 channel): the host half must not
  // import or call the resolver at all — its absence is the guard now.
  assert.doesNotMatch(hostSource, /resolveHostPwsh7/)
  // Root cause 2 — every registered definition carries the host-required
  // `output { schema, render }` contract; the host throws
  // `must declare output { schema, render, presentationMeta? }` otherwise.
  // The own bash tool declares it in bash-tool.js; the bridge reuses the
  // frozen contract from inline-tools.
  const bashToolSource = readFileSync(new URL('../src/bash-tool.js', import.meta.url), 'utf8')
  assert.match(bashToolSource, /output: \{/)
  assert.match(bashToolSource, /schema: outputSchemaSpec\(\)/)
  assert.match(bashToolSource, /render: \(_args, value\) =>/)
  assert.match(bridgeSource, /output: \{\s*schema: TOOL_OUTPUT_SCHEMA,\s*render:/)
  // Root cause 3 — the pwsh hide goes through the AGENT's scoped context.
  // On the ROOT context the host throws "requires a scoped context" and the
  // restriction silently never exists (the dsh-ops shape is
  // `agent.ctx.tools.restrict(...)`).
  assert.match(toolsSource, /const agentTools = agent => agent\.ctx\?\.get\?\.\('tools'\)/)
  assert.match(toolsSource, /agentTools\(agent\)\?\.restrict\?\.\(\{ deny: \['pwsh'\] \}\)/)
  assert.doesNotMatch(toolsSource, /tools\(ctx\)\?\.restrict/)
})


test('native tool: the eager slot keeps the tool face stable from agent creation (issue #38)', () => {
  const hostSource = hostWiring()
  const toolsSource = readFileSync(new URL('../src/inline-tools.js', import.meta.url), 'utf8')
  const nativeSource = readFileSync(new URL('../src/native-tool.js', import.meta.url), 'utf8')
  // The host half resolves defineTool before mounting inline tools, so the
  // slot can be announced synchronously at agent/created.
  assert.match(hostSource, /nativeContract/)
  assert.match(hostSource, /nativeModule\.nativeToolDefinition/)
  assert.match(hostSource, /nativeContract,/)
  // The eager slot must be an agent-scoped registration, and the real module
  // must install behind it rather than register a second time.
  assert.match(toolsSource, /const ensureNativeSlot = \(agent, state\) =>/)
  assert.match(toolsSource, /agentTools\(agent\)\.register\(definition\)/)
  assert.match(toolsSource, /slot: tracked\.get\(scope\)\?\.native/)
  assert.doesNotMatch(toolsSource, /tracked\.get\(agent\)\?\.native/, 'the create callback has no outer agent binding; use its scope argument')
  assert.match(toolsSource, /const nativeWanted = state\.toolFace\?\.experimental !== false/)
  assert.match(toolsSource, /!deps\.nativeContract \|\| state\.toolFace\?\.experimental === false/, 'the eager slot must not be created by a live experimentalNative flip')
  assert.match(toolsSource, /const failNativeSlot = \(state, reason\) =>/)
  assert.match(nativeSource, /export function nativeToolDefinition\(/)
  assert.match(nativeSource, /export const NATIVE_TOOL_NAME = 'gitbash_native'/)
  assert.match(nativeSource, /slot\.install\(definition\(slot\.background\)\)/)
  assert.match(nativeSource, /const jobs = background \? ctx\.get\('jobs'\) : undefined/, 'resolve Jobs for this call, not at slot installation')
})

test('path tool: the pathTool switch hides only the converter (issue #45)', () => {
  const hostSource = hostWiring()
  const toolsSource = readFileSync(new URL('../src/inline-tools.js', import.meta.url), 'utf8')
  const registrationSource = readFileSync(new URL('../src/experimental-tools.js', import.meta.url), 'utf8')
  const pathSource = readFileSync(new URL('../src/path-tool.js', import.meta.url), 'utf8')
  // Host: default ON, volatile, independent getter, passed to the inline mount.
  assert.match(hostSource, /pathTool: Schema\.boolean\(\)\.default\(true\)\.volatile\(\)/)
  assert.match(hostSource, /pathTool: \(\) => \(hasConfig \? valueOf\(config\.pathTool\) !== false : true\)/)
  assert.match(hostSource, /pathToolEnabled: \(\) => liveSettings\.pathTool\(\)/)
  // Inline: the path module alone receives the new gate and live-refresh key.
  assert.match(toolsSource, /pathToolEnabled: deps\.pathToolEnabled/)
  assert.match(toolsSource, /\['pwshTool', 'experimentalNative', 'pathTool'\]/)
  // The generic registrar watches both switches; the path module combines them.
  assert.match(registrationSource, /watchKeys = \['experimentalNative'\]/)
  assert.match(pathSource, /const enabled = \(\) => deps\.experimentalEnabled\?\.\(\) !== false && deps\.pathToolEnabled\?\.\(\) !== false/)
  assert.match(pathSource, /watchKeys: \['experimentalNative', 'pathTool'\]/)
  assert.match(pathSource, /disabled by pathTool/)
})

test('inline tools: resolveHostModule tries the HOST loader before a plain require (v0.38.1 channel, v0.39 shape)', async () => {
  const { resolveHostModule } = await import('../src/inline-tools.js')
  const officialMod = { marker: 'official' }
  // Channel 1: the host's own internal loader (the exact call the row mount
  // makes) — reaches desktop app.asar internals.
  const viaLoader = await resolveHostModule({
    baseUrl: 'file:///host/base',
    loader: { internal: { import: async (name, parentURL) => {
      assert.equal(name, '@deepseek-ai/dsh-tools')
      assert.equal(parentURL, 'file:///host/base')
      return officialMod
    } } },
  }, '@deepseek-ai/dsh-tools')
  assert.equal(viaLoader, officialMod, 'the host-loader channel wins')
  // Channel 2 fallback: no internal loader -> plain createRequire from the
  // host base (resolves nothing for a bogus base here -> undefined).
  const viaPlain = await resolveHostModule({ baseUrl: '/definitely/not/a/real/base' }, '@deepseek-ai/dsh-tools')
  assert.equal(viaPlain === undefined || typeof viaPlain === 'object', true)
})

test('bash tool: the module refuses a non-executor, declares no shell inject, and registers bash', async () => {
  const { createBashToolModule } = await import('../src/bash-tool.js')
  assert.throws(() => createBashToolModule({ executor: {}, log: () => {} }), /resolve\(\)\/execute\(\)/)
  const registered = []
  const sections = []
  const ctx = {
    tools: { register: (def) => { registered.push(def); return () => {} } },
    systemPrompt: { section: (s) => sections.push(s), getSectionOrder: () => 100 },
    shellEnv: { collect: () => ({}) },
    workingDirectory: { ensure: async () => '/w' },
    get: () => undefined, // no jobs / no sandboxPolicy / no approval
    // The official jobs surface waits for the service through ctx.inject even
    // when it is absent NOW (it may compose later); the callback just never
    // fires on this stub.
    inject: () => {},
    logger: {},
  }
  const executor = {
    sandboxMode: undefined, // no sandbox fact -> no escalation surface
    resolve: (request) => ({ ...request, workdir: '/w', timeoutMs: request.timeoutMs ?? 120000 }),
    execute: async () => { throw new Error('not used by this test') },
  }
  const mod = createBashToolModule({ executor, toolsModule: { defineTool: (options) => options }, sandboxModule: undefined, llmModule: undefined, log: () => {} })
  assert.deepEqual(mod.inject, ['tools', 'systemPrompt', 'shellEnv'],
    'no ctx.shell (the official executor owns that service) and no workingDirectory (hosts without the service would leave the fiber INACTIVE, issue #27)')
  mod.apply(ctx, {})
  assert.equal(registered.length, 1)
  const def = registered[0]
  assert.equal(def.name, 'bash')
  assert.match(def.description, /Execute a bash command \(`bash -c`\)/)
  assert.match(def.description, /\$DSH\*/, 'the official DSH_* prose survives')
  assert.equal(typeof def.output?.render, 'function')
  assert.equal(typeof def.execute, 'function')
  assert.equal(def.parameters.run_in_background, undefined, 'no jobs registry -> no background surface advertised')
  assert.equal(def.parameters.sandbox_permissions, undefined, 'no escalation surface without the sandbox helper')
  assert.equal(sections.length, 1, 'the exit-marker prompt section is registered')
})

test('bash tool: the schema advertises background + escalation only when the composition offers them', async () => {
  const { createBashToolModule } = await import('../src/bash-tool.js')
  const registered = []
  const sandbox = {
    approveEscalation: async (request) => request.effectiveMode,
    validateEscalationArgs: () => {},
    sandboxPermissionsDescription: (subject) => `esc(${subject})`,
  }
  const makeCtx = (jobs) => ({
    tools: { register: (def) => { registered.push(def); return () => {} } },
    systemPrompt: { section: () => {}, getSectionOrder: () => 100 },
    shellEnv: { collect: () => ({}) },
    workingDirectory: { ensure: async () => '/w' },
    get: (key) => (key === 'jobs' ? jobs : undefined),
    // A composed jobs registry arrives through the inject callback; run it
    // synchronously so the job-backed registration is observable.
    inject: (_names, fn) => fn({ jobs, effect: () => () => {} }),
    logger: {},
  })
  const executor = { sandboxMode: 'workspace-write', resolve: (r) => r, execute: async () => { throw new Error('unused') } }
  // The typed defineTool spec (the only shape now) with the full composition.
  const mod = createBashToolModule({ executor, toolsModule: { defineTool: (options) => options }, sandboxModule: sandbox, llmModule: undefined, log: () => {} })
  mod.apply(makeCtx({ start: () => 'j1', wait: async () => ({ status: 'completed' }), read: () => ({ chunks: [], lossy: false }), kill: () => {}, remove: () => {} }), {})
  const def = registered[registered.length - 1]
  assert.equal(def.parameters.command.required, true)
  assert.deepEqual(def.parameters.required, ['description', 'command'])
  assert.equal(def.parameters.description.required, undefined, 'execution may omit description')
  assert.equal(def.parameters.run_in_background !== undefined, true)
  assert.deepEqual(def.parameters.sandbox_permissions.enum, ['workspace-write', 'danger-full-access'])
  assert.match(def.parameters.sandbox_permissions.description, /esc\(command\)/)
  assert.equal(def.output.schema.oneOf.length, 3, 'background | promoted | foreground')
  // The defineTool path would wrap execute with soft validation; the plain
  // path validates INSIDE executeBody via validateBashArgs — both carry the
  // same hard errors.
  await assert.rejects(() => def.execute({ command: '  ', description: 'x' }, { agent: undefined, signal: { aborted: false } }), /invalid command/)
  await assert.rejects(() => def.execute({ command: 'ls', description: '  ' }, { agent: undefined, signal: { aborted: false } }), /invalid description/)
  await assert.rejects(() => def.execute({ command: 'ls', description: 'x', timeoutMs: -1 }, { agent: undefined, signal: { aborted: false } }), /invalid timeoutMs/)
})

// Review round 1 on PR #26 (item 3): the workdir seam stays modular. An inline
// `ctx.get('workingDirectory')` copy must not silently come back the next time
// main touches bash-tool.js.
test('bash tool: the session-workdir seam stays modular, no inline fallback', () => {
  const source = readFileSync(new URL('../src/bash-tool.js', import.meta.url), 'utf8')
  assert.match(source, /import \{ resolveSessionCwd \} from '\.\/session-workdir\.js'/)
  assert.doesNotMatch(source, /ctx\.get\('workingDirectory'\)/, 'no inline workingDirectory fallback; route it through src/session-workdir.js')
  const module = readFileSync(new URL('../src/session-workdir.js', import.meta.url), 'utf8')
  assert.match(module, /export (async )?function resolveSessionCwd|export const resolveSessionCwd/)
})

test('bash tool: the defineTool path is taken when the host tools module resolves', async () => {
  const { createBashToolModule } = await import('../src/bash-tool.js')
  const registered = []
  const seen = []
  // A minimal stand-in for @deepseek-ai/dsh-tools.defineTool: it marks which
  // shape it received (the spec dialect carries key-level `required` flags)
  // and returns the definition as-is.
  const toolsModule = { defineTool: (options) => { seen.push(options); return { name: options.name, viaDefineTool: true } } }
  const ctx = {
    tools: { register: (def) => { registered.push(def); return () => {} } },
    systemPrompt: { section: () => {}, getSectionOrder: () => 100 },
    shellEnv: { collect: () => ({}) },
    workingDirectory: { ensure: async () => '/w' },
    get: () => undefined,
    inject: () => {},
    logger: {},
  }
  const executor = { sandboxMode: undefined, resolve: (r) => r, execute: async () => { throw new Error('unused') } }
  const mod = createBashToolModule({ executor, toolsModule, sandboxModule: undefined, llmModule: undefined, log: () => {} })
  mod.apply(ctx, {})
  assert.equal(registered.length, 1)
  assert.equal(registered[0].viaDefineTool, true, 'the defineTool channel is preferred when available')
  assert.equal(seen[0].name, 'bash')
  // Execution validation accepts an omitted description; the model-facing
  // schema returned from defineTool keeps both author-required fields.
  assert.equal(seen[0].parameters.command.required, true)
  assert.equal(seen[0].parameters.description.required, undefined)
  assert.deepEqual(registered[0].parameters.required, ['description', 'command'])
  // The output union rides the same spec shape defineTool expects.
  assert.equal(seen[0].output.schema.oneOf.length, 3)
})

test('bash tool: environment-bound calls dispatch to the environments runner, never the Windows executor (alpha.4)', async () => {
  const { createBashToolModule } = await import('../src/bash-tool.js')
  const registered = []
  const appends = []
  const runs = []
  let approval
  let definitionOptions
  let jobSpec
  const environments = {
    define: (fn, options) => {
      definitionOptions = options
      return async (handle, request, options2) => {
        runs.push({ handle, request, options2 })
        return {
          kind: 'exited', cwd: '/remote', exitCode: 0, signal: null,
          stdout: { text: 'remote out\n', truncated: false }, stderr: { text: '', truncated: false },
          sandbox: { mode: options2.sandbox?.mode ?? 'workspace-write', denied: false, enforcement: 'full' },
        }
      }
    },
    handle: (id) => ({ id }),
    capabilities: async () => ({ cwd: '/remote' }),
    get: () => ({ displayName: 'Remote Box' }),
  }
  const jobs = {
    start: (spec) => { jobSpec = spec; return 'job-1' },
    wait: async () => ({ status: 'completed' }), read: () => ({ chunks: [], lossy: false }), kill: () => {}, remove: () => {},
  }
  const sandbox = {
    approveEscalation: async (request, options) => { approval = { request, options }; return request.requestedMode },
    validateEscalationArgs: () => {},
    sandboxPermissionsDescription: () => 'desc',
    remoteSandboxPolicy: async (policy, directory, fallback) => policy === undefined
      ? undefined
      : { mode: policy.mode, root: directory ?? await fallback() },
  }
  const toolsModule = {
    defineTool: (options) => options,
    EnvironmentUnavailableError: class extends Error {},
    ToolArgsError: class extends Error {},
  }
  const HarnessError = class extends Error { constructor(message, code) { super(message); this.code = code } }
  let localCalls = 0
  const executor = {
    sandboxMode: 'workspace-write',
    resolve: (request) => request,
    execute: async () => { localCalls++; throw new Error('local executor must not run a remote call') },
  }
  const ctx = {
    tools: { register: (def) => { registered.push(def); return () => {} } },
    systemPrompt: { section: () => {}, getSectionOrder: () => 100 },
    shellEnv: { collect: () => ({}) },
    get: (key) => key === 'shell'
      ? { resolve: (request) => ({ timeoutMs: request.timeoutMs ?? 20000, stdoutMaxBytes: 1234 }) }
      : key === 'sandboxPolicy'
        ? { resolve: () => ({ mode: 'workspace-write', roots: ['/remote'] }) }
        : key === 'jobs' ? jobs : key === 'approval' ? { ask: async () => true } : undefined,
    inject: (names, fn) => {
      if (names.includes('environments')) fn({ environments, effect: () => () => {} })
      else if (names.includes('jobs')) fn({ jobs, effect: () => () => {} })
    },
    logger: {},
  }
  const mod = createBashToolModule({ executor, toolsModule, sandboxModule: sandbox, llmModule: { HarnessError }, log: () => {} })
  mod.apply(ctx, {})
  const def = registered.at(-1)
  assert.equal(def.environment, 'bound', 'the tool advertises environment-bound execution')
  assert.equal(def.output.schema.oneOf[0].properties.sandbox.properties.remote.type, 'boolean')
  assert.equal(def.output.schema.oneOf[2].properties.sandbox.properties.remote.type, 'boolean')
  assert.equal(typeof definitionOptions.result.safeParse, 'function', 'a hand-written result validator avoids a zod dependency')

  const signal = new AbortController().signal
  const exec = { signal, callId: 'call-1', rootCallId: 'root-1' }
  const target = { id: 'env-1', cwd: '/remote' }
  const foreground = await def.execute({ command: 'echo hi', description: 'echo' }, { ...exec, environment: target })
  assert.equal(localCalls, 0, 'the Windows executor is bypassed entirely')
  assert.equal(foreground.kind, 'foreground')
  assert.equal(foreground.sandbox.mode, 'workspace-write')
  assert.equal(foreground.sandbox.remote, true)
  assert.equal(foreground.sandbox.enforcement, 'full')
  assert.deepEqual(runs[0].handle, { id: 'env-1' })
  assert.equal(runs[0].request.cwd, '/remote')
  assert.equal(runs[0].request.maxBytes, 1234, 'the official shell service supplies the output cap')
  assert.equal(runs[0].options2.sandbox.root, '/remote', 'the policy root is the target directory')

  const escalated = await def.execute({
    command: 'echo hi', description: 'echo', sandbox_permissions: 'danger-full-access', justification: 'needs it',
  }, { ...exec, environment: target })
  assert.equal(escalated.sandbox.mode, 'danger-full-access')
  assert.deepEqual(approval.request.environment, { name: 'Remote Box', directory: '/remote' }, 'the escalation prompt names the remote environment')
  assert.equal(runs[1].options2.sandbox.mode, 'danger-full-access')

  const background = await def.execute({ command: 'sleep 1', description: 'sleep', run_in_background: true }, { ...exec, environment: target })
  assert.deepEqual(background, { kind: 'background', jobId: 'job-1', cwd: '/remote' })
  assert.equal(jobSpec.toolCall.callId, 'call-1')
  assert.equal(jobSpec.toolCall.rootCallId, 'root-1')
  const hooks = jobSpec.run({ append: (text, options) => appends.push({ text, options }) })
  const outcome = await hooks.done
  assert.deepEqual(outcome, { status: 'completed', detail: 'exit code: 0' })
  assert.deepEqual(appends, [
    { text: 'remote out\n', options: { channel: 'stdout' } },
    { text: '', options: { channel: 'stderr' } },
  ])
})

test('bash tool: host-bound calls dispatch to the exec-host runner on 0.3.0-rc.1', async () => {
  const { createBashToolModule } = await import('../src/bash-tool.js')
  const registered = []
  const appends = []
  const runs = []
  let approval
  let jobSpec
  const execHosts = {
    define: (fn, options) => {
      definition = { fn, options }
      return async (handle, request, options2) => {
        runs.push({ handle, request, options2 })
      return {
        kind: 'exited', cwd: '/remote', exitCode: 0, signal: null,
        stdout: { text: 'host out\n', truncated: false }, stderr: { text: '', truncated: false },
        sandbox: { mode: options2.sandbox?.mode ?? 'workspace-write', denied: false, enforcement: 'full' },
        }
      }
    },
    handle: (id) => ({ id }),
    capabilities: async () => ({ cwd: '/remote' }),
    get: () => ({ displayName: 'Remote Host' }),
  }
  let definition
  const jobs = {
    start: (spec) => { jobSpec = spec; return 'job-1' },
    wait: async () => ({ status: 'completed' }), read: () => ({ chunks: [], lossy: false }), kill: () => {}, remove: () => {},
  }
  const sandbox = {
    approveEscalation: async (request, options) => { approval = { request, options }; return request.requestedMode },
    validateEscalationArgs: () => {},
    sandboxPermissionsDescription: () => 'desc',
    remoteSandboxPolicy: async (policy, directory, fallback) => policy === undefined
      ? undefined
      : { mode: policy.mode, root: directory ?? await fallback() },
  }
  // rc.1's tools module publishes HostUnavailableError and NO
  // EnvironmentUnavailableError: the definition must advertise `host` only.
  const toolsModule = {
    defineTool: (options) => options,
    HostUnavailableError: class extends Error {},
    ToolArgsError: class extends Error {},
  }
  const HarnessError = class extends Error { constructor(message, code) { super(message); this.code = code } }
  let localCalls = 0
  const executor = {
    sandboxMode: 'workspace-write',
    resolve: (request) => request,
    execute: async () => { localCalls++; throw new Error('local executor must not run a remote call') },
  }
  const ctx = {
    tools: { register: (def) => { registered.push(def); return () => {} } },
    systemPrompt: { section: () => {}, getSectionOrder: () => 100 },
    shellEnv: { collect: () => ({}) },
    get: (key) => key === 'shell'
      ? { resolve: (request) => ({ timeoutMs: request.timeoutMs ?? 20000, stdoutMaxBytes: 1234 }) }
      : key === 'sandboxPolicy'
        ? { resolve: () => ({ mode: 'workspace-write', roots: ['/remote'] }) }
        : key === 'jobs' ? jobs : key === 'approval' ? { ask: async () => true } : undefined,
    inject: (names, fn) => {
      if (names.includes('execHosts')) fn({ execHosts, effect: () => () => {} })
      else if (names.includes('jobs')) fn({ jobs, effect: () => () => {} })
    },
    logger: {},
  }
  const mod = createBashToolModule({ executor, toolsModule, sandboxModule: sandbox, llmModule: { HarnessError }, log: () => {} })
  mod.apply(ctx, {})
  const def = registered.at(-1)
  assert.equal(def.host, 'bound', 'the tool advertises host-bound execution')
  assert.equal(def.environment, undefined, 'the retired 0.2.3 vocabulary is not written to a 0.3.0 definition')
  assert.equal(def.output.schema.oneOf[0].properties.sandbox.properties.remote.type, 'boolean')
  assert.equal(typeof definition.options.result.safeParse, 'function')

  const signal = new AbortController().signal
  const exec = { signal, callId: 'call-1', rootCallId: 'root-1' }
  const target = { id: 'host-1', cwd: '/remote' }
  const foreground = await def.execute({ command: 'echo hi', description: 'echo' }, { ...exec, host: target })
  assert.equal(localCalls, 0, 'the Windows executor is bypassed entirely')
  assert.equal(foreground.kind, 'foreground')
  assert.equal(foreground.sandbox.remote, true)
  assert.deepEqual(runs[0].handle, { id: 'host-1' })
  assert.equal(runs[0].request.cwd, '/remote')
  assert.equal(runs[0].request.maxBytes, 1234, 'the official shell service supplies the output cap')
  assert.equal(runs[0].options2.sandbox.root, '/remote', 'the policy root is the target directory')

  const escalated = await def.execute({
    command: 'echo hi', description: 'echo', sandbox_permissions: 'danger-full-access', justification: 'needs it',
  }, { ...exec, host: target })
  assert.equal(escalated.sandbox.mode, 'danger-full-access')
  assert.deepEqual(approval.request.host, { name: 'Remote Host', directory: '/remote' }, 'the escalation prompt names the remote host')
  assert.equal(approval.request.environment, undefined)

  const background = await def.execute({ command: 'sleep 1', description: 'sleep', run_in_background: true }, { ...exec, host: target })
  assert.deepEqual(background, { kind: 'background', jobId: 'job-1', cwd: '/remote' })
  assert.equal(jobSpec.toolCall.callId, 'call-1')
  const hooks = jobSpec.run({ append: (text, options) => appends.push({ text, options }) })
  assert.deepEqual(await hooks.done, { status: 'completed', detail: 'exit code: 0' })
  assert.deepEqual(appends, [
    { text: 'host out\n', options: { channel: 'stdout' } },
    { text: '', options: { channel: 'stderr' } },
  ])
})

test('exec-host bash: the rc.1 host vocabulary is carried verbatim', async () => {
  const { withEscalationHint } = await import('../src/exec-host-bash.js')
  const llmModule = { HarnessError: class extends Error { constructor(message, code, options) { super(message); this.code = code; this.cause = options?.cause } } }
  const unavailable = new llmModule.HarnessError('unconfined', 'SANDBOX_UNAVAILABLE')
  unavailable.name = 'SandboxUnavailableError'
  const hinted = withEscalationHint(unavailable, ['danger-full-access'], llmModule)
  assert.match(hinted.message, /no confined mode can run commands on this host/)
  assert.match(hinted.message, /sandbox_permissions: danger-full-access/)
  assert.equal(hinted.code, 'SANDBOX_UNAVAILABLE')
  assert.equal(hinted.name, 'SandboxUnavailableError', 'the host error identity survives the hint')
  // No escalation target or a non-SANDBOX error: untouched, same object.
  assert.equal(withEscalationHint(unavailable, [], llmModule), unavailable)
  assert.equal(withEscalationHint(new llmModule.HarnessError('boom', 'OTHER'), ['danger-full-access'], llmModule).message, 'boom')
})

test('bash render: status requires a matching projection and preserves command text', async () => {
  const { bashPresentationMeta, renderResult, terminalResult } = await import('../src/bash-render.js')
  const base = { kind: 'foreground', cwd: 'D:/work', exitCode: 0, signal: null, timedOut: false, aborted: false,
    stdout: { text: 'out', truncated: false }, stderr: { text: '', truncated: false } }
  assert.deepEqual(terminalResult('out', bashPresentationMeta(base)), { card: 'terminal', output: 'out', exitCode: 0 })
  for (const text of ['clean', 'out\n[exit code: 2]', 'out\n[exit code: null]', 'out\n[killed by signal: SIGTERM]']) {
    for (const meta of [undefined, { cwd: base.cwd }, { kind: 'foreground', exitCode: 0 }]) {
      assert.equal(terminalResult(text, meta), undefined, 'legacy records do not guess a code from the body')
    }
  }
  for (const status of [{ exitCode: 2 }, { exitCode: null, signal: 'SIGTERM' }]) {
    const marker = status.signal ? '[killed by signal: SIGTERM]' : '[exit code: 2]'
    for (const ending of ['', '\n', '\r\n', '\n\n']) {
      const text = `警告 📝\n${marker}${ending}`
      const value = { ...base, ...status, stderr: { text, truncated: false } }
      const raw = renderResult(value)
      const meta = JSON.parse(JSON.stringify(bashPresentationMeta(value)))
      const output = `out\n[stderr]\n${text}`
      assert.equal(raw, output + (ending ? '' : '\n') + marker)
      assert.deepEqual(terminalResult(raw, meta), { card: 'terminal', output, ...(status.signal ? { signal: status.signal } : status) })
      assert.equal(terminalResult(output, meta), undefined, 'never strip the user line after another presenter removed the suffix')
      assert.equal(terminalResult(raw + '!', meta), undefined, 'preserve transformed content')
      assert.equal(terminalResult(raw, { ...meta, bodyLength: -1 }), undefined, 'ignore invalid boundaries')
    }
  }
  const unknown = { ...base, exitCode: null }
  assert.equal(renderResult(unknown), 'out\n[exit code: null]')
  assert.equal(terminalResult(renderResult(unknown), bashPresentationMeta(unknown)), undefined)
  const failed = { ...base, sandbox: { mode: 'read-only', runnerFailed: true } }
  assert.match(renderResult(failed), /runner itself failed.*command did not run/)
  assert.equal(terminalResult(renderResult(failed), bashPresentationMeta(failed)), undefined)
  assert.deepEqual(bashPresentationMeta({ ...base, kind: 'promoted', jobId: 'job1' }), {
    kind: 'promoted', cwd: 'D:/work', jobId: 'job1',
  }, 'background tasks never inherit a final code')
})

test('bash render: sandbox, interruption and job markers remain model-visible', async () => {
  const mod = await import('../src/bash-render.js')
  assert.equal(mod.sandboxDenialMarker('workspace-write'), '[sandbox: file access denied under workspace-write mode]')
  assert.match(mod.escalationHintMarker('command'), /sandbox_permissions.*justification/)
  assert.deepEqual(mod.ESCALATION_TARGETS, ['workspace-write', 'danger-full-access'])
  // renderResult: stdout, [stderr] section, then denial -> timeout -> stopped
  // -> signal/exit markers, exit LAST.
  const text = mod.renderResult({
    stdout: { text: 'ok', truncated: false }, stderr: { text: 'bad', truncated: false },
    exitCode: 3, signal: null, timedOut: true, aborted: false, timeoutMs: 5000,
    sandbox: { mode: 'workspace-write', denied: true },
  }, ['workspace-write'])
  assert.match(text, /^ok\n\[stderr\]\nbad\n/)
  assert.ok(text.indexOf('[sandbox: file access denied under workspace-write mode]') < text.indexOf('[timed out after 5000ms]'))
  assert.ok(text.indexOf('[timed out after 5000ms]') < text.indexOf('[exit code: 3]'))
  assert.match(text, /\[exit code: 3\]$/, 'the exit marker stays last')
  // Truncation names the spill file; empty output still reads as a body.
  assert.match(mod.renderResult({ stdout: { text: '', truncated: true, spillPath: 'S:/full' }, stderr: { text: '', truncated: false }, exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: 1 }), /full output: S:\/full/)
  assert.match(mod.renderResult({ stdout: { text: '', truncated: false }, stderr: { text: '', truncated: false }, exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: 1 }), /^\(no output\)$/)
  // renderPromoted hands the job over in the official words.
  assert.match(mod.renderPromoted({ jobId: 'j9', timeoutMs: 1000, output: 'part' }), /\[still running after 1000ms; moved to background job j9\]/)
  // 0.2.2-alpha.2 simplified the promoted marker: the follow-up guidance now
  // lives in the shared tool:jobs section, so the sentence is NOT repeated.
  assert.doesNotMatch(mod.renderPromoted({ jobId: 'j9', timeoutMs: 1000, output: 'part' }), /job_output|job_kill/)
  assert.ok(mod.renderPromoted({ jobId: 'j9', timeoutMs: 1000, output: 'part' }).endsWith(']'))
})

test('bash background adapter: outcomes, ring reads, and cancellation map onto the jobs vocabulary', async () => {
  const mod = await import('../src/bash-render.js')
  assert.deepEqual(mod.processOutcome({ status: 'completed', exitCode: 0 }), { status: 'completed', detail: 'exit code: 0' })
  assert.deepEqual(mod.processOutcome({ status: 'killed', signal: 'SIGKILL' }), { status: 'killed', detail: 'signal: SIGKILL' })
  assert.deepEqual(mod.processOutcome({ status: 'killed', signal: null }), { status: 'killed', detail: 'killed before exit' })
  const denied = mod.processOutcome({ status: 'completed', exitCode: 1, sandbox: { mode: 'workspace-write', denied: true } }, ['workspace-write'])
  assert.match(denied.detail, /file access denied/)
  assert.match(denied.detail, /escalation available/)
  // ringDelta: stdout first, then ONE stderr section.
  assert.equal(mod.ringDelta([{ channel: 'stdout', text: 'a' }, { channel: 'stderr', text: 'e1' }, { channel: 'stdout', text: 'b' }, { channel: 'stderr', text: 'e2' }]), 'ab\n[stderr]\ne1e2')
  assert.equal(mod.ringDelta([]), '')
  // processJob: cancel kills the process; a start error maps to failed.
  let killed = false
  const hooks = mod.processJob(
    async (signal) => ({ done: new Promise((resolve) => { signal.addEventListener('abort', () => { killed = true; resolve() }) }), kill: () => {} }),
    (proc) => mod.processOutcome({ status: 'killed', signal: null }),
  )
  hooks.cancel('human stop')
  await hooks.done
  assert.equal(killed, true, 'cancellation reaches the process')
  const failed = await mod.processJob(async () => { throw new Error('spawn boom') }, mod.processOutcome).done
  assert.deepEqual(failed, { status: 'failed', detail: 'spawn boom' })
})

test('market gate: the patch can never trip the DSH-Store protected-patch heuristic', () => {
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  // AI-Scarlett/DSH-Store check-plugin-submission.mjs:170-175 rejects a
  // submission when BOTH the @deepseek-ai namespace AND a literal
  // `disabled: true` appear in the same patch file. Route B makes this
  // structurally true; this assertion keeps it that way forever.
  const hasNamespace = /@deepseek-ai\//.test(patch)
  const hasLiteralDisabled = /disabled:\s*true/i.test(patch)
  assert.ok(!(hasNamespace && hasLiteralDisabled), 'the patch must not carry both gate triggers at once')
  assert.match(patch, /- insert:/, 'purely additive')
  assert.match(patch, /id: gitbash-shell/, 'the plugin row survives')
  // The better-sidebar edit probes instead of hardcoding (issue #13).
  assert.match(patch, /getBuiltinModule\('node:fs'\)/)
  assert.doesNotMatch(patch, /'C:\/Program Files\/Git\/bin\/bash\.exe'/, 'no literal default install path survives in the probe')
})

// ── v0.35.0: the FastCtx bridge (gb_* additions) ───────────────────────────

test('fastctx bridge: the glob guard accepts the upstream PRIMARY array form and names a stringified array (issue #21)', async () => {
  const { validateFastctxPattern } = await import('../src/fastctx-bridge.js')
  // glob: string | string[] is the upstream untagged enum; the ARRAY is the
  // primary form (the tools/list example is an array). v0.38.5 banned it.
  assert.equal(validateFastctxPattern('glob', '*.js'), undefined)
  assert.equal(validateFastctxPattern('glob', ['*.js', '*.py']), undefined)
  assert.equal(validateFastctxPattern('glob', ['**/*.rs', '!tests/**']), undefined)
  // The v0.38.5 dominant failure path: a JSON-stringified array matches ONE
  // literal glob upstream and silently returns nothing -> loud, corrective.
  assert.match(
    validateFastctxPattern('glob', '["*.txt"]'),
    /JSON-stringified array[\s\S]*Pass a real array/,
  )
  // Genuine malformations stay loud, with the type named.
  assert.match(validateFastctxPattern('glob', 123), /non-empty string or a non-empty array of non-empty strings \(got number\)/)
  assert.match(validateFastctxPattern('glob', null), /\(got null\)/)
  assert.match(validateFastctxPattern('glob', []), /got array/)
  assert.match(validateFastctxPattern('glob', ['a', '']), /got array/)
  assert.match(validateFastctxPattern('glob', ['a', 5]), /got array/)
  // replace keeps its single-regex-string contract (upstream type is string).
  assert.equal(validateFastctxPattern('replace', 'foo\\.txt$'), undefined)
  assert.match(validateFastctxPattern('replace', ['a']), /must be a non-empty string \(got array\)/)
  // Other tools are untouched.
  assert.equal(validateFastctxPattern('grep', 123), undefined)
  // The tool DESCRIPTION states the accepted shapes (the model-side fix).
  const bridgeSource = readFileSync(new URL('../src/fastctx-bridge.js', import.meta.url), 'utf8')
  assert.match(bridgeSource, /pattern accepts one glob string OR an array of glob strings/)
  assert.match(bridgeSource, /never a JSON-stringified array/)
})

test('fastctx bridge: argument translation covers the fastctx shapes and leaves relative paths alone', async () => {
  const { translateFastctxArgs } = await import('../src/fastctx-bridge.js')
  const msysToWin = (p) => (p.startsWith('/') || p.startsWith('~') ? 'W:' + p : p)
  const out = translateFastctxArgs(
    { path: '/c/x', file_path: '~/.gitconfig', files: [{ path: '/c/y' }, { path: 'rel.md' }], pattern: '/c/*.md', limit: 5 },
    msysToWin,
  )
  assert.equal(out.path, 'W:/c/x')
  assert.equal(out.file_path, 'W:~/.gitconfig')
  assert.equal(out.files[0].path, 'W:/c/y')
  assert.equal(out.files[1].path, 'rel.md', 'a relative file stays relative')
  assert.equal(out.pattern, 'W:/c/*.md')
  assert.equal(out.limit, 5)
  // No translator -> identity.
  assert.deepEqual(translateFastctxArgs({ path: '/c/x' }, undefined), { path: '/c/x' })
})

test('fastctx bridge: rendering names the tool, applies the echo, and keeps the error header out of it', async () => {
  const { renderFastctxResult } = await import('../src/fastctx-bridge.js')
  assert.equal(
    renderFastctxResult('grep', { content: [{ type: 'text', text: 'hit' }] }, (t) => '[' + t + ']'),
    '[hit]',
  )
  assert.match(
    renderFastctxResult('grep', { content: [{ type: 'text', text: 'boom' }], isError: true }, undefined),
    /^gb_grep failed: boom$/,
  )
  assert.match(
    renderFastctxResult('glob', { content: [] }, undefined),
    /returned no content/,
  )
})

test('fastctx bridge: payload probing prefers upstream, falls back to the pinned fork, or publishes nothing', async () => {
  const { resolveFastctx, PAYLOAD_PACKAGES, FASTCTX_FILE_TOOLS, GB_PREFIX } = await import('../src/fastctx-bridge.js')
  assert.equal(FASTCTX_FILE_TOOLS.length, 4)
  assert.ok(FASTCTX_FILE_TOOLS.includes('inspect_local_file') && FASTCTX_FILE_TOOLS.includes('replace'))
  assert.equal(GB_PREFIX, 'gb_')
  assert.deepEqual(PAYLOAD_PACKAGES.map((p) => p.pkg), ['@fastctx/win32-x64', '@dsh-ops/fastctx-win32-x64'])
  // An unresolvable profile publishes nothing and says so once.
  assert.deepEqual(resolveFastctx({}, () => { throw new Error('no resolution') }), { file: '', source: '' })
  // The pinned fork resolves when present on disk.
  const seen = []
  const hit = resolveFastctx({ baseUrl: '/x' }, (base) => {
    const real = (specifier) => {
      seen.push(specifier)
      if (specifier === '@dsh-ops/fastctx-win32-x64/package.json') return '/root/node_modules/@dsh-ops/fastctx-win32-x64/package.json'
      throw new Error('missing: ' + specifier)
    }
    const req = (specifier) => {
      if (specifier === 'node:path') return { join: (...parts) => parts.join('/'), dirname: (p) => p.split('/package.json')[0] }
      if (specifier === 'node:fs') return { existsSync: (p) => p.endsWith('bin/fastctx.exe') }
      return real(specifier)
    }
    req.resolve = real
    return req
  })
  assert.equal(hit.source, '@dsh-ops/fastctx-win32-x64')
  assert.equal(hit.file, '/root/node_modules/@dsh-ops/fastctx-win32-x64/bin/fastctx.exe')
})

test('v0.35.0 card copy: every shipped dictionary carries all six new keys', () => {
  const clientSource = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  const keys = ['variant.label', 'variant.hint', 'pwsh.label', 'pwsh.hint', 'fctx.label', 'fctx.hint']
  for (const key of keys) {
    // Count KEY shapes only ("key":): bare references like t("key") in the
    // card UI share the quoted fragment but are not dictionary entries.
    const count = clientSource.split('"' + key + '":').length - 1
    assert.equal(count, 21, key + ' must exist in all 21 dictionaries (zh, en, 19 locales), got ' + count)
  }
  // The card renders both new sections.
  assert.match(clientSource, /modeSection/)
  assert.match(clientSource, /inlineSection/)
  assert.match(clientSource, /writeField\("variantPresets"/)
  assert.match(clientSource, /writeField\("pwshTool"/)
  assert.match(clientSource, /writeField\("fastctxTools"/)
})

test('v0.35.0 package: the FastCtx payload rides optionalDependencies, pinned', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.optionalDependencies?.['@dsh-ops/fastctx-win32-x64'], '0.2.1')
  // Still zero lifecycle scripts: the payload arrives through the normal
  // dependency resolution, never a download step.
  assert.equal(pkg.scripts?.postinstall, undefined)
  assert.equal(pkg.scripts?.preinstall, undefined)
})

test('v0.35.0 default migration: a variant deployment default follows the switch through the OFFICIAL seam', async () => {
  const { _internal } = await import('../src/index.js')
  const hostSource = hostWiring()
  // The mapping covers all four variants; code-gitbash maps to the RENAMED
  // official id (ptc), matching what that variant has always described.
  assert.deepEqual(_internal.VARIANT_DEFAULT_SUCCESSORS, {
    'standard-gitbash': 'standard',
    'minimal-gitbash': 'minimal',
    'code-gitbash': 'ptc',
    'cordis-gitbash': 'cordis',
  })
  // Official settings seam, the same namespace the preset picker writes.
  assert.match(hostSource, /settings\.update\('agent-preset-registry', \{ selectedDefault: target \}\)/)
  // Switch contract: keep-old-modes ON means nothing runs.
  assert.match(hostSource, /if \(readVariants\(\) === true\) return true/)
  // Roster check before any write: a missing successor stands down.
  assert.match(hostSource, /roster\.some\(\(row\) => row && row\.id === target\)/)
  // Idempotent by observation: only a default still naming OUR variant migrates.
  assert.match(hostSource, /!PRESET_IDS\.includes\(current\)\) return/)
  // Read-back verification; a write that did not stick is reported, never claimed.
  assert.match(hostSource, /default-preset migration did not stick/)
  // The hard truth about pinned sessions is still told, with the official lock name.
  assert.match(hostSource, /agent-preset\/locked/)
})

test('v0.54.0 logging: a healthy start is silent and real problems go to stderr (issue #46)', () => {
  const host = readFileSync('src/index.js', 'utf8')
  const policy = readFileSync('src/log.js', 'utf8')
  // Only the policy module may write informational lines, and only when the
  // debug flag is explicitly on.
  assert.doesNotMatch(host, /console\.log/)
  assert.match(policy, /process\.env\.DSH_GITBASH_DEBUG/)
  assert.match(policy, /value === '1' \|\| value === 'true' \|\| value === 'yes'/)
  assert.match(policy, /export function debugLog\(message\) \{\s*if \(DEBUG\) console\.log\(message\)/)
  assert.match(policy, /export function problemLog\(message\) \{\s*console\.warn\(message\)/)
  // Successful wiring is debug chatter; the mount hands the same problem
  // channel to every inline module so a degraded feature stays visible.
  assert.match(host, /debugLog\(TAG \+ ['"] preset '/)
  assert.match(host, /warn: \(m\) => problemLog\(TAG \+ ' ' \+ m\)/)
  for (const file of ['inline-tools.js', 'bash-tool.js', 'path-tool.js', 'native-tool.js', 'experimental-tools.js', 'fastctx-bridge.js']) {
    const src = readFileSync('src/' + file, 'utf8')
    assert.doesNotMatch(src, /console\.(log|warn)/, file + ' must log through the shared policy')
  }
})
