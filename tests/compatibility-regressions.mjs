import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bashDescription, createBashToolModule } from '../src/bash-tool.js'
import { listedToolNames, remoteBinding, rootInterface, usesBindingView } from '../src/tool-face.js'
import { createExecHostBashRunners } from '../src/exec-host-bash.js'
import { createEnvironmentBashRunners } from '../src/environment-bash.js'
import { renderResult, renderBackground, renderJobRead, renderPromoted, processOutcome, bashPresentationMeta, terminalResult } from '../src/bash-render.js'

const sandbox = { mode: 'workspace-write', denied: false, enforcement: 'unconfined' }
const result = { stdout: { text: '', truncated: false }, stderr: { text: '', truncated: false }, exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: 1000, sandbox }

test('tool-face: independent view and root capabilities respect the supplied scope', () => {
  const child = {}
  const legacy = {
    get getAll() { throw new Error('unavailable') },
    definitions(scope) { assert.equal(this, legacy); return scope === child ? [] : [{ name: 'bash' }] },
    setExecutor() { assert.fail('observation must not mutate the root') },
  }
  assert.equal(usesBindingView(legacy), true)
  assert.equal(rootInterface(legacy), 'executor')
  assert.deepEqual(listedToolNames(legacy, child), [])
  assert.deepEqual(listedToolNames(legacy), ['bash'])
  const both = { getAll: () => [{ name: 'run_code' }], definitions: legacy.definitions, setExecutor() {}, setRoot() {} }
  assert.equal(rootInterface(both), 'root')
  assert.equal(usesBindingView(both), false)
  assert.deepEqual(listedToolNames(both), ['run_code'])
  assert.equal(rootInterface({}), undefined)
  assert.equal(listedToolNames({ schemas() { assert.fail() } }, child, { definitionsOnly: true }), undefined)
})

test('tool-face: host and environment binding precedence is explicit', () => {
  const environment = { id: 'old' }
  const host = { id: 'new' }
  assert.equal(remoteBinding({}), undefined)
  assert.deepEqual(remoteBinding({ environment }), { kind: 'environment', target: environment })
  assert.deepEqual(remoteBinding({ host, environment }), { kind: 'host', target: host })
  assert.deepEqual(remoteBinding({ host: null }), { kind: 'host', target: null })
})

for (const [create, service, key, prefix, label] of [
  [createExecHostBashRunners, 'execHosts', 'escalationHost', 'EXEC_HOST', 'host'],
  [createEnvironmentBashRunners, 'environments', 'escalationEnvironment', 'ENVIRONMENT', 'environment'],
]) {
  test(`remote contract: ${label} identity, validation, interruption and cancellation`, async () => {
    let validate, answer, cleanup
    const target = { id: 'box', cwd: '/mnt/src' }
    const call = { command: 'fixture', workdir: '../out', maxBytes: 20, timeoutMs: 20 }
    const registry = {
      handle(id) { assert.equal(id, 'box'); return 8 },
      get(handle) { assert.equal(handle, 8); return { displayName: 'remote box' } },
      define(fn, options) {
        validate = options.result.safeParse
        return async (handle, args, options) => {
          assert.equal(handle, 8)
          assert.equal(args.workdir, '../out')
          return answer(options)
        }
      },
    }
    const runner = create({ ctx: { inject([name], apply) {
      assert.equal(name, service)
      apply({ [service]: registry, effect: install => { cleanup = install() } })
    } }, escalationModes: [], sandboxModule: { remoteSandboxPolicy() {} }, warn: assert.fail })
    const signal = new AbortController().signal
    assert.deepEqual(await runner[key](target, signal), { name: 'remote box', directory: '/mnt/src' })
    const body = { kind: 'exited', cwd: '/mnt/out', stdout: result.stdout, stderr: result.stderr, exitCode: 7, signal: null }
    assert.equal(validate(body).success, true)
    for (const bad of [false, {}, { ...body, exitCode: '7' }, { ...body, stderr: {} }, { ...body, sandbox }]) {
      assert.equal(validate(bad).success, false)
    }
    answer = () => ({ kind: 'workdir', cwd: '/mnt/out' })
    await assert.rejects(runner.run(target, signal, call), new RegExp(`not a directory .*${label} "box"`))
    answer = () => ({ kind: 'platform', platform: 'win32' })
    await assert.rejects(runner.run(target, signal, call), { code: 'REMOTE_SHELL_UNSUPPORTED' })
    answer = ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    const timeout = await runner.run(target, signal, call)
    assert.equal(timeout.timedOut, true)
    assert.equal(timeout.cwd, '/mnt/out')
    assert.equal(timeout.exitCode, null)
    for (const [code, cancel, status, detail] of [
      ['RUN_STOPPED', true, 'killed', /stopped/], ['OUTCOME_UNKNOWN', false, 'failed', /before the command finished.*unknown/],
      ['OUTCOME_UNKNOWN', true, 'failed', /before it confirmed.*unknown/],
    ]) {
      answer = ({ awaitStop }) => { assert.equal(awaitStop, true); throw Object.assign(new Error('lost'), { code: `${prefix}_${code}` }) }
      const started = runner.start(target, call)
      assert.equal(started.cwd, '/mnt/out')
      const job = started.run({ append: assert.fail })
      if (cancel) job.cancel()
      const finished = await job.done
      assert.equal(finished.status, status)
      assert.match(finished.detail, detail)
      assert.ok(finished.detail.includes(`${label} "box"`))
    }
    cleanup()
    await assert.rejects(runner.run(target, signal, call), { code: `${label.toUpperCase()}_UNAVAILABLE` })
  })
}

