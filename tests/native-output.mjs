import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createArtifactStore, storageSettings } from '../src/native-storage.js';
import { createNativeOutputAdapter } from '../src/native-output.js';

// Contract fixture only. The preview suite separately injects the installed Core
// OutputCollector and actual managed provider. These tests are NOT Jobs/E2E.
class MemoryCollector {
  constructor(cap) { this.cap = cap; this.bytes = Buffer.alloc(0); this.total = 0; }
  push(bytes) { this.total += bytes.length; this.bytes = Buffer.concat([this.bytes, bytes]).subarray(-this.cap || Infinity); }
  snapshot() { return { bytes: Buffer.from(this.bytes), totalBytes: this.total }; }
  seal() {}
}
function harness(options = {}, disposition = { maxBytes: 1024 }) {
  const { stderrDisposition = { maxBytes: 1024 }, ...adapterOptions } = options;
  let resolve, reject;
  const outcome = { exitCode: 17, signal: null };
  const real = {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: {}, control: {}, collected: {},
    done: new Promise((yes, no) => { resolve = yes; reject = no; }),
    terminate() { assert.equal(this, real); this.terminated = true; },
    waitForExit(signal) { assert.equal(this, real); return Promise.resolve(signal); },
  };
  const provider = { calls: [], spawn(spec) { assert.equal(this, provider); this.calls.push(spec); return real; } };
  const facade = createNativeOutputAdapter(provider, { OutputCollector: MemoryCollector, drainTimeoutMs: 10, ...adapterOptions });
  const spec = { argv: ['fixed-producer'], cwd: '.', graceMs: 10, stdio: { stdin: 'ignore', stdout: disposition, stderr: stderrDisposition }, signal: options.signal };
  const handle = facade.spawn(spec);
  return { provider, facade, real, handle, spec, outcome, resolve: () => resolve(outcome), reject,
    async finish() { real.stdout.end(); real.stderr.end(); resolve(outcome); return handle.done; } };
}

for (const [label, hex, expected] of [
  ['utf8', 'e4b8adf09f9880', '中😀'], ['gbk', 'd6d0cec4', '中文'], ['utf16le', '2d4e3dd800de', '中😀'],
]) test(`${label}: byte-by-byte ingest and independent normalized cursors`, async () => {
  const h = harness({ stdoutEncoding: label });
  const bytes = Buffer.from(hex, 'hex');
  h.real.stdout.write(bytes.subarray(0, 1));
  assert.deepEqual(h.handle.collected.stdout.readFrom(0), { text: '', nextOffset: 0, lossy: false });
  for (const byte of bytes.subarray(1)) h.real.stdout.write(Buffer.from([byte]));
  const a = h.handle.collected.stdout.readFrom(0), b = h.handle.collected.stdout.readFrom(0);
  assert.deepEqual(a, b);
  assert.equal(a.text, expected);
  assert.equal(a.nextOffset, Buffer.byteLength(expected));
  assert.equal(h.handle.outputFacts().stdout.rawCursor, bytes.length);
  assert.equal(await h.finish(), h.outcome);
  assert.equal(h.handle.outputFacts().stdout.complete, true);
});

test('default replacement and split BOM match Buffer.toString; genuine U+FFFD is not a decode error', async () => {
  for (const hex of ['efbbbfe4b8ad', 'efbfbd', 'e4', 'ff61', 'f09f98', 'eda080']) {
    const h = harness(); const bytes = Buffer.from(hex, 'hex');
    for (const byte of bytes) h.real.stdout.write(Buffer.from([byte]));
    await h.finish();
    assert.equal(h.handle.collected.stdout.readFrom(0).text, bytes.toString('utf8'), hex);
    if (hex === 'efbfbd') assert.equal(h.handle.outputFacts().stdout.decodeError, undefined);
    else if (!hex.startsWith('efbbbf')) assert.ok(h.handle.outputFacts().stdout.decodeError);
  }
});

test('explicit UTF16LE preserves BOM and flushes split surrogate EOF', async () => {
  const h = harness({ stdoutEncoding: 'utf16le' });
  for (const b of Buffer.from('fffe3dd800de', 'hex')) h.real.stdout.write(Buffer.from([b]));
  await h.finish(); assert.equal(h.handle.collected.stdout.readFrom(0).text, '\ufeff😀');
});

