import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { Context } from '@deepseek-ai/cordis'
import { createScope } from '@deepseek-ai/dsh-scope'
import { listedTools } from '../src/tool-face.js'
import { ToolRuntime, defineTool } from '@deepseek-ai/dsh-tools'
import { LocalSubprocessRuntime } from '@deepseek-ai/dsh-subprocess-local'
import { SandboxPwshExecutor } from '@deepseek-ai/dsh-pwsh-sandbox'
import * as shellEnv from '@deepseek-ai/dsh-shell-env'
import * as toolPwsh from '@deepseek-ai/dsh-tool-pwsh'
import * as plugin from '../src/index.js'
import { registerExperimentalTool } from '../src/experimental-tools.js'
import { executeTool, nativeExecutor, ptcExecutor, SystemPrompt } from './host-runtime.mjs'

async function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'gitbash audit 中文 '))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = directory
  const root = new Context(), disposers = []
  const mount = async (mod, config, owner = root) => {
    const fiber = owner.plugin(mod, config); disposers.push(() => fiber.dispose()); await fiber; return fiber
  }
  t.after(async () => {
    for (const dispose of disposers.reverse()) await dispose()
    if (previousHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previousHome
    rmSync(directory, { recursive: true, force: true })
  })
  const policy = { mode: 'danger-full-access', workspaceRoot: directory }
  for (const [name, value] of Object.entries({
    sandboxPolicy: { defaultMode: policy.mode, resolve: () => policy },
    sandbox: { confine() { throw Error('unexpected confinement') } },
    workingDirectory: { ensure: async () => directory },
    loader: { entries: () => [], internal: { import: name => import(name) } },
    agentPresets: { list: () => [] },
  })) disposers.push(root.provide(name, value))
  for (const mod of [SystemPrompt, ToolRuntime, nativeExecutor, LocalSubprocessRuntime, SandboxPwshExecutor, shellEnv, toolPwsh]) await mount(mod)
  const tools = root.get('tools')
  const originalShell = root.reflect.store[root[Context.isolate].shell]
  const agent = { id: 'audit-agent', session: { header: {} } }
  const scope = createScope(root, agent); agent.ctx = scope.ctx; disposers.push(() => scope.dispose())
  let signalReady
  const ready = new Promise(resolve => { signalReady = resolve })
  await mount(ctx => {
    ctx.on('tools/change', () => {
      if (listedTools(tools, agent).some(tool => tool.name === 'gitbash_native')) signalReady()
    })
  })
  await mount(plugin, { variantPresets: false, adoptSidebar: false, autoTerminalShell: false, fastctxTools: false })
  await root.serial('agent/created', { agent })
  let timer
  try { await Promise.race([ready, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('companion activation timeout')), 8000) })]) }
  finally { clearTimeout(timer) }
  const run = (name, args, signal = new AbortController().signal) => executeTool(tools, { agent, name, callId: name, arguments: args, signal })
  return { root, tools, agent, mount, run, directory, originalShell, policy }
}

// Both real defineTool implementations validate args before entering presentResult.
const call = { description: 'Inspect command result', command: 'printf example' }
test('bash presentation: only projected exit facts can remove a plugin marker', async t => {
  const f = await fixture(t)
  const bash = f.tools.get('bash', f.agent)
  const result = { kind: 'foreground', cwd: f.directory, exitCode: 0, signal: null, timedOut: false, timeoutMs: 20, aborted: false,
    stdout: { text: '', truncated: false }, stderr: { text: '', truncated: false } }
  function project(value, args = call) {
    const content = bash.output.render(args, value)
    const meta = bash.output.presentationMeta(args, value)
    assert.equal(meta.cwd, f.directory)
    assert.ok(!('stdout' in meta || 'stderr' in meta || 'output' in meta))
    return { text: content[0].text, meta, card: bash.presentResult(args, { content, meta, isError: false }) }
  }
  for (const ending of ['', '\n']) for (const marker of ['[exit code: 7]', '[killed by signal: SIGTERM]']) {
    const text = 'example\n' + marker + ending
    const value = { ...result, stdout: { text, truncated: false } }
    const p = project(value)
    assert.equal(p.card.exitCode, 0)
    assert.equal(p.card.output, text)
    assert.ok(p.text.startsWith(text))
    assert.match(p.text.trimEnd(), /\[exit code: 0\]$/)
    const failure = project({ ...value, exitCode: 7 })
    assert.equal(failure.card.exitCode, 7)
    assert.equal(failure.card.output, text)
    assert.match(failure.text, /\[exit code: 7\]$/)
  }
  const signal = project({ ...result, signal: 'SIGTERM', exitCode: null })
  assert.equal(signal.card.signal, 'SIGTERM')
  assert.equal(signal.card.exitCode, undefined)
  for (const extra of [{ timedOut: true }, { stopped: 'user' }, { aborted: true }, { sandbox: { denied: true, mode: 'read-only' } }]) {
    const { card, text } = project({ ...result, ...extra })
    assert.equal(card.card, 'generic')
    assert.match(text, /timed out|stopped|aborted|denied/)
  }
  assert.match(project({ ...result, stdout: { text: 'tail', truncated: true, spillPath: 'C:/saved' } }).card.output, /truncated.*saved/)
  for (const meta of [undefined, { cwd: f.directory }, { kind: 'foreground' }]) {
    const raw = 'example\n[exit code: 7]'
    const old = bash.presentResult(call, { content: [{ type: 'text', text: raw }], meta, isError: false })
    assert.equal(old.card, 'generic')
    assert.ok(old.content[0].text.includes(raw))
  }
})

