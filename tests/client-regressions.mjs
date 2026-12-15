import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

function cardFixture({ expanded = false, diagnostics, clipboard } = {}) {
  let declaration, hooks = [], effects = [], setters = [], stateIndex = 0
  let status = 'pending', overrides = new Map(), fetchMode = 'none', pollingCalls = 0
  const timers = new Map()
  let timerId = 0
  let values = {}, dictionaries, active = 'en'
  const writes = []
  const refs = new Map()
  const React = {
    Component: function () {},
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useRef(initial) {
      const index = stateIndex++
      if (!refs.has(index)) refs.set(index, { current: initial })
      return refs.get(index)
    },
    useState(value) {
      hooks.push('state')
      const index = stateIndex++
      if (expanded && index === 0) value = true
      if (expanded && value && typeof value === 'object' && !Array.isArray(value)) value = { ...value, 'sec.inline': true, 'sec.dialect': true, 'sec.diag': !!diagnostics }
      return [overrides.has(index) ? overrides.get(index) : (typeof value === 'function' ? value() : value), (next) => setters.push({ index, value: next })]
    },
    useEffect(callback) { hooks.push('effect'); effects.push(callback) },
  }
  const sandbox = {
    window: { __ModuleLoader__: { load: (value) => { declaration = value } } },
    console: { ...console, warn: () => {} },
    AbortController, navigator: { clipboard },
    async fetch(url, init) {
      if (url === 'dsh-gitbash-shell/api/diagnostics') return diagnostics(url, init)
      if (String(url).includes('?job=1')) {
        pollingCalls++
        if (fetchMode === 'network-error') throw new Error('fixture transient network failure')
        if (fetchMode === 'http-error') return { ok: false, status: 503, json: async () => ({}) }
        return { ok: true, json: async () => ({ job: { finished: true } }) }
      }
      return { ok: false }
    },
    setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id },
    clearTimeout(id) { timers.delete(id) },
  }
  vm.runInNewContext(readFileSync(new URL('../src/client.js', import.meta.url), 'utf8'), sandbox)
  const mod = declaration.factory((name) => name === 'react' ? React : {})
  const registrations = []
  const form = { getSnapshot: () => ({ status, value: values }), subscribe: () => () => {}, set: (key, value) => { writes.push({ key, value }); return Promise.resolve(true) } }
  const forms = { get: () => form }
  const ctx = {
    locale: { register: (_ns, copy) => { dictionaries = copy; return () => {} }, getSnapshot: () => ({ active }) }, configForms: forms,
    get: (name) => name === 'configForms' ? forms : name === 'locale' ? ctx.locale : undefined,
    inject(names, callback) { if (names[0] === 'configForms') callback(ctx) },
    effect: (callback) => callback(),
    slots: {
      inject: (_name, callback) => callback(),
      register(options, component) { registrations.push({ options, component }); return () => {} },
    },
  }
  mod.apply(ctx)
  const wrapper = registrations.find((row) => row.options.name === 'plugins.bundle.config').component
  const locale = wrapper({ scope: form, ctx })
  const card = locale.type(locale.props).children[0]
  return {
    setStatus: (value) => { status = value },
    setValues: value => { values = value },
    setLocale: tag => { active = tag },
    dictionaries,
    writes,
    setJob: (job) => { overrides = new Map([[6, job]]) },
    setFetchMode: (mode) => { fetchMode = mode },
    child(element) {
      // Separate component state. The parent's slot zero forces the card open.
      hooks = []; effects = []; setters = []; stateIndex = 100
      const tree = element.type(element.props)
      return { tree, effects: [...effects] }
    },
    commit() { for (const item of setters) overrides.set(item.index, item.value) },
    render() {
      hooks = []; effects = []; setters = []; stateIndex = 0
      const tree = card.type(card.props)
      return { hooks: [...hooks], effects: [...effects], tree }
    },
    async runTimer() {
      const [id, callback] = timers.entries().next().value
      timers.delete(id)
      callback()
      await new Promise(setImmediate)
    },
    get timers() { return timers },
    get pollingCalls() { return pollingCalls },
    get setters() { return setters },
  }
}