test('strict invalid bytes/EOF keep actual successful or nonzero process outcome', async () => {
  for (const hex of ['ff', 'e4']) {
    const h = harness({ errors: 'strict' });
    h.real.stdout.write(Buffer.from(hex, 'hex'));
    h.real.stdout.write(Buffer.alloc(4096, 0xff)); // drain after decode failure
    assert.equal(await h.finish(), h.outcome);
    const facts = h.handle.outputFacts().stdout;
    assert.ok(facts.decodeError); assert.equal(facts.complete, false);
    assert.equal(facts.rawBytes, 4097); assert.equal(facts.reliableText, false);
  }
  const h = harness({ errors: 'strict' }); h.real.stdout.write(Buffer.from([0xe4])); await h.finish();
  assert.ok(h.handle.outputFacts().stdout.decodeError);
});

for (const cap of [0, 1, 3, 4, 5]) test(`tail cap ${cap} discards whole emoji rather than inventing replacement`, async () => {
  const h = harness({}, { maxBytes: cap }); h.real.stdout.write(Buffer.from('A中😀'));
  await h.finish(); const read = h.handle.collected.stdout.readFrom(0);
  assert.equal(read.text, cap >= 4 ? '😀' : '');
  assert.equal(read.nextOffset, 8); assert.equal(read.lossy, true);
  assert.ok(!read.text.includes('\ufffd'));
});

test('reader aligns arbitrary middle-of-scalar cursor and rejects invalid coordinates', async () => {
  const h = harness(); h.real.stdout.write(Buffer.from('中😀Z')); await h.finish();
  assert.deepEqual(h.handle.collected.stdout.readFrom(1), { text: '😀Z', nextOffset: 8, lossy: true });
  for (const cursor of [-1, 0.5, Infinity, 9]) assert.throws(() => h.handle.collected.stdout.readFrom(cursor), RangeError);
});

test('facade preserves provider receiver/stdio/control/outcome; configuration is immutable per operation', async () => {
  const opts = { stdoutEncoding: 'gbk' }; const h = harness(opts); opts.stdoutEncoding = 'utf8';
  assert.equal(h.facade.provider, h.provider);
  assert.equal(h.spec.stdio.stdout.maxBytes, 1024); assert.equal(h.provider.calls[0].stdio.stdout, 'pipe');
  assert.equal(h.handle.stdin, h.real.stdin); assert.equal(h.handle.control, h.real.control);
  h.handle.terminate(); assert.equal(h.real.terminated, true);
  const signal = new AbortController().signal; assert.equal(await h.handle.waitForExit(signal), signal);
  h.real.stdout.write(Buffer.from('d6d0', 'hex')); await h.finish();
  assert.equal(h.handle.collected.stdout.readFrom(0).text, '中');
  const facts = h.handle.outputFacts(); assert.ok(Object.isFrozen(facts.stdout));
  assert.throws(() => { facts.stdout.rawBytes = 0; }, TypeError);
});

test('concurrent streams and operations never share decoder state', async () => {
  const a = harness({ stdoutEncoding: 'gbk' }), b = harness({ stdoutEncoding: 'utf16le' });
  a.real.stdout.write(Buffer.from('d6', 'hex')); b.real.stdout.write(Buffer.from('2d', 'hex'));
  a.real.stderr.write(Buffer.from('😀')); b.real.stderr.write(Buffer.from('中'));
  a.real.stdout.write(Buffer.from('d0', 'hex')); b.real.stdout.write(Buffer.from('4e', 'hex'));
  await Promise.all([a.finish(), b.finish()]);
  for (const h of [a, b]) assert.equal(h.handle.collected.stdout.readFrom(0).text, '中');
  assert.equal(a.handle.collected.stderr.readFrom(0).text, '😀');
  assert.equal(b.handle.collected.stderr.readFrom(0).text, '中');
});

test('unknown/raw/inherit stdio modes are not rewritten or consumed', async () => {
  for (const mode of ['pipe', 'inherit', { kind: 'future', maxBytes: 4 }, { maxBytes: 4, future: true }]) {
    const h = harness({}, mode); assert.equal(h.provider.calls[0].stdio.stdout, mode);
    assert.equal(h.handle.stdout, h.real.stdout); await h.finish();
  }
  const provider = { spawn: spec => spec }; const f = createNativeOutputAdapter(provider, { OutputCollector: MemoryCollector });
  const spec = { stdio: { stdout: 'pipe', stderr: 'inherit' } }; assert.equal(f.spawn(spec), spec);
});

for (const reason of ['error', 'close', 'exit-timeout', 'abort']) test(`${reason}: bounded output settlement, no lost process exit`, async () => {
  const abort = new AbortController(); const h = harness({ signal: abort.signal });
  h.real.stdout.write(Buffer.from([0xe4]));
  if (reason === 'error') h.real.stdout.emit('error', new Error('controlled stream fault'));
  if (reason === 'close') h.real.stdout.destroy();
  if (reason === 'abort') abort.abort();
  h.real.stderr.end(); h.resolve();
  assert.equal(await h.handle.done, h.outcome);
  assert.equal(h.handle.outputFacts().stdout.settled, true);
  assert.equal(h.handle.outputFacts().stdout.sourceComplete, false);
  assert.ok(h.handle.outputFacts().stdout.decodeError);
  assert.equal(h.real.stdout.destroyed, true);
});