test('bash presentation: promoted and background jobs have no final exit code', async t => {
  const f = await fixture(t)
  const bash = f.tools.get('bash', f.agent)
  for (const kind of ['promoted', 'background']) {
    const value = { kind, cwd: f.directory, jobId: 'job-123', timeoutMs: 1, output: 'partial' }
    const content = bash.output.render(call, value)
    const meta = bash.output.presentationMeta(call, value)
    const card = bash.presentResult(call, { content, meta, isError: false })
    assert.equal(card.exitCode, undefined)
    assert.equal(meta.jobId, value.jobId)
    assert.equal(meta.kind, kind)
    assert.equal(card.card, 'generic')
    assert.match(card.content[0].text, /job-123/)
    assert.match(card.content[0].text, /job_output/)
    assert.doesNotMatch(content[0].text, /exit code/)
  }
})

test('audit host: final native/PTC/complete-persona prompts carry owned routing and hidden tools stay hidden', { timeout: 15000 }, async t => {
  const f = await fixture(t)
  const assemble = () => f.root.get('systemPrompt').assemble({ agent: f.agent, scope: f.agent })
  let prompt = await assemble()
  let description = prompt.tools.find(tool => tool.name === 'bash').description
  assert.match(description, /gitbash_native before execution/)
  assert.match(description, /gitbash_to_native_path only/)
  assert.doesNotMatch(description, /use the pwsh tool ONLY/)
  await f.mount({ inject: ['systemPrompt'], apply(ctx) {
    ctx.systemPrompt.section({ name: 'audit:complete', order: 0, complete: true, text: 'COMPLETE PERSONA' })
  } }, undefined, f.agent.ctx)
  prompt = await assemble()
  assert.equal(prompt.sections.length, 1)
  assert.match(prompt.tools.find(tool => tool.name === 'bash').description, /gitbash_native before execution/)
  const off = f.agent.ctx.provide('ptcRuntime', { language: 'typescript', executionInstructions: 'test', resolve: s => s, run: async () => ({ logs: [], value: null }) })
  t.after(off)
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  prompt = await assemble()
  assert.deepEqual(prompt.tools.map(tool => tool.name), ['run_code'])
  // A complete persona intentionally suppresses ordinary sections, while the
  // tool definitions remain routed and PTC has its own official transport guidance.
  if (typeof f.tools.getAll === 'function') assert.equal(f.tools.get('bash', f.agent), undefined, 'PTC only exposes run_code at the root')
  else assert.match(f.tools.get('bash', f.agent).description, /gitbash_native before execution/)
  assert.equal(f.tools.get('pwsh', f.agent), undefined)
})

