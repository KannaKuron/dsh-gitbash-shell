import test from 'node:test'
import assert from 'node:assert/strict'
import { Context, Service } from '@deepseek-ai/cordis'
import { createNativeToolModule, renderNativeResult, NATIVE_OUTPUT_SCHEMA } from '../src/native-tool.js'
import { nativePath, parseNativeRequest } from '../src/native-executor.js'
import { processOutcome } from '../src/bash-render.js'

const typedPath = value => ({ kind: 'path', value })
const translate = value => value.startsWith('/c/') ? `C:/${value.slice(3)}` : value
const options = { platform: 'win32', translateMsysPath: translate, sessionCwd: 'C:/fixed' }
const request = patch => ({ description: 'Fixed native review sentinel', executable: typedPath('C:/fixed/producer.exe'), argv: [], ...patch })

// Actual repository Cordis lifecycle; controlled Jobs/executor seam, no OS spawn,
// artifacts, environment reads, profile changes or timers needed for promotion.
async function promotionFixture(t, { lossy = false, gapBefore = false, gapChannel = 'stdout', spillPaths = [], mode = 'danger-full-access', controller = true, modern = false, wait: waitResult } = {}) {
  const root = new Context()
  const definitions = new Map()
  const disposers = []
  const events = []
  const entries = []
  const counts = { admission: 0, reads: 0, workspace: 0, artifact: 0, spawn: 0 }
  let finish, hooks, started
  const ready = new Promise(resolve => { started = resolve })
  class Tools extends Service {
    constructor(ctx) { super(ctx, 'tools') }
    getAll() { return [...definitions.keys()].map(name => ({ name })) }
    register(definition) {
      return this.ctx.effect(() => {
        definitions.set(definition.name, definition)
        return () => definitions.delete(definition.name)
      })
    }
  }
  class Local extends Service {
    static inject = ['subprocess']
    constructor(ctx) { super(ctx, 'shell') }
    resolve(spec) { return spec }
    async executeArgv() {
      const proc = { status: 'running', exitCode: null, signal: null,
        done: new Promise(resolve => { finish = () => { proc.status = 'completed'; proc.exitCode = 7; resolve() } }),
        result: async () => ({ exitCode: 7, signal: null, timedOut: false, aborted: false,
          stdout: { text: '', truncated: false }, stderr: { text: '', truncated: false } }),
        kill() { finish(); return true }, readOutput() {},
      }
      started()
      return proc
    }
  }
  function createScope(owner) {
    let ctx
    const fiber = owner.plugin(value => { ctx = value })
    return { fiber, get ctx() { return ctx }, dispose: () => fiber.dispose() }
  }
  const chunks = [
    { channel: 'stdout', text: 'RETAINED_TAIL', ...(gapBefore && gapChannel === 'stdout' ? { gapBefore: true } : {}) },
    { channel: 'stderr', text: 'FIXED_STDERR', ...(gapBefore && gapChannel === 'stderr' ? { gapBefore: true } : {}) },
  ]
  const job = { output: { spillPaths } }
  const jobs = {
    start(spec) {
      counts.admission++
      events.push(['start', spec])
      if (!controller) throw new Error('no job controller')
      entries.push({ id: 'fixed-owned-job', attached: spec.attached === true })
      hooks = spec.run()
      return 'fixed-owned-job'
    },
    async wait(id, timeoutMs, owner, signal) {
      events.push(['wait', id, timeoutMs, owner, signal !== undefined])
      await ready
      await Promise.resolve()
      if (waitResult) return waitResult({ id, timeoutMs, owner, signal, entries, hooks, finish })
      return { status: 'running' }
    },
    read(id, owner) {
      events.push(['read', id, owner])
      counts.reads++
      return { chunks: counts.reads === 1 ? chunks : [], lossy, job }
    },
    kill(id, owner, reason) { events.push(['kill', id, owner, reason]); hooks.cancel(reason ?? 'fixed cleanup') },
    ...(modern ? {
      detach(id, owner) {
        events.push(['detach', id, owner])
        const entry = entries.find(value => value.id === id)
        if (!entry) throw new Error('detach of unregistered job')
        entry.attached = false
      },
      remove(id, owner) {
        events.push(['remove', id, owner])
        const index = entries.findIndex(value => value.id === id)
        if (index < 0) throw new Error('remove of unregistered job')
        entries.splice(index, 1)
      },
    } : {}),
  }
  for (const [name, service] of Object.entries({
    sandboxPolicy: { resolve: () => mode === undefined ? undefined : ({ mode }) },
    workingDirectory: { ensure: async () => { counts.workspace++; return 'C:/fixed' } },
    shellEnv: { collect: () => ({}) },
    subprocess: { spawn() { counts.spawn++; throw new Error('NO_OS_SPAWN') } }, jobs,
  })) disposers.push(root.provide(name, service))
  const toolsFiber = root.plugin(Tools); await toolsFiber
  disposers.push(() => toolsFiber.dispose())
  const native = root.plugin(createNativeToolModule({ platform: 'win32',
    toolsModule: { defineTool: value => value }, localBashModule: { LocalBashExecutor: Local }, createScope,
    createArtifactDirectory() { counts.artifact++; return 'C:/fixed-no-directory-created' },
    createNativeOutputAdapter: () => ({ spawn() { counts.spawn++; throw new Error('NO_OS_SPAWN') } }),
  }))
  await native
  await new Promise(resolve => setImmediate(resolve))
  disposers.push(() => native.dispose())
  t.after(async () => {
    finish?.()
    if (hooks) await hooks.done
    for (const dispose of disposers.reverse()) await dispose()
  })
  return { counts, jobs, events, entries, ready, finishProcess: () => finish?.(),
    run: (execOverrides = {}, patches = {}) => definitions.get('gitbash_native').execute(request({ timeoutMs: 1000, ...patches }), {
      agent: { id: 'fixed-owner', ctx: root, session: {} }, signal: new AbortController().signal, ...execOverrides,
    }),
  }
}