test('abort seals output without waiting for a never-settling provider, done still belongs to provider', async () => {
  const abort = new AbortController(); const h = harness({ signal: abort.signal }); abort.abort();
  await h.handle.outputSettled; assert.equal(h.handle.outputFacts().stderr.termination, 'abort-drain-timeout');
  h.resolve(); assert.equal(await h.handle.done, h.outcome);
});

test('provider rejection retains original error identity after bounded drain', async () => {
  const h = harness(); const error = new Error('real provider failed'); h.reject(error);
  await assert.rejects(h.handle.done, value => value === error);
  assert.equal(h.handle.outputFacts().stdout.settled, true);
});

test('collector push/read/seal errors are facts, never provider failures', async () => {
  for (const method of ['push', 'snapshot', 'seal']) {
    class Broken extends MemoryCollector { [method]() { throw new Error(`controlled ${method}`); } }
    const h = harness({ OutputCollector: Broken }); h.real.stdout.write(Buffer.from('fixed'));
    assert.equal(await h.finish(), h.outcome);
    assert.equal(h.handle.collected.stdout.readFrom(0).lossy, true);
    assert.ok(h.handle.outputFacts().stdout.storageError);
  }
});

test('raw mode does not manufacture trustworthy text or decode guesses', async () => {
  const h = harness({ stdoutEncoding: 'raw' }); h.real.stdout.write(Buffer.from('d6d0ff', 'hex')); await h.finish();
  assert.deepEqual(h.handle.collected.stdout.readFrom(0), { text: '', nextOffset: 0, lossy: true });
  const f = h.handle.outputFacts().stdout; assert.equal(f.rawBytes, 3); assert.equal(f.reliableText, false); assert.equal(f.complete, false);
});

test('budget bounds retained copies even for giant input; zero implicit artifact writes', async () => {
  const h = harness({ maxTotalBytes: 1024, maxSpillBytes: 1024 }, { maxBytes: 1_000_000, spill: { maxBytes: 1_000_000 } });
  h.real.stdout.write(Buffer.alloc(100_000, 65)); await h.finish(); const f = h.handle.outputFacts();
  assert.equal(f.stdout.rawBytes, 100_000); assert.ok(f.stdout.retainedMaxBytes <= 8);
  assert.ok(f.budget.reservedMemoryBytes + f.budget.artifactBytes <= 1024);
  assert.deepEqual(f.stdout.artifact, {}); assert.equal(f.stdout.lossy, true);
});

test('late stream error during bounded shutdown is absorbed, EOF flush runs once', async () => {
  const h = harness(); h.real.stdout.write(Buffer.from([0xe4]));
  h.real.stdout.emit('error', new Error('first error'));
  h.real.stdout.emit('error', new Error('late error before close'));
  await h.finish();
  assert.equal(h.handle.collected.stdout.readFrom(0).text, '\ufffd');
  assert.equal(h.handle.outputFacts().stdout.streamError.message, 'first error');
  assert.equal(h.real.stdout.listenerCount('data'), 0);
});

test('pre-aborted signal and missing provider pipe settle without losing outcome', async () => {
  const abort = new AbortController(); abort.abort();
  const h = harness({ signal: abort.signal }); h.resolve();
  assert.equal(await h.handle.done, h.outcome); assert.equal(h.handle.outputFacts().stdout.aborted, true);
  const outcome = { exitCode: 0, signal: null };
  const facade = createNativeOutputAdapter({ spawn: () => ({ done: Promise.resolve(outcome), collected: {} }) }, { OutputCollector: MemoryCollector });
  const handle = facade.spawn({ stdio: { stdout: { maxBytes: 4 }, stderr: 'inherit' } });
  assert.equal(await handle.done, outcome); assert.equal(handle.outputFacts().stdout.termination, 'missing-pipe');
});

test('direct terminate marks unfinished output aborted with bounded drain, but completed cleanup is inert', { timeout: 1000 }, async () => {
  for (const state of ['pipes-open', 'pipes-ended', 'complete']) {
    const h = harness(); h.real.stdout.write(Buffer.from('READY'));
    if (state === 'pipes-ended') { h.real.stdout.end(); h.real.stderr.end(); await h.handle.outputSettled; }
    if (state === 'complete') await h.finish();
    const before = h.handle.outputFacts();
    h.handle.terminate(); h.handle.terminate();
    assert.equal(h.real.terminated, true);
    if (state === 'complete') {
      assert.deepEqual(h.handle.outputFacts(), before);
      assert.equal(h.handle.outputFacts().stdout.complete, true);
    } else {
      assert.equal(h.handle.outputFacts().stdout.aborted, true);
      assert.equal(h.handle.outputFacts().stdout.complete, false);
      await h.handle.outputSettled; // provider is deliberately not resolved yet
      if (state === 'pipes-open') assert.equal(h.handle.outputFacts().stdout.termination, 'terminate-drain-timeout');
      h.resolve(); assert.equal(await h.handle.done, h.outcome);
    }
  }
});

