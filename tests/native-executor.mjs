import test from 'node:test'
import assert from 'node:assert/strict'
import { nativePath, parseNativeRequest, requireNativePolicy, createNativeExecutor } from '../src/native-executor.js'
import { nativeParameters, nativeToolDefinition, presentNativeCall, renderNativeResult, NATIVE_OUTPUT_SCHEMA, NATIVE_TOOL_DESCRIPTION } from '../src/native-tool.js'

const translateMsysPath = value => value.startsWith('/c/') ? `C:/${value.slice(3)}` : value === '/tmp' ? 'C:/Native Sentinel Temp' : value
const options = { translateMsysPath, platform: 'win32', sessionCwd: 'C:/Native Sentinel' }
const request = patch => ({ description: 'Inspect fixed sentinel arguments', executable: { kind: 'path', value: 'C:/Native Sentinel/producer.exe' }, argv: [], ...patch })

test('native definition: the eager slot and the real module build the exact same face', () => {
  const built = nativeToolDefinition({
    toolsModule: { defineTool: definition => definition },
    background: true,
    execute: async () => ({ kind: 'foreground' }),
  })
  assert.equal(built.name, 'gitbash_native')
  assert.equal(built.description, NATIVE_TOOL_DESCRIPTION)
  assert.deepEqual(built.parameters, nativeParameters({ background: true, promote: true }))
  assert.equal(built.output.schema, NATIVE_OUTPUT_SCHEMA)
  assert.equal(built.presentCall, presentNativeCall)
  const card = built.presentCall({ description: 'Inspect sentinel', executable: { value: 'C:/sentinel.exe' } })
  assert.deepEqual(card, { card: 'generic', title: 'Inspect sentinel', kind: 'execute', content: [{ type: 'text', text: 'C:/sentinel.exe' }] })
  // No host defineTool means no advertised slot at all (fail closed, never a
  // hand-built approximation of the host contract).
  assert.throws(() => nativeToolDefinition({ toolsModule: {}, background: true, execute() {} }), /defineTool/)
})

function nativeResult(text = '') {
  const stream = bytes => ({ encoding: 'utf-8', errors: 'replace', rawBytes: bytes, decodedUtf8Bytes: bytes,
    rawCursor: bytes, decodedCursor: bytes, reliableText: true, lossy: false, complete: true, sourceComplete: true,
    aborted: false, settled: true, termination: 'end', artifact: bytes ? {
      raw: { kind: 'raw', encoding: 'utf-8', path: 'C:/scratch/native-out-raw.bin', bytes, complete: true, capReached: false },
      decoded: { kind: 'decoded', encoding: 'utf-8', path: 'C:/scratch/native-out-decoded.log', bytes, complete: true, capReached: false },
    } : {}, retainedMaxBytes: 65536 })
  const bytes = Buffer.byteLength(text)
  return { kind: 'foreground', cwd: 'C:/work', status: 'completed', exitCode: 0, signal: null, timedOut: false, aborted: false,
    timeoutMs: 120000, stdout: { text, truncated: false }, stderr: { text: '', truncated: false }, sandbox: { mode: 'danger-full-access', denied: false },
    outputFacts: { stdout: stream(bytes), stderr: stream(0),
      budget: { maxTotalBytes: 4194304, reservedMemoryBytes: 2163200, artifactBytes: 2 * bytes, maxArtifactBytes: 524288 } } }
}

test('native render: git version success keeps full structured data and a short status', t => {
  const value = nativeResult('git version 2.54.0.windows.1\n')
  const before = structuredClone(value)
  const { output } = nativeToolDefinition({ toolsModule: { defineTool: definition => definition }, execute: () => assert.fail('render cannot spawn') })
  const blocks = output.render({}, value)
  t.diagnostic(`Simulated git --version model text: ${blocks[0].text.length} characters`)
  assert.deepEqual(blocks, [{ type: 'text', text: 'git version 2.54.0.windows.1\n[exit code: 0]' }])
  assert.deepEqual(value, before, 'the SDK still receives both stream facts, artifact paths and budget')
  assert.deepEqual(output.presentationMeta({}, value), { cwd: value.cwd })
})