for (const [label, metadata] of [
  ['lossy', { lossy: true, spillPaths: ['C:/fixed/raw.bin', 'C:/fixed/decoded.log'] }],
  ['gap without lossy', { lossy: false, gapBefore: true, spillPaths: ['C:/fixed/gap.log'] }],
  ['stderr gap without lossy', { lossy: false, gapBefore: true, gapChannel: 'stderr' }],
  ['loss without spill', { lossy: true }],
]) test(`R04: promotion retains consumed ${label} metadata`, async t => {
  const f = await promotionFixture(t, metadata)
  const value = await f.run()
  assert.equal(value.kind, 'promoted')
  assert.match(value.output, /^RETAINED_TAIL\n\[stderr\]\nFIXED_STDERR/)
  assert.match(value.output, /some output was dropped from memory; full output:/)
  for (const spillPath of metadata.spillPaths ?? []) assert.ok(value.output.includes(spillPath))
  if (!metadata.spillPaths?.length) assert.match(value.output, /full output: \(unavailable\)/)
  assert.ok(renderNativeResult(value).includes(value.output))
  assert.equal(f.counts.reads, 1, 'promotion consumes the registry read exactly once')
  assert.deepEqual(f.jobs.read().chunks, [], 'later reads cannot recover consumed loss metadata')
  assert.equal(f.counts.spawn, 0)
  assert.equal(f.counts.admission, 1)
  const schema = NATIVE_OUTPUT_SCHEMA.oneOf.find(branch => branch.properties.kind.enum?.includes('promoted'))
  assert.equal(schema.additionalProperties, false)
  assert.ok(Object.keys(value).every(key => Object.hasOwn(schema.properties, key)), 'do not widen the closed DTO')
})