test('synchronous spawn failure retains identity; no implicit storage preparation', () => {
  const error = new Error('controlled spawn failure');
  const facade = createNativeOutputAdapter({ spawn() { throw error; } }, { OutputCollector: MemoryCollector });
  assert.throws(() => facade.spawn({ stdio: { stdout: { maxBytes: 4 }, stderr: 'inherit' } }), value => value === error);
});

test('actual-host encoding capability is checked before any spawn', () => {
  const Original = globalThis.TextDecoder; let calls = 0;
  globalThis.TextDecoder = class extends Original { constructor(label, options) { if (label === 'gbk') throw new Error('simulated small-ICU unsupported encoding'); super(label, options); } };
  try { assert.throws(() => createNativeOutputAdapter({ spawn() { calls++; } }, { OutputCollector: MemoryCollector, stdoutEncoding: 'gbk' }), /small-ICU/); }
  finally { globalThis.TextDecoder = Original; }
  assert.equal(calls, 0);
});

test('capability/options/policy checks run before provider spawn', () => {
  let calls = 0; const p = { spawn() { calls++; } };
  for (const options of [{ stdoutEncoding: 'auto' }, { stdoutEncoding: 'no-such-encoding' }, { errors: 'ignore' }, { maxTotalBytes: 1 }, { drainTimeoutMs: Infinity }, { artifactDirectory: '/not-authorized' }]) {
    assert.throws(() => createNativeOutputAdapter(p, { OutputCollector: MemoryCollector, ...options }));
  }
  assert.equal(calls, 0);
});

function ownedStore(t, settings = {}) {
  const parent = fs.realpathSync(tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'gb-owned-test-'));
  const original = fs.lstatSync(root, { bigint: true });
  const outside = path.join(root, 'dsh-gitbash-native-foreign');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'unowned'), 'keep');
  t.after(() => {
    assert.equal(fs.realpathSync(root), root);
    assert.equal(path.dirname(root), parent);
    assert.match(path.basename(root), /^gb-owned-test-[a-zA-Z0-9]{6}$/);
    assert.equal(fs.lstatSync(root, { bigint: true }).ino, original.ino);
    assert.equal(fs.readFileSync(path.join(outside, 'unowned'), 'utf8'), 'keep');
    for (const file of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
      assert.ok(!file.isSymbolicLink() && fs.realpathSync(path.join(file.parentPath, file.name)).startsWith(root + path.sep));
    }
    fs.rmSync(root, { recursive: true });
    assert.equal(fs.existsSync(root), false);
  });
  let time = 0;
  const store = createArtifactStore(() => settings, {
    now: () => time, create: () => fs.mkdtempSync(path.join(root, 'ours-')),
  });
  return { store, root, tick: () => { time += 3600_000; },
    run: (opts, spec) => harness({ artifactStore: store, artifactPolicyValidated: true, ...opts }, spec) };
}

test('background short UTF8 keeps raw and decoded facts while sharing each physical file', async t => {
  const f = ownedStore(t, { quotaMiB: 1 });
  const disposition = { maxBytes: 64 * 1024, spill: { maxBytes: 8 * 1024 * 1024 } };
  const h = f.run({ delivery: { background: true }, stderrDisposition: disposition }, disposition);
  const bytes = Buffer.from('\ufeff中文😀\ufffd\n', 'utf8');
  for (const name of ['stdout', 'stderr']) for (const byte of bytes) h.real[name].write(Buffer.from([byte]));
  await h.finish();

  const facts = h.handle.outputFacts();
  const paths = new Set();
  for (const name of ['stdout', 'stderr']) {
    const { raw, decoded } = facts[name].artifact;
    assert.ok(raw.complete && decoded.complete);
    assert.equal(raw.path, decoded.path);
    assert.equal(raw.bytes, bytes.length);
    assert.equal(decoded.bytes, bytes.length);
    assert.deepEqual(fs.readFileSync(raw.path), bytes, 'the shared file remains the exact original UTF8 bytes');
    assert.equal(h.handle.collected[name].readFrom(0).spillPath, decoded.path);
    assert.equal(h.handle.collected[name].readFrom(0).text, bytes.toString('utf8'), 'BOM, split code points and cursors stay normalized');
    paths.add(raw.path);
  }
  assert.equal(paths.size, 2, 'each stream owns one physical file');
  assert.equal(facts.budget.artifactBytes, bytes.length * 2, 'shared bytes count once against the operation quota');
  assert.equal(f.store.preview().storedBytes, bytes.length * 2);
});