test('native render: preserves stderr, nonzero exit, encoding, loss, signal and timeout diagnostics', () => {
  const stderr = nativeResult('stdout\n')
  stderr.stderr.text = 'fixed stderr sentinel\n'
  stderr.exitCode = 7
  let text = renderNativeResult(stderr)
  assert.match(text, /\[stderr\]\nfixed stderr sentinel/)
  assert.match(text, /exit code: 7/)
})

test('native render: distinguish strict decode failure, replacement and literal replacement characters', () => {
  const strict = nativeResult()
  strict.outputFacts.stdout = { ...strict.outputFacts.stdout, encoding: 'utf-8', errors: 'strict', reliableText: false,
    complete: false, decodeError: { code: 'NATIVE_OUTPUT_DECODE', message: 'invalid UTF-8 byte' },
    artifact: { raw: { kind: 'raw', encoding: 'utf-8', path: 'C:/scratch/stdout-raw.bin', bytes: 1, complete: true, capReached: false } } }
  const text = renderNativeResult(strict)
  assert.match(text, /exit code: 0/)
  assert.match(text, /stdout: utf-8 strict decoding failed/)
  assert.match(text, /NATIVE_OUTPUT_DECODE: invalid UTF-8 byte/)
  assert.match(text, /full raw: C:\/scratch\/stdout-raw\.bin/)
  assert.match(text, /do not blindly retry/)

  const replaced = nativeResult('\uFFFD')
  assert.equal(renderNativeResult(replaced), '\uFFFD\n[exit code: 0]')
  replaced.outputFacts.stdout.artifact.decoded.complete = false
  replaced.outputFacts.stdout = { ...replaced.outputFacts.stdout, errors: 'replace', reliableText: false, complete: false, decodeError: { code: 'NATIVE_OUTPUT_DECODE', message: 'invalid byte replaced' } }
  assert.match(renderNativeResult(replaced), /invalid bytes replaced/)
})

test('native render: distinguish raw bytes from truncated text and incomplete files', () => {
  const raw = nativeResult()
  raw.stdout.truncated = true
  raw.outputFacts.stdout = { ...raw.outputFacts.stdout, encoding: 'raw', rawBytes: 4, rawCursor: 4, lossy: true, reliableText: false,
    artifact: { raw: { kind: 'raw', encoding: 'raw', path: 'C:/scratch/stdout-raw.bin', bytes: 4, complete: true, capReached: false } } }
  let text = renderNativeResult(raw)
  assert.match(text, /stdout: raw \(4 bytes\)/)
  assert.match(text, /full raw: C:\/scratch\/stdout-raw\.bin/)
  assert.doesNotMatch(text, /truncated/)

  const truncated = nativeResult('tail')
  truncated.stdout.truncated = true
  truncated.stdout.spillPath = 'C:/scratch/native-out-decoded.log'
  assert.match(renderNativeResult(truncated), /stdout: truncated; full output: C:\/scratch\/native-out-decoded\.log/)
  delete truncated.stdout.spillPath
  truncated.outputFacts.stdout = { ...truncated.outputFacts.stdout, lossy: true, decodedUtf8Bytes: 100,
    artifact: { decoded: { kind: 'decoded', encoding: 'utf-8', path: 'C:/scratch/stdout-partial.log', bytes: 4, complete: false, capReached: true } } }
  text = renderNativeResult(truncated)
  assert.match(text, /stdout: truncated/)
  assert.match(text, /partial text: C:\/scratch\/stdout-partial\.log/)
  assert.match(text, /full output unavailable/)
})

test('native render: one shared UTF8 artifact is described once for model output', () => {
  const value = nativeResult('retained tail')
  value.stdout.truncated = true
  value.outputFacts.stdout.lossy = true
  value.outputFacts.stdout.artifact.raw.path = value.outputFacts.stdout.artifact.decoded.path
  const text = renderNativeResult(value)
  assert.match(text, /full output and original bytes share one file: C:\/scratch\/native-out-decoded\.log/)
  assert.doesNotMatch(text, /full raw:/)
})