test('R04: lossless promotion does not warn even when spill paths exist', async t => {
  const f = await promotionFixture(t, { spillPaths: ['C:/fixed/not-a-loss.log'] })
  const value = await f.run()
  assert.equal(value.output, 'RETAINED_TAIL\n[stderr]\nFIXED_STDERR')
  assert.doesNotMatch(renderNativeResult(value), /dropped|not-a-loss/)
})

for (const mode of ['read-only', 'workspace-write', 'unknown']) test(`R04: ${mode} policy still refuses before admission`, async t => {
  const f = await promotionFixture(t, { mode })
  await assert.rejects(f.run(), /refuses/)
  assert.deepEqual(f.counts, { admission: 0, reads: 0, workspace: 0, artifact: 0, spawn: 0 })
})
test('R04: controller admission refusal cannot start an executor', async t => {
  const f = await promotionFixture(t, { controller: false })
  await assert.rejects(f.run(), /no job controller/)
  assert.equal(f.counts.admission, 1)
  assert.equal(f.counts.artifact, 0)
  assert.equal(f.counts.spawn, 0)
})

test('alpha1: native foreground attaches, stays out of job_list, then promotes by detaching once', async t => {
  let visibleDuringWait
  const f = await promotionFixture(t, { modern: true, wait({ entries }) {
    visibleDuringWait = entries.filter(entry => entry.attached !== true)
    return { status: 'running' }
  } })
  const value = await f.run({ callId: 'native-call', rootCallId: 'native-root' })
  const spec = f.events.find(event => event[0] === 'start')[1]
  assert.equal(spec.attached, true)
  assert.equal(spec.description, request().description)
  assert.deepEqual(spec.toolCall, { callId: 'native-call', rootCallId: 'native-root' })
  assert.equal(spec.owner, 'fixed-owner')
  assert.deepEqual(visibleDuringWait, [])
  assert.equal(value.kind, 'promoted')
  assert.equal(value.jobId, 'fixed-owned-job')
  assert.equal(f.entries[0].attached, false, 'promoted job remains addressable and visible')
  assert.equal(f.counts.reads, 1)
  assert.deepEqual(f.events.map(event => event[0]), ['start', 'wait', 'detach', 'read'])
  assert.equal(f.events.find(event => event[0] === 'wait')[4], true, 'wait receives the call signal')
  assert.equal(f.events.find(event => event[0] === 'detach')[2], 'fixed-owner')
})

test('alpha1: native foreground that finishes while attached is removed without detach or read', async t => {
  const f = await promotionFixture(t, { modern: true, wait({ finish }) { finish(); return { status: 'completed' } } })
  const value = await f.run()
  assert.equal(value.kind, 'foreground')
  assert.equal(value.exitCode, 7)
  assert.equal(f.counts.reads, 0)
  assert.equal(f.entries.length, 0)
  assert.deepEqual(f.events.map(event => event[0]), ['start', 'wait', 'remove'])
})

test('alpha1: native run_in_background starts visible without the foreground attached marker', async t => {
  const f = await promotionFixture(t, { modern: true })
  const value = await f.run({}, { timeoutMs: undefined, run_in_background: true })
  assert.equal(value.kind, 'background')
  assert.equal(value.jobId, 'fixed-owned-job')
  const spec = f.events.find(event => event[0] === 'start')[1]
  assert.equal(Object.hasOwn(spec, 'attached'), false)
  assert.equal(f.entries[0].attached, false)
  assert.equal(f.counts.reads, 0)
  assert.deepEqual(f.events.map(event => event[0]), ['start'])
  await f.ready
  f.finishProcess()
})