test('background raw, non-UTF8 and invalid UTF8 outputs keep separate or raw-only artifacts', async t => {
  const cases = [
    { name: 'raw', options: { stdoutEncoding: 'raw' }, bytes: Buffer.from('raw bytes'), decoded: false },
    { name: 'gbk', options: { stdoutEncoding: 'gbk' }, bytes: Buffer.from('d6d0cec4', 'hex'), decoded: true },
    { name: 'invalid UTF8', options: {}, bytes: Buffer.from([0xff, 0x41]), decoded: true, error: true },
  ];
  for (const item of cases) {
    const f = ownedStore(t, { quotaMiB: 1 });
    const disposition = { maxBytes: 64 * 1024, spill: { maxBytes: 8 * 1024 * 1024 } };
    const h = f.run({ ...item.options, delivery: { background: true }, stderrDisposition: disposition }, disposition);
    h.real.stdout.write(item.bytes);
    await h.finish();
    const facts = h.handle.outputFacts().stdout;
    assert.ok(facts.artifact.raw?.complete, item.name);
    if (item.decoded) {
      assert.ok(facts.artifact.decoded?.path, item.name);
      if (!item.error) assert.ok(facts.artifact.decoded.complete, item.name);
      assert.notEqual(facts.artifact.raw.path, facts.artifact.decoded.path, item.name);
    } else assert.equal(facts.artifact.decoded, undefined, item.name);
    if (item.error) assert.ok(facts.decodeError, item.name);
  }
});

test('background output that already spilled past the staging block is not deduplicated', async t => {
  const f = ownedStore(t, { quotaMiB: 1 });
  const disposition = { maxBytes: 100 * 1024, spill: { maxBytes: 8 * 1024 * 1024 } };
  const h = f.run({ delivery: { background: true }, stderrDisposition: disposition }, disposition);
  const bytes = Buffer.alloc(70 * 1024, 65);
  h.real.stdout.write(bytes);
  await h.finish();
  const facts = h.handle.outputFacts().stdout;
  assert.ok(facts.artifact.raw?.complete && facts.artifact.decoded?.complete);
  assert.notEqual(facts.artifact.raw.path, facts.artifact.decoded.path);
  assert.equal(fs.readFileSync(facts.artifact.raw.path).byteLength, bytes.length);
  assert.equal(fs.readFileSync(facts.artifact.decoded.path).byteLength, bytes.length);
});

test('background output beyond the retained-memory cap keeps its independent spill files', async t => {
  const f = ownedStore(t, { quotaMiB: 1 });
  const disposition = { maxBytes: 8, spill: { maxBytes: 8 * 1024 * 1024 } };
  const h = f.run({ delivery: { background: true }, stderrDisposition: disposition }, disposition);
  h.real.stdout.write(Buffer.from('short but above the collector cap'));
  await h.finish();
  const facts = h.handle.outputFacts().stdout;
  assert.ok(facts.artifact.raw?.complete && facts.artifact.decoded?.complete);
  assert.notEqual(facts.artifact.raw.path, facts.artifact.decoded.path);
});

test('short UTF8 output closed before promotion still shares raw and decoded files', async t => {
  const f = ownedStore(t, { quotaMiB: 1 });
  const disposition = { maxBytes: 64 * 1024, spill: { maxBytes: 8 * 1024 * 1024 } };
  const delivery = { background: false };
  const h = f.run({ delivery, stderrDisposition: disposition }, disposition);
  const bytes = Buffer.from('early EOF then promoted after the wait budget', 'utf8');
  h.real.stdout.end(bytes);
  h.real.stderr.end();
  await h.handle.outputSettled;
  assert.deepEqual(h.handle.outputFacts().stdout.artifact, {}, 'deferred output must not claim files before process settlement');
  delivery.background = true; // jobs.wait reported running, so the foreground call becomes a background job.
  h.resolve();
  await h.handle.done;
  const facts = h.handle.outputFacts();
  assert.ok(facts.stdout.artifact.raw?.complete && facts.stdout.artifact.decoded?.complete);
  assert.equal(facts.stdout.artifact.raw.path, facts.stdout.artifact.decoded.path);
  assert.equal(facts.stdout.artifact.raw.bytes, bytes.length);
  assert.deepEqual(fs.readFileSync(facts.stdout.artifact.raw.path), bytes);
  assert.equal(facts.budget.artifactBytes, bytes.length);
  assert.equal(f.store.preview().storedBytes, bytes.length);
});