// Unlike the observation-only card fixture above, this runner preserves hook
// state and compares the real dependency arrays across parent-driven renders.
function draftFixture(initial = { status: 'loading' }) {
  let declaration, stateIndex = 0, effectIndex = 0, dirty = false, tree
  const states = [], dependencies = [], cleanups = [], effects = [], writes = []
  const React = {
    Component: function () {},
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initialValue) {
      const index = stateIndex++
      if (!(index in states)) states[index] = typeof initialValue === 'function' ? initialValue() : initialValue
      return [states[index], (value) => {
        const next = typeof value === 'function' ? value(states[index]) : value
        if (!Object.is(next, states[index])) { states[index] = next; dirty = true }
      }]
    },
    useEffect(callback, next) {
      const index = effectIndex++, previous = dependencies[index]
      if (!previous || previous.length !== next.length || next.some((value, i) => !Object.is(value, previous[i]))) {
        dependencies[index] = next
        effects.push(() => { cleanups[index]?.(); cleanups[index] = callback() })
      }
    },
  }
  const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  assert.ok(source.includes('return module.exports;'))
  vm.runInNewContext(source.replace('return module.exports;', 'exports.testCard = GitBashCard; return module.exports;'), {
    window: { __ModuleLoader__: { load(value) { declaration = value } } }, console,
    fetch: async () => ({ ok: false, status: 503 }), setTimeout, clearTimeout,
  })
  const Card = declaration.factory((name) => name === 'react' ? React : {}).testCard
  function form(snapshot) {
    return {
      snapshot, accepted: true,
      getSnapshot() { return this.snapshot },
      set(key, value) { writes.push({ scope: this, key, value }); return Promise.resolve(this.accepted) },
    }
  }
  const own = form(initial)
  const props = { scope: own, ctx: { get: () => undefined }, view: 'page', t: (key) => key }
  function render() {
    for (let turn = 0; turn < 20; turn++) {
      stateIndex = effectIndex = 0; effects.length = 0; dirty = false
      tree = Card(props)
      for (const effect of effects) effect()
      if (!dirty) return tree
    }
    assert.fail('hook fixture did not settle')
  }
  const nodes = () => walk(render())
  function controls() {
    let input = nodes().find((node) => node.type === 'input' && node.props.placeholder === 'C:/Program Files/Git/bin/bash.exe')
    if (!input) {
      const fold = nodes().find((node) => node.props.className === 'gb-foldHead' && walk(node).some((child) => child.children?.includes('sec.executor')))
      assert.ok(fold)
      fold.props.onClick()
      input = nodes().find((node) => node.type === 'input' && node.props.placeholder === 'C:/Program Files/Git/bin/bash.exe')
    }
    return { input, save: nodes().find((node) => node.type === 'button' && node.props.className?.includes('gb-saveBtn')) }
  }
  return { own, form, writes, render, controls, nodes, setScope: (scope) => { props.scope = scope }, dispose: () => cleanups.forEach((cleanup) => cleanup?.()) }
}

function walk(node) {
  return !node || typeof node !== 'object' ? [] : [node, ...(node.children ?? []).flat(Infinity).flatMap(walk)]
}