test('native render: storage errors and missing facts preserve producer status', () => {
  const storage = nativeResult()
  storage.outputFacts.stdout = { ...storage.outputFacts.stdout, complete: false, storageError: { code: 'NATIVE_OUTPUT_STORAGE', message: 'collector unavailable' } }
  assert.match(renderNativeResult(storage), /exit code: 0; stdout: storage failed \(NATIVE_OUTPUT_STORAGE: collector unavailable\); full output unavailable/)
  storage.outputFacts = { projectionError: 'bad projection', reliableText: false }
  assert.match(renderNativeResult(storage), /exit code: 0; output facts unavailable: bad projection; do not blindly retry/)
})

test('native render: report a signal, timeout or running producer without inventing an exit', () => {
  const signaled = nativeResult()
  signaled.status = 'killed'; signaled.exitCode = null; signaled.signal = 'SIGTERM'
  assert.match(renderNativeResult(signaled), /exit code: unknown; killed; signal: SIGTERM/)
  const timedOut = nativeResult()
  timedOut.timedOut = true
  assert.match(renderNativeResult(timedOut), /exit code: 0; timed out after 120000ms/)
  const running = nativeResult()
  running.status = 'running'; running.exitCode = null
  assert.match(renderNativeResult(running), /\[running\]/)
})

test('native typed argv: slash switches, empty, quotes, Unicode and meta stay literal', () => {
  const values = ['/all', '/c', '/c/FILE', '', '"quoted"', 'tail\\', '中文😀', '&|<>^%NAME%!x!', 'https://sentinel.invalid/a']
  const result = parseNativeRequest(request({ argv: values.map(value => ({ kind: 'literal', value })) }), options)
  assert.deepEqual(result.argv, values)
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.argv) && Object.isFrozen(result.output))
})

test('native typed path: translation is opt-in and Windows launch fields normalize', () => {
  const result = parseNativeRequest(request({ executable: { kind: 'path', value: '/c/Native Sentinel/producer.exe' },
    cwd: { kind: 'path', value: '/tmp' }, argv: [{ kind: 'path', value: '/c/Sentinel/file.txt' }, { kind: 'literal', value: '/c/Sentinel/file.txt' }] }), options)
  assert.equal(result.executable, 'C:\\Native Sentinel\\producer.exe')
  assert.equal(result.cwd, 'C:\\Native Sentinel Temp')
  assert.deepEqual(result.argv, ['C:\\Sentinel\\file.txt', '/c/Sentinel/file.txt'])
  assert.equal(nativePath({ kind: 'path', value: '//server/share/f.txt' }, translateMsysPath, 'win32'), '\\\\server\\share\\f.txt')
})

test('native input: unresolved paths and unsupported semantics fail closed', () => {
  for (const value of ['relative', '/unknown/mount', '~/file', '$HOME/file', '%TEMP%/file', 'C:relative', '\\rooted']) {
    assert.throws(() => nativePath({ kind: 'path', value }, translateMsysPath, 'win32'), /absolute|expansion/)
  }
  for (const key of ['env', 'shell', 'command', 'sandbox_permissions', 'justification', 'windowsVerbatimArguments']) {
    assert.throws(() => parseNativeRequest(request({ [key]: {} }), options), /unsupported field/)
  }
  assert.throws(() => parseNativeRequest(request({ argv: [{ kind: 'literal', value: 'x\0y' }] }), options), /NUL/)
  assert.throws(() => parseNativeRequest(request({ argv: [{ kind: 'guess', value: 'x' }] }), options), /kind/)
  assert.throws(() => parseNativeRequest(request({ executable: { kind: 'command', value: 'node' } }), options), /kind/)
})