test('a failed shared write is rolled back before raw-first recovery, and a shared close failure invalidates both facts', async t => {
  {
    const f = ownedStore(t, { quotaMiB: 1 });
    const disposition = { maxBytes: 64 * 1024, spill: { maxBytes: 8 * 1024 * 1024 } };
    const h = f.run({ delivery: { background: true }, stderrDisposition: disposition }, disposition);
    const bytes = Buffer.from('open failure fallback');
    const original = fs.openSync; let opens = 0;
    fs.openSync = function (...args) {
      if (opens++ === 0) throw Object.assign(new Error('controlled shared open failure'), { code: 'EIO' });
      return original.apply(this, args);
    };
    let facts;
    try { h.real.stdout.write(bytes); await h.finish(); facts = h.handle.outputFacts().stdout; }
    finally { fs.openSync = original; }
    assert.ok(facts.storageError);
    assert.ok(facts.artifact.raw.complete && facts.artifact.decoded.complete, 'a one-shot open failure is retried through the raw-first path');
    assert.equal(facts.artifact.raw.path, facts.artifact.decoded.path);
    assert.deepEqual(fs.readFileSync(facts.artifact.raw.path), bytes);
  }
  {
    const f = ownedStore(t, { quotaMiB: 1 });
    const disposition = { maxBytes: 64 * 1024, spill: { maxBytes: 8 * 1024 * 1024 } };
    const h = f.run({ delivery: { background: true }, stderrDisposition: disposition }, disposition);
    const bytes = Buffer.from('write failure fallback');
    const original = fs.writeSync; let writes = 0;
    fs.writeSync = function (...args) {
      if (writes++ === 0) throw Object.assign(new Error('controlled shared write failure'), { code: 'EIO' });
      return original.apply(this, args);
    };
    let facts;
    try { h.real.stdout.write(bytes); await h.finish(); facts = h.handle.outputFacts().stdout; }
    finally { fs.writeSync = original; }
    assert.ok(facts.storageError);
    assert.ok(facts.artifact.raw.complete && facts.artifact.decoded.complete, 'a one-shot partial write failure is rolled back before retry');
    assert.equal(facts.artifact.raw.path, facts.artifact.decoded.path);
    assert.deepEqual(fs.readFileSync(facts.artifact.raw.path), bytes);
  }
  {
    const f = ownedStore(t, { quotaMiB: 1 });
    const disposition = { maxBytes: 1024, spill: { maxBytes: 100 } };
    const h = f.run({ maxSpillBytes: 100, delivery: { background: true }, stderrDisposition: disposition }, disposition);
    const bytes = Buffer.alloc(80, 65);
    const original = fs.writeSync; let writes = 0;
    fs.writeSync = function (fd, buffer, offset, length) {
      if (writes++ === 0) return original.call(fs, fd, buffer, offset, 40);
      if (writes === 2) throw Object.assign(new Error('controlled partial shared write'), { code: 'EIO' });
      return original.call(fs, fd, buffer, offset, length);
    };
    let facts;
    try { h.real.stdout.write(bytes); h.real.stderr.write(bytes); await h.finish(); facts = h.handle.outputFacts(); }
    finally { fs.writeSync = original; }
    assert.ok(facts.stdout.storageError);
    assert.equal(facts.stdout.artifact.raw.path, facts.stdout.artifact.decoded.path);
    assert.ok(facts.stdout.artifact.raw.complete && facts.stdout.artifact.decoded.complete,
      'stdout rollback is followed immediately by its raw-first recovery');
    assert.deepEqual(fs.readFileSync(facts.stdout.artifact.raw.path), bytes);
    assert.equal(facts.stderr.artifact.raw.bytes, 20, 'stdout receives the first raw-byte quota after rollback');
    assert.equal(facts.stderr.artifact.raw.complete, false);
    assert.equal(facts.budget.artifactBytes, 100, 'the rolled-back partial write is refunded before stdout recovery');
  }
  {
    const f = ownedStore(t, { quotaMiB: 1 });
    const disposition = { maxBytes: 64 * 1024, spill: { maxBytes: 8 * 1024 * 1024 } };
    const h = f.run({ delivery: { background: true }, stderrDisposition: disposition }, disposition);
    const original = fs.closeSync;
    fs.closeSync = function (...args) { original.apply(this, args); throw Object.assign(new Error('controlled shared close failure'), { code: 'EIO' }); };
    let facts;
    try { h.real.stdout.write('close failure shared output'); await h.finish(); facts = h.handle.outputFacts().stdout; }
    finally { fs.closeSync = original; }
    assert.ok(facts.artifact.decoded.error);
    assert.ok(facts.artifact.raw.error, 'the raw alias inherits the shared file close failure');
    assert.equal(facts.artifact.raw.path, facts.artifact.decoded.path);
    assert.equal(facts.artifact.raw.complete, false);
    assert.equal(facts.artifact.decoded.complete, false);
    assert.equal(h.handle.collected.stdout.readFrom(0).spillPath, undefined);
  }
});