const diagnosticChild = f => walk(f.render().tree).find(el => el.type?.name === 'Diagnostics')
test('client: diagnostics request only in the open fold; filter both UI and copy, never persist a response', async () => {
  const closed = cardFixture({ expanded: true })
  closed.setStatus('ready')
  assert.equal(diagnosticChild(closed), undefined)
  const requests = [], copies = []
  const f = cardFixture({ expanded: true, clipboard: { writeText: text => copies.push(text) },
    diagnostics(url, init) {
      requests.push({ url, init })
      return { ok: true, json: async () => ({ version: '0.59.0', node: '24.0.0-secret', policy: 'danger-full-access secret',
        bashAvailable: true, agents: 1, ptc: 0, registered: { bash: 1, extra: 'secret' }, visible: { bash: 'secret', pwsh: -1 },
        jobs: { running: 1, finished: 2, output: 'secret' }, storage: { storedBytes: 123, path: 'C:/secret' },
        env: { token: 'secret' }, command: 'secret' }) }
    } })
  f.setStatus('ready'); f.setValues({ bashPath: 'C:/secret', nativeQuotaMiB: 22 })
  const element = diagnosticChild(f)
  assert.ok(element); assert.equal(requests.length, 0)
  const cleanup = f.child(element).effects[0]()
  await new Promise(setImmediate); f.commit()
  const view = f.child(element)
  assert.equal(requests.length, 1); assert.equal(requests[0].init.cache, 'no-store')
  assert.doesNotMatch(JSON.stringify(view.tree), /secret/)
  assert.match(JSON.stringify(view.tree), /123 B/)
  assert.match(JSON.stringify(view.tree), /Unknown/)
  const nodes = walk(view.tree)
  const [refresh, copy] = nodes.filter(n => n.type === 'button')
  assert.equal(copy.props.disabled, false)
  await copy.props.onClick()
  assert.doesNotMatch(copies[0], /secret|command|token/)
  const data = JSON.parse(copies[0]); assert.equal(data.version, '0.59.0')
  assert.equal(data.node, null); assert.equal(data.policy, null); assert.equal(data.registered.bash, 1)
  assert.equal(data.visible.bash, null); assert.equal(data.visible.pwsh, null); assert.equal(data.storage.storedBytes, 123)
  const [quota, hours] = nodes.filter(n => n.type === 'select')
  assert.equal(quota.props.value, 22); assert.equal(hours.props.value, 24)
  assert.deepEqual(f.writes, [])
  quota.props.onChange({ target: { value: '0' } }); hours.props.onChange({ target: { value: '72' } })
  nodes.find(n => n.type === 'input').props.onChange({ target: { checked: true } })
  assert.deepEqual(f.writes, [{ key: 'nativeQuotaMiB', value: 0 }, { key: 'nativeRetentionHours', value: 72 }, { key: 'nativeSaveAll', value: true }])
  refresh.props.onClick(); f.commit(); cleanup()
  assert.equal(requests[0].init.signal.aborted, true)
  const release = f.child(element).effects[0](); assert.equal(requests.length, 2)
  release(); assert.equal(f.timers.size, 0)
})

test('client: diagnostics discard late responses on disposal and stay idle on HTTP errors', async () => {
  const pending = Promise.withResolvers(); let calls = 0, signal
  const f = cardFixture({ expanded: true, diagnostics: (_, init) => {
    signal = init.signal
    return ++calls === 1 ? pending.promise : { ok: false, status: 503 }
  } })
  f.setStatus('ready'); const element = diagnosticChild(f)
  const release = f.child(element).effects[0](); const before = f.setters.length
  release(); assert.equal(signal.aborted, true)
  pending.resolve({ ok: true, json: async () => ({ version: '1.2.3' }) })
  await new Promise(setImmediate); assert.equal(f.setters.length, before)
  const cleanup = f.child(element).effects[0](); await new Promise(setImmediate); f.commit()
  const tree = f.child(element).tree
  assert.ok(walk(tree).some(n => n.children.includes('Unknown')))
  assert.ok(walk(tree).some(n => n.type === 'button' && n.props.disabled))
  assert.equal(f.timers.size, 0); assert.equal(calls, 2); cleanup()
})

test('client: diagnostics controls follow all 21 live dictionaries without implicit writes', () => {
  const f = cardFixture({ expanded: true, diagnostics: () => { throw Error('unexpected fetch') } })
  f.setStatus('ready')
  for (const [tag, dict] of Object.entries(f.dictionaries)) {
    f.setLocale(tag)
    const element = diagnosticChild(f)
    const nodes = walk(f.child(element).tree)
    for (const key of ['diag.copy', 'diag.quota', 'diag.hours', 'diag.all', 'diag.note']) {
      assert.ok(dict[key] && nodes.some(n => n.children.includes(dict[key])), tag + ' ' + key)
    }
  }
  assert.deepEqual(f.writes, [])
})