// These programs only compute string values; no filesystem or subprocess calls.
test('compatibility: unconfined foreground warning survives process status and cancellation', () => {
  const completed = { ...result, kind: 'foreground', cwd: 'D:/work', exitCode: 2 }
  const text = renderResult(completed)
  assert.match(text, /unconfined.*NOT enforced/)
  assert.match(text, /\[exit code: 2\]$/)
  assert.deepEqual(terminalResult(text, bashPresentationMeta(completed)), {
    card: 'terminal', output: text.replace(/\n\[exit code: 2\]$/, ''), exitCode: 2,
  })
  for (const [facts, lastLine] of [
    [{ exitCode: 2 }, '[exit code: 2]'], [{ exitCode: null }, '[exit code: null]'],
    [{ exitCode: null, signal: 'SIGTERM' }, '[killed by signal: SIGTERM]'],
  ]) {
    const interrupted = { ...completed, ...facts, timedOut: true }
    const raw = renderResult(interrupted)
    assert.match(raw, /unconfined.*NOT enforced.*\n\[timed out after 1000ms\]/)
    assert.ok(raw.endsWith(lastLine))
    assert.equal(terminalResult(raw, bashPresentationMeta(interrupted)), undefined, 'retain timeout and full text in the generic card')
  }
  assert.doesNotMatch(renderResult({ ...result, sandbox: { mode: 'danger-full-access', denied: false } }), /unconfined/)
})

test('compatibility: unconfined warnings reach initial/background/promoted feedback', () => {
  assert.match(renderBackground('job1', sandbox), /started background job job1\n.*unconfined/)
  assert.equal(renderBackground('job1'), 'started background job job1')
  const delta = renderJobRead('data', false, [], sandbox, ['workspace-write'])
  assert.match(delta, /data\n.*unconfined/)
  assert.doesNotMatch(delta, /escalation available/, 'unconfined is not a denial or an escalation request')
  assert.match(processOutcome({ status: 'completed', exitCode: 0, sandbox }).detail, /unconfined/)
  const promoted = { jobId: 'job1', timeoutMs: 10, output: 'data', sandbox }
  assert.doesNotMatch(promoted.output, /unconfined/)
  assert.match(renderPromoted(promoted), /data\n.*moved to background[\s\S]*unconfined.*NOT enforced/)
  assert.equal((renderPromoted(promoted).match(/NOT enforced/g) ?? []).length, 1)
  assert.doesNotMatch(renderPromoted({ ...promoted, sandbox: { mode: 'danger-full-access', denied: false } }), /unconfined/)
  assert.doesNotMatch(renderPromoted({ jobId: 'job1', timeoutMs: 10, output: '' }), /sandbox:/)
  assert.match(renderPromoted({ ...promoted, sandbox: { mode: 'read-only', denied: true } }, ['workspace-write']), /sandbox:.*read-only[\s\S]*escalation available/)
  assert.match(renderPromoted({ ...promoted, sandbox: { mode: 'read-only', denied: false, runnerFailed: true } }), /runner itself failed/)
  assert.match(renderPromoted({ ...promoted, output: '' }), /moved to background[\s\S]*unconfined/)
  assert.match(renderJobRead('', true, ['spill'], sandbox, []), /output was dropped[\s\S]*unconfined/)
})