test('storage: small clean text stays in memory; live save-all, raw and strict EOF retain exact bytes', async t => {
  const settings = {};
  const f = ownedStore(t, settings);
  const small = f.run(); small.real.stdout.write('中文'); await small.finish();
  assert.equal(small.handle.collected.stdout.readFrom(0).text, '中文');
  assert.deepEqual(small.handle.outputFacts().stdout.artifact, {});
  assert.deepEqual(fs.readdirSync(f.root), ['dsh-gitbash-native-foreign']);
  for (const [options, bytes] of [[{ errors: 'strict' }, Buffer.from([65, 0xe4])],
    [{ stdoutEncoding: 'raw' }, Buffer.from([0, 255])], [{}, Buffer.from('中文')]]) {
    settings.saveAll = !Object.keys(options).length;
    const h = f.run(options); h.real.stdout.write(bytes);
    assert.equal(await h.finish(), h.outcome);
    const facts = h.handle.outputFacts().stdout;
    assert.deepEqual(fs.readFileSync(facts.artifact.raw.path), bytes);
    if (options.errors) { assert.ok(facts.decodeError); assert.equal(facts.artifact.decoded.complete, false); }
    if (settings.saveAll) assert.deepEqual(fs.readFileSync(facts.artifact.decoded.path), bytes);
  }
  assert.equal(f.store.preview().protected, 3);
  assert.ok(!JSON.stringify(f.store.preview()).includes(f.root));
});

test('storage: concurrent reservation, live quota decrease, zero space and late replay are independent', async t => {
  const settings = { quotaMiB: 1, retentionHours: 2 };
  const f = ownedStore(t, settings);
  const first = f.run(); const second = f.run({ stdoutEncoding: 'raw' });
  assert.equal(f.store.preview().active, 2);
  assert.equal(f.store.preview().reservedBytes, 1048576);
  assert.equal(second.handle.outputFacts().budget.maxArtifactBytes, 0);
  second.real.stdout.write('RAW'); await second.finish();
  const raw = second.handle.outputFacts().stdout.artifact.raw;
  assert.ok(raw.capReached && !raw.path && !raw.complete);
  assert.equal(f.store.preview().limited, 1);
  const data = Buffer.from('中😀a'.repeat(30000));
  first.real.stdout.write(data);
  settings.quotaMiB = 0; f.tick(); f.tick();
  assert.equal(f.store.preview().expired, 0);
  assert.equal(f.store.preview().reclaimableBytes, 0);
  assert.equal(await first.finish(), first.outcome);
  const snapshot = f.store.preview();
  assert.equal(snapshot.storedBytes, data.byteLength * 2);
  assert.equal(snapshot.reservedBytes, 0); assert.equal(snapshot.active, 0);
  assert.equal(snapshot.quotaBytes, 0);
  f.tick(); assert.equal(f.store.preview().expired, 0);
  settings.retentionHours = 1;
  assert.equal(f.store.preview().expired, 1);
  assert.equal(f.store.preview().reclaimableBytes, 0);
  const late = first.handle.collected.stdout.readFrom(0);
  assert.ok(late.lossy && !late.text.includes('\ufffd'));
  assert.deepEqual(fs.readFileSync(late.spillPath), data);
  assert.deepEqual(fs.readFileSync(first.handle.outputFacts().stdout.artifact.raw.path), data);
  settings.quotaMiB = 1;
  const third = f.run({ stdoutEncoding: 'raw' });
  third.real.stdout.write(Buffer.alloc(1024 * 1024)); await third.finish();
  assert.equal(f.store.preview().storedBytes, 1048576);
  assert.equal(f.store.preview().limited, 2);
  assert.equal(f.store.preview().protected, 2);
});