test('audit host: Python source is preserved or rejected by a TypeScript-only host before dispatch', { timeout: 15000 }, async t => {
  const f = await fixture(t)
  const captured = []
  const off = f.agent.ctx.provide('ptcRuntime', {
    language: 'python', executionInstructions: 'Print program results.', resolve: s => s,
    async run(spec) {
      captured.push(spec.program)
      const child = spawnSync(process.env.DSH_PREVIEW_PYTHON ?? 'python', ['-c', spec.program], { cwd: f.directory, encoding: 'utf8', windowsHide: true })
      if (child.status !== 0) throw new Error(child.stderr || String(child.error))
      return { logs: [child.stdout.trim()], value: child.stdout.trim() }
    },
  })
  t.after(off)
  await f.mount(ptcExecutor, undefined, f.agent.ctx)
  const code = 'print("PYTHON_AUDIT_OK /c/data.txt")'
  const result = await f.run('run_code', { description: 'Check Python program preservation', code })
  if (typeof f.tools.getAll === 'function') {
    assert.equal(result.isError, true)
    assert.match(result.error.message, /unsupported PTC runtime language "python"/)
    assert.deepEqual(captured, [], 'a rejected program is never passed to the interpreter')
    return
  }
  assert.equal(result.isError, false, JSON.stringify(result))
  assert.deepEqual(captured, [code])
  assert.match(JSON.stringify(result), /PYTHON_AUDIT_OK/)
})

test('audit host: only local arguments, metadata and errors use Windows mount rules', async t => {
  const f = await fixture(t)
  for (const target of [{ host: { id: 'linux' } }, { environment: { id: 'legacy' } }, {}]) {
    const local = Object.keys(target).length === 0
    const exec = { agent: f.agent, name: 'bash', ...target, arguments: Object.freeze({ workdir: '/tmp/项目 A' }) }
    const dispatch = () => f.root.waterfall('tools/execute', exec, async () => ({ isError: false, value: { path: 'D:/docs/example.txt' } }))
    await dispatch()
    if (local) assert.match(exec.arguments.workdir, /^[a-z]:\/.*\/项目 A$/i)
    else assert.equal(exec.arguments.workdir, '/tmp/项目 A')
    exec.name = 'read'
    exec.arguments = Object.freeze({ file_path: '/c/remote.txt' })
    const result = await dispatch()
    assert.equal(exec.arguments.file_path, local ? 'C:/remote.txt' : '/c/remote.txt')
    assert.equal(result.value.path, local ? '/d/docs/example.txt' : 'D:/docs/example.txt')
    const message = 'Missing D:/docs/example.txt'
    const failure = { isError: true, error: { message }, content: [{ type: 'text', text: message }] }
    const decision = await f.root.waterfall('tools/post-execute', exec, failure, async () => ({ kind: 'accept' }))
    const expected = local ? 'Missing /d/docs/example.txt' : message
    assert.equal(failure.error.message, expected)
    assert.equal((decision.content ?? failure.content)[0].text, expected)
  }
})

test('audit host: hidden ancestor ownership is preserved, with restoration after foreign disposal', async t => {
  const root = new Context(), cleanups = []
  t.after(async () => { for (const off of cleanups.reverse()) await off() })
  for (const mod of [SystemPrompt, ToolRuntime, nativeExecutor]) { const fiber = root.plugin(mod); await fiber; cleanups.push(() => fiber.dispose()) }
  let toolsContext
  const access = root.plugin({ inject: ['tools'], apply(ctx) { toolsContext = ctx } }); await access; cleanups.push(() => access.dispose())
  const parent = {}, child = {}
  const parentScope = createScope(toolsContext, parent); cleanups.push(() => parentScope.dispose())
  const childScope = createScope(parentScope.ctx, child, { parent }); cleanups.push(() => childScope.dispose())
  const definition = value => defineTool({ name: 'gitbash_to_native_path', description: value, parameters: {}, output: { schema: { type: 'string' }, render: () => [] }, execute: () => value })
  const foreign = parentScope.ctx.tools.register(definition('FOREIGN'))
  cleanups.push(foreign)
  cleanups.push(childScope.ctx.tools.restrict({ deny: ['gitbash_to_native_path'] }))
  let refresh
  const owner = childScope.ctx.plugin(ctx => { refresh = registerExperimentalTool(ctx, () => definition('OWN'), () => true, { scope: child }) })
  await owner; cleanups.push(() => owner.dispose())
  assert.equal(listedTools(root.get('tools'), child).some(tool => tool.name === 'gitbash_to_native_path'), false)
  foreign(); refresh()
  assert.equal(root.get('tools').get('gitbash_to_native_path', child).description, 'OWN')
})