test('client: clipboard denial is localized and a pending copy cannot update a disposed diagnostic card', async () => {
  const pending = Promise.withResolvers()
  let copies = 0
  const f = cardFixture({ expanded: true, diagnostics: () => ({ ok: true, json: async () => ({ agents: 1 }) }),
    clipboard: { writeText() { if (++copies === 1) throw Error('private clipboard error'); return pending.promise } } })
  f.setStatus('ready')
  const element = diagnosticChild(f)
  const cleanup = f.child(element).effects[0]()
  await new Promise(setImmediate); f.commit()
  const copy = () => walk(f.child(element).tree).filter(n => n.type === 'button')[1].props.onClick()
  await copy(); f.commit()
  const denied = f.child(element).tree
  assert.ok(walk(denied).some(n => n.children.includes(f.dictionaries.en['diag.failed'])))
  assert.doesNotMatch(JSON.stringify(denied), /private clipboard error/)
  const late = copy(); cleanup()
  pending.resolve(); await late
  assert.equal(f.setters.length, 0)
})

test('client: bash draft hydrates when loading first becomes ready through a parent render', async (t) => {
  const f = draftFixture()
  t.after(f.dispose)
  assert.equal(f.render(), null)
  f.own.snapshot = { status: 'ready', value: { bashPath: 'Q:/Git/bin/bash.exe' } }
  // Core owns the ConfigForm subscription and rerenders this child on arrival.
  f.render()
  const { input, save } = f.controls()
  assert.equal(input.props.value, 'Q:/Git/bin/bash.exe')
  save.props.onClick()
  await new Promise(setImmediate)
  assert.equal(f.writes.at(-1).value, 'Q:/Git/bin/bash.exe', 'untouched save must not clear the existing path')
  assert.ok(f.controls().save.props.className.includes('gb-saved'))
})

test('client: bash draft hydrates on a ready initial mount', (t) => {
  const f = draftFixture({ status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } })
  t.after(f.dispose)
  assert.equal(f.controls().input.props.value, 'R:/Git/bin/bash.exe')
})

test('client: pristine bash draft follows a later mirror path update', (t) => {
  const f = draftFixture({ status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } })
  t.after(f.dispose)
  assert.equal(f.controls().input.props.value, 'R:/Git/bin/bash.exe')
  f.own.snapshot = { status: 'ready', value: { bashPath: 'T:/external/Git/bin/bash.exe' } }
  assert.equal(f.controls().input.props.value, 'T:/external/Git/bin/bash.exe')
})

test('client: dirty bash draft survives later mirror refreshes', (t) => {
  const f = draftFixture({ status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } })
  t.after(f.dispose)
  f.controls().input.props.onChange({ target: { value: 'S:/edited/Git/bin/bash.exe' } })
  f.own.snapshot = { status: 'ready', value: { bashPath: 'T:/external/Git/bin/bash.exe', posixPaths: true } }
  assert.equal(f.controls().input.props.value, 'S:/edited/Git/bin/bash.exe')
  assert.ok(!f.controls().save.props.className.includes('gb-saved'))
})

test('client: scope change discards the former scope draft and hydrates the new ready snapshot', (t) => {
  const f = draftFixture({ status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } })
  t.after(f.dispose)
  f.controls().input.props.onChange({ target: { value: 'S:/unsaved/Git/bin/bash.exe' } })
  const other = f.form({ status: 'loading' })
  f.setScope(other)
  assert.equal(f.render(), null)
  other.snapshot = { status: 'ready', value: { bashPath: 'U:/other/Git/bin/bash.exe' } }
  assert.equal(f.controls().input.props.value, 'U:/other/Git/bin/bash.exe')
  const third = f.form({ status: 'ready', value: {} })
  f.setScope(third)
  assert.equal(f.controls().input.props.value, '')
})