test('alpha1: aborted native wait kills and detaches a job that remains stopping', async t => {
  let waitStarted
  const waiting = new Promise(resolve => { waitStarted = resolve })
  let waits = 0
  const f = await promotionFixture(t, { modern: true, wait({ signal }) {
    waits++
    if (waits === 1) {
      waitStarted()
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('native wait aborted')), { once: true }))
    }
    return { status: 'running' }
  } })
  const control = new AbortController()
  const call = f.run({ signal: control.signal })
  await waiting
  control.abort()
  await assert.rejects(call, /native wait aborted/)
  assert.equal(f.entries[0].attached, false)
  const waitsSeen = f.events.filter(event => event[0] === 'wait')
  assert.equal(waitsSeen.length, 2)
  assert.equal(waitsSeen[0][4], true)
  assert.equal(waitsSeen[1][4], false, 'cleanup wait has no caller signal')
  assert.deepEqual(f.events.map(event => event[0]), ['start', 'wait', 'kill', 'wait', 'detach'])
  assert.equal(f.events.find(event => event[0] === 'kill')[3], 'tool call aborted')
  assert.equal(f.counts.reads, 0)
})

for (const [exitCode, detail] of [[null, 'exit code: null'], [undefined, 'exit code: unknown'], [7, 'exit code: 7'], [0, 'exit code: 0']]) {
  test(`R09: completed job preserves exit fact ${String(exitCode)}`, () => {
    assert.deepEqual(processOutcome({ status: 'completed', exitCode }), { status: 'completed', detail })
  })
}
test('R09: killed job keeps interruption terminology even with exit zero', () => {
  assert.deepEqual(processOutcome({ status: 'killed', signal: 'SIGTERM', exitCode: 0 }), { status: 'killed', detail: 'signal: SIGTERM' })
  assert.deepEqual(processOutcome({ status: 'killed', signal: null, exitCode: null }), { status: 'killed', detail: 'killed before exit' })
})

for (const prefix of ['C:/fixed/%fixed%', 'C:\\fixed\\%fixed%', '//server/share/%fixed%', '/c/fixed/%fixed%']) {
  for (const field of ['executable', 'argv', 'cwd']) test(`R10: absolute percent literal in ${field}: ${prefix}`, () => {
    const patch = field === 'executable' ? { executable: typedPath(`${prefix}/producer.exe`) }
      : field === 'argv' ? { argv: [typedPath(`${prefix}/input.txt`), { kind: 'literal', value: '%fixed%' }] }
      : { cwd: typedPath(prefix) }
    const result = parseNativeRequest(request(patch), options)
    assert.ok((field === 'argv' ? result.argv[0] : result[field]).includes('%fixed%'))
    if (field === 'argv') assert.equal(result.argv[1], '%fixed%')
  })
}
test('R10: absolute internal dollar/home characters are data, including default cwd', () => {
  const result = parseNativeRequest(request({ executable: typedPath('C:/$fixed/~/producer.exe'),
    argv: [typedPath('/c/$fixed/~/input.txt')] }), { ...options, sessionCwd: 'C:/%fixed%/$literal/~literal' })
  assert.equal(result.executable, 'C:\\$fixed\\~\\producer.exe')
  assert.equal(result.argv[0], 'C:\\$fixed\\~\\input.txt')
  assert.equal(result.cwd, 'C:\\%fixed%\\$literal\\~literal')
})
test('R10: percent literals introduced by a resolved MSYS mount stay literal', () => {
  assert.equal(nativePath(typedPath('/tmp/input.txt'), value => value === '/tmp/input.txt' ? 'C:/%fixed%/input.txt' : value, 'win32'), 'C:\\%fixed%\\input.txt')
})
for (const value of ['%TEMP%/input.txt', '$HOME/input.txt', '${TEMP}/input.txt', '~/input.txt', 'relative/%fixed%/input.txt', 'C:relative/%fixed%', '/unknown/%fixed%']) {
  test(`R10: unresolved or variable-prefixed paths remain refused: ${value}`, () => {
    assert.throws(() => nativePath(typedPath(value), translate, 'win32'), /absolute|expansion/)
  })
}
test('R10: variable prefixes never reach an expanding translator', () => {
  let translations = 0
  for (const value of ['%TEMP%/input.txt', '$HOME/input.txt', '~/input.txt']) {
    assert.throws(() => nativePath(typedPath(value), () => { translations++; return 'C:/expanded/input.txt' }, 'win32'), /expansion/)
  }
  assert.equal(translations, 0)
})