test('storage: cancellation and premature close flush partial buffers; provider still owns settlement', async t => {
  const f = ownedStore(t);
  for (const stop of ['abort', 'close', 'reject']) {
    const controller = new AbortController();
    const h = f.run({ signal: controller.signal });
    h.real.stdout.write('partial');
    if (stop === 'abort') controller.abort();
    else h.real.stdout.destroy();
    h.real.stderr.end();
    await h.handle.outputSettled;
    assert.equal(f.store.preview().active, 1);
    if (stop === 'reject') {
      h.reject(Error('provider failed'));
      await assert.rejects(h.handle.done, /provider failed/);
    } else { h.resolve(); assert.equal(await h.handle.done, h.outcome); }
    assert.equal(f.store.preview().active, 0);
    const facts = h.handle.outputFacts().stdout;
    assert.equal(facts.artifact.raw.complete, false);
    assert.ok(facts.artifact.decoded?.path);
    assert.notEqual(facts.artifact.raw.path, facts.artifact.decoded.path, 'interrupted streams never share artifacts');
    assert.equal(fs.readFileSync(facts.artifact.raw.path, 'utf8'), 'partial');
    assert.equal(h.handle.collected.stdout.readFrom(0).spillPath, undefined);
  }
});

test('storage: refused validation, failed spawn and failed directory creation leave no active reservations', async () => {
  const store = createArtifactStore(() => ({ saveAll: true }), { create() { throw Error('storage offline'); } });
  assert.throws(() => harness({ artifactStore: store }), /policy validation/);
  const adapter = createNativeOutputAdapter({ spawn() { throw Error('spawn refused'); } }, {
    OutputCollector: MemoryCollector, artifactStore: store, artifactPolicyValidated: true,
  });
  assert.throws(() => adapter.spawn({ stdio: { stdout: { maxBytes: 128 } } }), /spawn refused/);
  const h = harness({ artifactStore: store, artifactPolicyValidated: true });
  h.real.stdout.write('one'); assert.equal(await h.finish(), h.outcome);
  assert.match(h.handle.outputFacts().stdout.storageError.message, /storage offline/);
  assert.equal(h.provider.calls.length, 1);
  assert.equal(store.preview().reservedBytes, 0); assert.equal(store.preview().active, 0);
  assert.equal(storageSettings().quotaBytes, 256 * 1048576);
  assert.deepEqual(storageSettings({ quotaMiB: -1, retentionHours: Infinity, saveAll: 'true' }),
    { quotaBytes: 0, retentionHours: 24, saveAll: false });
});

test('P1-01 storage keeps an early EOF until the other stream seals', async () => {
  for (const short of ['stdout', 'stderr']) {
    const store = createArtifactStore(() => ({}));
    const h = harness({ artifactStore: store, artifactPolicyValidated: true });
    const ended = new Promise(resolve => h.real[short].once('end', resolve));
    h.real[short].end('receipt-123\n'); await ended;
    assert.equal(store.preview().protected, 0);
    h.real[short === 'stdout' ? 'stderr' : 'stdout'].end(Buffer.alloc(70000, 97));
    await h.handle.outputSettled;
    const snapshot = h.handle.collected[short].readFrom(12);
    assert.equal(snapshot.text, '');
    assert.equal(fs.readFileSync(snapshot.spillPath, 'utf8'), 'receipt-123\n');
    assert.equal(store.preview().active, 1);
    h.resolve(); await h.handle.done;
    const facts = h.handle.outputFacts()[short];
    assert.equal(facts.artifact.raw.path, facts.artifact.decoded.path, 'the short receipt uses one shared UTF8 file');
    assert.equal(store.preview().storedBytes, 2 * 70000 + 12);
    assert.equal(store.preview().active, 0);
  }
});

test('storage: a failed pipe attachment preserves the running provider and releases its lease exactly once', async () => {
  for (const failure of ['access', 'subscribe']) {
    const store = createArtifactStore(() => ({}));
    const pending = Promise.withResolvers();
    const pipe = new PassThrough();
    let calls = 0;
    const provider = { spawn() {
      calls++;
      return { done: pending.promise, stderr: pipe, get stdout() {
        if (failure === 'access') throw Error('access failed');
        const stream = new PassThrough();
        stream.once = () => { throw Error('subscribe failed'); };
        return stream;
      } };
    } };
    const adapter = createNativeOutputAdapter(provider, { OutputCollector: MemoryCollector,
      artifactStore: store, artifactPolicyValidated: true });
    const handle = adapter.spawn({ stdio: { stdout: { maxBytes: 32 }, stderr: { maxBytes: 32 } } });
    pipe.end('preserved');
    await handle.outputSettled;
    assert.equal(store.preview().active, 1);
    assert.equal(handle.outputFacts().stdout.streamError.message, `${failure} failed`);
    assert.equal(handle.outputFacts().stdout.complete, false);
    assert.equal(handle.collected.stderr.readFrom(0).text, 'preserved');
    const outcome = { exitCode: 7 };
    pending.resolve(outcome);
    assert.equal(await handle.done, outcome);
    assert.equal(calls, 1);
    assert.equal(store.preview().active, 0);
    assert.equal(store.preview().reservedBytes, 0);
  }
});