for (const newScopeSaved of [false, true]) {
  test(`client: a pending former-scope save cannot change the new scope saved state (${newScopeSaved})`, async (t) => {
    const f = draftFixture({ status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } })
    t.after(f.dispose)
    let acceptOld
    f.own.accepted = new Promise((resolve) => { acceptOld = resolve })
    f.controls().save.props.onClick()
    const other = f.form({ status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } })
    f.setScope(other)
    assert.ok(!f.controls().save.props.className.includes('gb-saved'))
    if (newScopeSaved) {
      f.controls().save.props.onClick()
      await new Promise(setImmediate)
    }
    acceptOld(true)
    await new Promise(setImmediate)
    assert.equal(f.controls().save.props.className.includes('gb-saved'), newScopeSaved)
    assert.equal(f.controls().input.props.value, 'R:/Git/bin/bash.exe')
  })
}

for (const change of ['edit', 'scope roundtrip']) {
  test(`client: a pending save cannot mark a replacement draft saved after ${change}`, async (t) => {
    const f = draftFixture({ status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } })
    t.after(f.dispose)
    let acceptOld
    f.own.accepted = new Promise((resolve) => { acceptOld = resolve })
    f.controls().save.props.onClick()
    if (change === 'edit') {
      f.controls().input.props.onChange({ target: { value: 'S:/edited/Git/bin/bash.exe' } })
    } else {
      f.setScope(f.form({ status: 'ready', value: { bashPath: 'T:/other/Git/bin/bash.exe' } }))
      f.render()
      f.setScope(f.own)
      f.render()
    }
    acceptOld(true)
    await new Promise(setImmediate)
    assert.ok(!f.controls().save.props.className.includes('gb-saved'))
  })
}

test('client: refused bash save keeps the dirty draft and never claims success', async (t) => {
  const f = draftFixture({ status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } })
  t.after(f.dispose)
  f.own.accepted = false
  f.controls().input.props.onChange({ target: { value: '  S:/edited/Git/bin/bash.exe  ' } })
  f.controls().save.props.onClick()
  await new Promise(setImmediate)
  assert.equal(f.writes.at(-1).value, 'S:/edited/Git/bin/bash.exe')
  f.own.snapshot = { status: 'ready', value: { bashPath: 'R:/Git/bin/bash.exe' } }
  assert.equal(f.controls().input.props.value, '  S:/edited/Git/bin/bash.exe  ')
  assert.ok(!f.controls().save.props.className.includes('gb-saved'))
  assert.ok(f.nodes().some((node) => node.children?.some((child) => typeof child === 'string' && child.includes('bash.saveFailed'))))
})

test('client: pending, ready and unavailable snapshots call the same hooks', () => {
  const fixture = cardFixture()
  const pending = fixture.render()
  fixture.setStatus('ready')
  const ready = fixture.render()
  fixture.setStatus('unavailable')
  const unavailable = fixture.render()
  assert.deepEqual(pending.hooks, ready.hooks)
  assert.deepEqual(unavailable.hooks, ready.hooks)
  // v0.45.0 added the init-script draft hydration alongside the bash-path one;
  // the alpha.2 Python PTC removal dropped the Windows-host state hook.
  assert.equal(ready.hooks.filter((kind) => kind === 'effect').length, 5)
  assert.equal(pending.effects.at(-2)(), undefined)
  assert.equal(pending.effects.at(-1)(), undefined)
  assert.equal(fixture.timers.size, 0)
})

for (const failure of ['network-error', 'http-error']) {
  test(`client: job polling retries after ${failure} and cancels on cleanup`, async () => {
    const fixture = cardFixture()
    fixture.setStatus('ready')
    fixture.setJob({ finished: false, done: 0, total: 1, results: [] })
    fixture.setFetchMode(failure)
    const render = fixture.render()
    const cleanup = render.effects.at(-1)()
    assert.equal(fixture.timers.size, 1)
    await fixture.runTimer()
    assert.equal(fixture.pollingCalls, 1)
    assert.equal(fixture.timers.size, 1, 'a failed fetch must leave a retry timer')
    assert.equal(fixture.setters.filter((row) => row.index === 6).length, 0)
    fixture.setFetchMode('success')
    await fixture.runTimer()
    assert.equal(fixture.pollingCalls, 2)
    assert.equal(fixture.setters.filter((row) => row.index === 6).length, 1)
    cleanup()
    assert.equal(fixture.timers.size, 0)
  })
}