test('native input: scripts rejected, interpreter requires explicit declaration', () => {
  for (const name of ['producer.cmd', 'producer.bat', 'script.ps1', 'script.js']) assert.throws(() => parseNativeRequest(request({ executable: { kind: 'path', value: `C:/${name}` }, entrypoint: 'interpreter' }), options), /only native/)
  for (const name of ['cmd', 'node', 'python3', 'pwsh', 'bash']) {
    const args = request({ executable: { kind: 'path', value: `C:/${name}.exe` } })
    assert.throws(() => parseNativeRequest(args, options), /explicit entrypoint/)
    assert.equal(parseNativeRequest({ ...args, entrypoint: 'interpreter' }, options).entrypoint, 'interpreter')
  }
})

test('native input: encoding and timeout are explicit bounded semantics', () => {
  for (const timeoutMs of [0, -1, NaN, Infinity]) assert.throws(() => parseNativeRequest(request({ timeoutMs }), options), /positive/)
  assert.equal(parseNativeRequest(request({ timeoutMs: 1000000 }), options).timeoutMs, 600000)
  assert.throws(() => parseNativeRequest(request({ timeoutMs: 10, run_in_background: true }), options), /not supported/)
  assert.throws(() => parseNativeRequest(request({ stdoutEncoding: 'auto' }), options), /encoding/)
  assert.throws(() => parseNativeRequest(request({ errors: 'guess' }), options), /errors/)
})

test('native policy: missing/RO/WW rejected using actual public error constructor shape', () => {
  class SandboxUnavailableError extends Error { constructor(mode, detail) { super(detail); this.mode = mode } }
  for (const mode of [undefined, 'read-only', 'workspace-write', 'unknown']) {
    let request
    const ctx = { get: () => mode ? { defaultMode: 'danger-full-access', resolve(value) { request = value; return { mode } } } : undefined }
    assert.throws(() => requireNativePolicy(ctx, { agent: { session: 'session-sentinel' } }, { SandboxUnavailableError }), SandboxUnavailableError)
    if (mode) assert.deepEqual(request, { session: 'session-sentinel' })
  }
  assert.equal(requireNativePolicy({ get: () => ({ resolve: () => ({ mode: 'danger-full-access' }) }) }, {}).mode, 'danger-full-access')
})

test('native policy: all denied paths precede workspace, scope, adapter and spawn', async () => {
  for (const mode of [undefined, 'read-only', 'workspace-write']) {
    const reached = []
    const ctx = { get: () => mode ? { resolve: () => ({ mode }) } : undefined,
      workingDirectory: { ensure() { reached.push('workspace') } }, shellEnv: { collect() { reached.push('env') } } }
    const executor = createNativeExecutor(ctx, { localBashModule: { LocalBashExecutor: class {} },
      createScope() { reached.push('scope') }, createNativeOutputAdapter() { reached.push('adapter') }, translateMsysPath })
    await assert.rejects(executor.prepare(request(), { agent: {} }), /refuses/)
    await assert.rejects(executor.execute({}, {}), /refuses/)
    assert.deepEqual(reached, [])
  }
})

test('native cancellation: cancellation during workspace preparation cannot hand off a job', async () => {
  const abort = new AbortController()
  let envCollected = false
  const ctx = { get: key => key === 'workingDirectory' ? ctx.workingDirectory : { resolve: () => ({ mode: 'danger-full-access' }) },
    workingDirectory: { async ensure() { abort.abort(new Error('fixed preparation cancel')); return 'C:/Native Sentinel' } },
    shellEnv: { collect() { envCollected = true; return {} } } }
  const executor = createNativeExecutor(ctx, { localBashModule: { LocalBashExecutor: class {} },
    createScope() { throw new Error('MUST_NOT_CREATE_SCOPE') }, createNativeOutputAdapter() { throw new Error('MUST_NOT_CREATE_ADAPTER') }, translateMsysPath })
  await assert.rejects(executor.prepare(request({ run_in_background: true }), { agent: {}, signal: abort.signal }), /fixed preparation cancel/)
  assert.equal(envCollected, false)
})