// ── issue #27: the module must survive hosts without a workingDirectory service ──
//
// 0.2.0-rc.2 provides no `workingDirectory` service. A hard inject of it left
// the whole module fiber permanently INACTIVE (apply() never ran, the tool
// never registered, cordis logged nothing) — and the activation log lied.
// The inject list must stay service-minimal; the cwd seam falls back to the
// rc.2-era official resolveWorkdir order (policy root ?? session header).

function issue27Fixture({ withWorkingDirectory }) {
  const definitions = new Map()
  let executed
  const executor = {
    sandboxMode: 'workspace-write',
    resolve: (request) => ({ ...request, timeoutMs: 1000 }),
    execute: async (spec) => {
      executed = spec
      return {
        result: async () => ({ stdout: { text: 'ok', truncated: false }, stderr: { text: '', truncated: false }, exitCode: 0, signal: null, timedOut: false, aborted: false, timeoutMs: 1000, sandbox: { mode: 'workspace-write', denied: false, enforcement: 'unconfined' } }),
      }
    },
  }
  const services = new Map([
    ['sandboxPolicy', { resolve: () => ({ mode: 'workspace-write', workspaceRoot: 'D:/work/ws' }) }],
  ])
  if (withWorkingDirectory) services.set('workingDirectory', { ensure: async () => 'C:/ensured/session-cwd' })
  const ctx = {
    get: (name) => services.get(name),
    inject: (_names, _fn) => {},
    systemPrompt: { section() {}, getSectionOrder: () => 100 },
    shellEnv: { collect: () => ({}) },
    tools: { register: (definition) => definitions.set(definition.name, definition) },
  }
  const logs = []
  const toolsModule = { defineTool: (options) => options }
  const module = createBashToolModule({ executor, toolsModule, sandboxModule: undefined, llmModule: undefined, log: (message) => logs.push(message) })
  const exec = { agent: { session: { header: { cwd: 'D:/work/ws' } } }, signal: new AbortController().signal, callId: 'i27' }
  return { module, ctx, definitions, executor, getExecuted: () => executed, logs, exec }
}

test('compatibility: a host WITHOUT workingDirectory still registers bash and falls back to the session cwd (issue #27)', async () => {
  const { module, ctx, definitions, getExecuted, exec } = issue27Fixture({ withWorkingDirectory: false })
  assert.deepEqual(module.inject, ['tools', 'systemPrompt', 'shellEnv'], 'workingDirectory stays an optional inject, never a hard dependency')
  module.apply(ctx, {})
  assert.ok(definitions.has('bash'), 'apply must register bash without workingDirectory present')
  const value = await definitions.get('bash').execute({ command: 'echo x', description: 'issue 27 cwd fallback' }, exec)
  assert.equal(value.isError ?? false, false)
  assert.equal(getExecuted().workdir, 'D:/work/ws', 'cwd falls back to policy root / session header, not the host process directory')
})

test('compatibility: a host WITH workingDirectory keeps the ensure() seam (issue #27, modern path)', async () => {
  const { module, ctx, definitions, getExecuted, exec } = issue27Fixture({ withWorkingDirectory: true })
  module.apply(ctx, {})
  await definitions.get('bash').execute({ command: 'echo x', description: 'issue 27 modern cwd' }, exec)
  assert.equal(getExecuted().workdir, 'C:/ensured/session-cwd', 'ensure() stays the primary cwd source on modern hosts')
})

test('compatibility: activation success requires an in-apply register signal, never a bare log (issue #27 false positive)', () => {
  const inlineTools = readFileSync(new URL('../src/inline-tools.js', import.meta.url), 'utf8')
  const bashTool = readFileSync(new URL('../src/bash-tool.js', import.meta.url), 'utf8')
  assert.doesNotMatch(bashTool, /inject: \['tools', 'systemPrompt', 'shellEnv', 'workingDirectory'\]/)
  assert.match(bashTool, /onRegistered\?\.\(\)/, 'the tool module reports the successful register() call from inside apply()')
  assert.match(inlineTools, /did not register for this agent/, 'the miss THROWS so the catch logs it and the finally disposes the scope (PR #28 shape)')
  assert.match(inlineTools, /waitRegistered/, 'the host waits for that signal before declaring activation')
  assert.doesNotMatch(inlineTools, /schemas\?\.\(agent\)/, 'alpha.3 PTC roots hide bindings, so no schemas read-back may remain')
  assert.match(inlineTools, /retained = true[\s\S]*activated for this agent/, 'retained (scope ownership) may only be set after the register signal passes')
})