test('client: cleanup prevents a failed in-flight poll from scheduling a retry', async () => {
  const fixture = cardFixture()
  fixture.setStatus('ready')
  fixture.setJob({ finished: false, done: 0, total: 1, results: [] })
  fixture.setFetchMode('network-error')
  const cleanup = fixture.render().effects.at(-1)()
  const polling = fixture.runTimer()
  cleanup()
  await polling
  assert.equal(fixture.timers.size, 0)
  assert.equal(fixture.setters.filter((row) => row.index === 6).length, 0)
})

test('client: experimental switch defaults ON and writes the authoritative field both ways', async () => {
  const f = cardFixture({ expanded: true });
  f.setStatus('ready');
  const walk = node => !node || typeof node !== 'object' ? [] : [node, ...(node.children ?? []).flat(Infinity).flatMap(walk)];
  const buttons = () => walk(f.render().tree).filter(node => node.type === 'button' && String(node.props.onClick).includes('experimentalNative'));
  let controls = buttons();
  assert.equal(controls.length, 2);
  assert.ok(controls[0].props.className.includes('gb-segActive'));
  controls[1].props.onClick();
  await new Promise(setImmediate);
  assert.equal(f.writes.at(-1).key, 'experimentalNative');
  assert.equal(f.writes.at(-1).value, false);
  f.setValues({ experimentalNative: false });
  controls = buttons();
  assert.ok(controls[1].props.className.includes('gb-segActive'));
  controls[0].props.onClick();
  await new Promise(setImmediate);
  assert.equal(f.writes.at(-1).value, true);
  const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  for (const key of ['experimental.label', 'experimental.hint']) assert.equal(source.split('"' + key + '":').length - 1, 21);
  const labels = [...source.matchAll(/"experimental.label": ("(?:[^"\\]|\\.)*")/g)].map(match => JSON.parse(match[1]));
  assert.equal(labels.filter(label => label === labels[1]).length, 1, 'only English uses the English placeholder');
  const hints = [...source.matchAll(/"experimental.hint": ("(?:[^"\\]|\\.)*")/g)].map(match => JSON.parse(match[1]));
  for (const hint of hints) for (const fact of ['gitbash_native', 'gitbash_to_native_path', 'UNCONFINED', 'danger-full-access']) assert.ok(hint.includes(fact));
});

test('client: path tool switch defaults ON and writes pathTool both ways', async () => {
  const f = cardFixture({ expanded: true });
  f.setStatus('ready');
  const walk = node => !node || typeof node !== 'object' ? [] : [node, ...(node.children ?? []).flat(Infinity).flatMap(walk)];
  const buttons = () => walk(f.render().tree).filter(node => node.type === 'button' && String(node.props.onClick).includes('pathTool'));
  let controls = buttons();
  assert.equal(controls.length, 2);
  // Default true (undefined counts as ON, exactly like the host reader).
  assert.ok(controls[0].props.className.includes('gb-segActive'));
  controls[1].props.onClick();
  await new Promise(setImmediate);
  assert.equal(f.writes.at(-1).key, 'pathTool');
  assert.equal(f.writes.at(-1).value, false);
  f.setValues({ pathTool: false });
  controls = buttons();
  assert.ok(controls[1].props.className.includes('gb-segActive'));
  controls[0].props.onClick();
  await new Promise(setImmediate);
  assert.equal(f.writes.at(-1).key, 'pathTool');
  assert.equal(f.writes.at(-1).value, true);

  const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  for (const key of ['pathTool.label', 'pathTool.hint']) assert.equal(source.split('"' + key + '":').length - 1, 21);
  const labels = [...source.matchAll(/"pathTool.label": ("(?:[^"\\]|\\.)*")/g)].map(match => JSON.parse(match[1]));
  assert.equal(labels.filter(label => label === labels[1]).length, 1, 'only English uses the English placeholder');
  const hints = [...source.matchAll(/"pathTool.hint": ("(?:[^"\\]|\\.)*")/g)].map(match => JSON.parse(match[1]));
  for (const hint of hints) for (const fact of ['gitbash_native', 'gitbash_to_native_path', 'fail-closed']) assert.ok(hint.includes(fact));
});

function programControls(f) {
  const nodes = walk(f.render().tree)
  function buttons(label) {
    const group = nodes.find(node => node.props.role === 'group' && node.props['aria-label'] === label)
    assert.ok(group, `missing setting: ${label}`)
    return walk(group).filter(node => node.type === 'button')
  }
  return { mode: buttons(f.dictionaries.en['code.label']), temp: buttons(f.dictionaries.en['temp.label']) }
}

test('client: run_code defaults to Strict and inherits only the old TEMP/TMP choice', () => {
  const f = cardFixture({ expanded: true })
  f.setStatus('ready')
  for (const [value, legacy, seed] of [
    [{}, false, true],
    [{ codePaths: true }, false, true],
    [{ codePaths: false }, false, false],
    [{ codePaths: false, programPathMode: 'legacy' }, true, false],
    [{ codePaths: false, programTemp: true }, false, true],
    [{ codePaths: true, programPathMode: 'strict', programTemp: false }, false, false],
    [{ programPathMode: 'other', programTemp: false }, false, false],
  ]) {
    f.setValues(Object.freeze(value))
    const { mode, temp } = programControls(f)
    assert.deepEqual(mode.map(button => button.props['aria-pressed']), [!legacy, legacy])
    assert.deepEqual(temp.map(button => button.props['aria-pressed']), [seed, !seed])
    for (const button of [...mode, ...temp]) {
      assert.equal(button.props.className.includes('gb-segActive'), button.props['aria-pressed'])
      if (button.props['aria-pressed']) button.props.onClick()
    }
  }
  assert.deepEqual(f.writes, [], 'opening the card or reselecting a value must not migrate a profile')
})

test('client: run_code buttons write each new field independently and never write codePaths', async () => {
  const f = cardFixture({ expanded: true })
  f.setStatus('ready')
  f.setValues({ codePaths: false })
  programControls(f).mode[1].props.onClick()
  f.setValues({ codePaths: false, programPathMode: 'legacy' })
  programControls(f).temp[0].props.onClick()
  f.setValues({ programPathMode: 'legacy', programTemp: true })
  programControls(f).mode[0].props.onClick()
  f.setValues({ programPathMode: 'strict', programTemp: true })
  programControls(f).temp[1].props.onClick()
  await new Promise(setImmediate)
  assert.deepEqual(f.writes, [
    { key: 'programPathMode', value: 'legacy' }, { key: 'programTemp', value: true },
    { key: 'programPathMode', value: 'strict' }, { key: 'programTemp', value: false },
  ])
})

test('client: run_code shows the Legacy risk before opt-in and explains the full opt-out in all 21 locales', () => {
  const f = cardFixture({ expanded: true })
  f.setStatus('ready')
  assert.equal(Object.keys(f.dictionaries).length, 21)
  for (const [tag, copy] of Object.entries(f.dictionaries)) {
    f.setLocale(tag)
    const nodes = walk(f.render().tree)
    for (const key of ['code.strict', 'code.legacy', 'code.hint', 'temp.hint']) {
      assert.ok(copy[key] && nodes.some(node => node.children.includes(copy[key])), `${tag}: ${key}`)
    }
    assert.ok(copy['temp.label'] && nodes.some(node => node.props['aria-label'] === copy['temp.label']), tag)
    assert.match(copy['code.hint'], /Strict.*⚠.*Legacy/, tag)
    assert.match(copy['temp.hint'], /TEMP\/TMP.*codePaths.*Strict/, tag)
  }
  assert.match(f.dictionaries.zh['code.hint'], /误改.*路由.*搜索/)
  assert.match(f.dictionaries.en['code.hint'], /routes.*search/)
})