test('native preparation: a non-settling scope mount is bounded and disposed before artifacts', async () => {
  let disposed = false
  let artifactCreated = false
  const owner = { isolate() { return this } }
  const ctx = {
    get: key => key === 'workingDirectory' ? ctx.workingDirectory : key === 'sandboxPolicy' ? { resolve: () => ({ mode: 'danger-full-access' }) } : { spawn() { throw new Error('MUST_NOT_SPAWN') } },
    workingDirectory: { ensure: async () => 'C:/Native Sentinel' }, shellEnv: { collect: () => ({}) },
  }
  const executor = createNativeExecutor(ctx, { platform: 'win32', localBashModule: { LocalBashExecutor: class {} },
    createScope: () => ({ fiber: new Promise(() => {}), dispose: async () => { disposed = true } }),
    createNativeOutputAdapter() { artifactCreated = true; throw new Error('MUST_NOT_CREATE_ADAPTER') }, translateMsysPath })
  const exec = { agent: { ctx: owner }, signal: new AbortController().signal }
  const prepared = await executor.prepare(request({ timeoutMs: 30 }), exec)
  await assert.rejects(executor.execute(prepared, exec), /preparation timed out/)
  assert.equal(disposed, true)
  assert.equal(artifactCreated, false)
})

test('native output schema: every object has explicit closed properties', () => {
  const inspect = node => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false)
      assert.ok(node.properties && Object.keys(node.properties).length > 0)
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(inspect)
      else inspect(value)
    }
  }
  inspect(NATIVE_OUTPUT_SCHEMA)
})

test('native schema authoring: implicit property-map, required markers and capability-gated Jobs', () => {
  const parameters = nativeParameters()
  assert.equal(parameters.type, undefined)
  assert.equal(parameters.executable.required, true)
  assert.equal(parameters.argv.required, true)
  assert.equal(parameters.argv.items.properties.value.required, true)
  assert.equal(parameters.run_in_background, undefined)
  assert.equal(nativeParameters({ background: true }).run_in_background.type, 'boolean')
})

 test('native switch: disabled preparation and stale prepared request have no side effects', async () => {
  let enabled = false, ensure = 0;
  const ctx = { get: key => key === 'workingDirectory' ? ctx.workingDirectory : { resolve: () => ({ mode: 'danger-full-access' }) },
    workingDirectory: { ensure: async () => { ensure++; return 'C:/Native Sentinel'; } }, shellEnv: { collect: () => ({}) } };
  const executor = createNativeExecutor(ctx, { platform: 'win32', experimentalEnabled: () => enabled,
    localBashModule: { LocalBashExecutor: class {} }, translateMsysPath,
    createScope() { throw new Error('MUST_NOT_CREATE_SCOPE'); }, createNativeOutputAdapter() { throw new Error('MUST_NOT_CREATE_ADAPTER'); } });
  const exec = { agent: {}, signal: new AbortController().signal };
  await assert.rejects(executor.prepare(request(), exec), /disabled by experimentalNative/);
  assert.equal(ensure, 0);
  enabled = true;
  const prepared = await executor.prepare(request(), exec);
  enabled = false;
  await assert.rejects(executor.execute(prepared, exec), /disabled by experimentalNative/);
  assert.equal(ensure, 1);
 });


test('native directory: optional service preserves modern failures and policy/header precedence', async()=>{
  const agent={session:{header:{cwd:'D:/header'}}};let service,root='E:/policy';
  const ctx={get:key=>key==='workingDirectory'?service:key==='sandboxPolicy'?{resolve:()=>({mode:'danger-full-access',...(root?{workspaceRoot:root}:{})})}:undefined,shellEnv:{collect:()=>({})}};
  const executor=createNativeExecutor(ctx,{platform:'win32',localBashModule:{LocalBashExecutor:class{}},translateMsysPath,createScope(){throw new Error('must not mount')},createNativeOutputAdapter(){throw new Error('must not spawn')}});
  const exec={agent,signal:new AbortController().signal};
  assert.equal((await executor.prepare(request(),exec)).cwd,'E:\\policy');
  root=undefined;assert.equal((await executor.prepare(request(),exec)).cwd,'D:\\header');
  const failure=new Error('official ensure failed');service={ensure(){throw failure}};
  await assert.rejects(executor.prepare(request(),exec),e=>e===failure);
});
