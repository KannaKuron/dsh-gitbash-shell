// Private, operation-local adapter over the public subprocess raw-pipe seam.
// No peer imports: the host must inject its exported ./output OutputCollector.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const ENCODINGS = Object.freeze({ utf8: 'utf-8', 'utf-8': 'utf-8', gbk: 'gbk', cp936: 'gbk', utf16le: 'utf-16le', 'utf-16le': 'utf-16le', raw: 'raw' });
const freeze = value => Object.freeze(value);
export const PIPE_ATTACH_ERROR = 'attach-error';
export const OUTPUT_TERMINATIONS = freeze([
  'end', 'close-before-end', 'stream-error', 'missing-pipe', PIPE_ATTACH_ERROR, 'spawn-error',
  'abort-drain-timeout', 'terminate-drain-timeout', 'exit-drain-timeout', 'provider-error-drain-timeout',
]);
const failure = (error, code) => freeze({ code: String(error?.code ?? code), message: String(error?.message ?? error).slice(0, 400) });
function integer(value, fallback, name, min = 0) {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < min) throw new TypeError(`${name} must be a safe integer >= ${min}`);
  return result;
}
function encoding(value = 'utf8') {
  const label = ENCODINGS[value];
  if (!label) throw new TypeError(`Unsupported native output encoding: ${value}`);
  if (label !== 'raw') {
    // Probe both replacement and fatal support in the actual host, before spawn.
    new TextDecoder(label, { fatal: false, ignoreBOM: true });
    new TextDecoder(label, { fatal: true, ignoreBOM: true });
  }
  return label;
}
function isCollect(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Number.isSafeInteger(value.maxBytes) && value.maxBytes >= 0
    && Object.keys(value).every(key => key === 'maxBytes' || key === 'spill')
    && (value.spill === undefined || (value.spill !== null && typeof value.spill === 'object'
      && Number.isSafeInteger(value.spill.maxBytes) && value.spill.maxBytes >= 0
      && Object.keys(value.spill).every(key => key === 'maxBytes')));
}
function alignedStart(bytes, start) {
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
  return start;
}
function alignedEnd(bytes, end) {
  if (end === bytes.length) return end;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return end;
}

/**
 * Construct one immutable operation's provider facade. Create another facade for
 * a different encoding/configuration; no ambient per-agent or global settings.
 *
 * Only known {maxBytes, spill?} stdout/stderr modes opt in. Pipe, inherit and
 * future/unknown modes are delegated unchanged. The real provider still owns
 * execution, abort, termination, range observation, stdin and control.
 *
 * A fixed artifactDirectory must ALREADY exist and be owned/authorized by
 * the caller. Alternatively a trusted store supplies a lazy per-spawn lease.
 * artifactPolicyValidated is only a misuse guard, NOT a sandbox grant: the
 * native executor must enforce its actual resolved danger-only policy first.
 * This adapter never creates directories, chmods or grants access. It may remove
 * only its own incomplete staging artifact before publishing output facts; the
 * caller owns completed artifact retention/removal after all readers finish.
 *
 * maxTotalBytes bounds adapter-owned byte payload reservations + artifact bytes,
 * not provider/Node pipe buffers, JS object overhead or copies retained by callers.
 * Memory reservation includes tail backing buffers, snapshot/string copies and
 * bounded decode scratch and, with a store, two bounded write buffers per pipe.
 * Artifact quotas are SHARED by both streams and by raw + normalized UTF8 files.
 * Readers use normalized UTF8 byte offsets, never raw/source-byte offsets.
 */
export function createNativeOutputAdapter(provider, options = {}) {
  if (!provider || typeof provider.spawn !== 'function') throw new TypeError('A real subprocess provider is required');
  if (typeof options.OutputCollector !== 'function') throw new TypeError('Inject the host OutputCollector from its public ./output export');
  const config = freeze({
    OutputCollector: options.OutputCollector,
    stdoutEncoding: encoding(options.stdoutEncoding),
    stderrEncoding: encoding(options.stderrEncoding),
    errors: options.errors ?? 'replace',
    maxSpillBytes: integer(options.maxSpillBytes, 8 * 1024 * 1024, 'maxSpillBytes'),
    maxTotalBytes: integer(options.maxTotalBytes, 16 * 1024 * 1024, 'maxTotalBytes', 1024),
    drainTimeoutMs: integer(options.drainTimeoutMs, 250, 'drainTimeoutMs', 1),
    artifactDirectory: options.artifactDirectory,
    artifactStore: options.artifactStore,
    delivery: options.delivery,
  });
  if (!['replace', 'strict'].includes(config.errors)) throw new TypeError('errors must be replace or strict');
  if (config.drainTimeoutMs > 2_147_483_647) throw new TypeError('drainTimeoutMs exceeds Node timer range');
  if (config.artifactStore !== undefined) {
    if (options.artifactPolicyValidated !== true) throw new Error('Native output artifacts require caller policy validation');
    if (config.artifactDirectory !== undefined || typeof config.artifactStore?.begin !== 'function') throw new TypeError('Expected one native output owner');
  }
  if (config.artifactDirectory !== undefined) {
    if (options.artifactPolicyValidated !== true) throw new Error('Native output artifacts require caller policy validation');
    if (typeof config.artifactDirectory !== 'string' || !path.isAbsolute(config.artifactDirectory)) throw new TypeError('artifactDirectory must be absolute');
    if (!fs.statSync(config.artifactDirectory).isDirectory()) throw new TypeError('artifactDirectory must already be a directory');
  }

  function spawn(spec) {
    const names = ['stdout', 'stderr'].filter(name => isCollect(spec.stdio?.[name]));
    if (!names.length) return provider.spawn(spec);
    // Capture mutable caller dispositions before invoking the real provider.
    const modes = Object.fromEntries(names.map(name => [name, freeze({ maxBytes: spec.stdio[name].maxBytes, spillMax: spec.stdio[name].spill?.maxBytes })]));
    const scratchBytes = Math.max(1, Math.min(1024, Math.floor(config.maxTotalBytes / 256)));
    const baseReservation = scratchBytes * 64 + 256 * names.length;
    const tailShare = Math.max(0, Math.floor((config.maxTotalBytes - baseReservation) / (16 * names.length)));
    const caps = Object.fromEntries(names.map(name => [name, Math.min(modes[name].maxBytes, tailShare)]));
    const tailReservation = baseReservation + names.reduce((sum, name) => sum + caps[name] * 16, 0);
    const space = config.maxTotalBytes - tailReservation;
    const blockSize = config.artifactStore ? Math.min(65536, Math.floor(space / (4 * names.length))) : 0;
    const reservedMemoryBytes = tailReservation + blockSize * 2 * names.length;
    const budget = { artifactBytes: 0, blockSize, limit: Math.min(config.maxSpillBytes, config.maxTotalBytes - reservedMemoryBytes) };
    const owners = names.map(name => makeOwner(name, modes[name], caps[name], config, budget, scratchBytes));
    const stdio = { ...spec.stdio };
    for (const name of names) stdio[name] = 'pipe';
    if (config.artifactStore) {
      budget.lease = config.artifactStore.begin(budget.limit);
      budget.limit = budget.lease.limit;
    }
    const settleLease = () => budget.lease?.settle(budget.artifactBytes, budget.capped);
    let real;
    try { real = provider.spawn({ ...spec, stdio }); }
    catch (error) { for (const owner of owners) owner.finish('spawn-error'); settleLease(); throw error; }
    // The provider has already started. Capture a broken getter or pipe as an
    // output failure and keep observing the other pipe and the original exit.
    for (const owner of owners) {
      try { owner.attach(real[owner.name]); }
      catch (error) { owner.attachmentFailed(error); }
    }
    let timer;
    let processSettled = false;
    const armDrain = reason => {
      if (timer || owners.every(owner => owner.isSettled())) return;
      timer = setTimeout(() => { for (const owner of owners) owner.finish(reason); }, config.drainTimeoutMs);
    };
    const onAbort = () => {
      for (const owner of owners) owner.markAborted();
      armDrain('abort-drain-timeout');
    };
    const signal = spec.signal;
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    let deferred = false;
    const outputSettled = Promise.all(owners.map(owner => owner.settled)).then(() => {
      clearTimeout(timer);
      // Jobs shares one ring across streams. Its capacity is private and its
      // last pull can still evict a receipt after the producer returns.
      const preserve = config.delivery?.background || owners.some(owner => owner.needsFiles());
      // Both pipes can close before a waiting foreground call is promoted.
      // Keep only the already reserved buffers until the process settles.
      if (!preserve && config.delivery && !processSettled) {
        deferred = true;
        return;
      }
      for (const owner of owners) {
        if (preserve) owner.dedupeRawDecoded()
        owner.sealFiles(preserve)
      }
    });
    // Observe success AND rejection immediately. Decoding/storage NEVER changes
    // process outcome or converts a successful side-effecting process into a
    // provider failure that might invite an unsafe retry.
    const done = Promise.resolve(real.done).then(async outcome => {
      processSettled = true;
      armDrain('exit-drain-timeout');
      await outputSettled;
      signal?.removeEventListener('abort', onAbort);
      return outcome;
    }, async error => {
      processSettled = true;
      armDrain('provider-error-drain-timeout');
      await outputSettled;
      signal?.removeEventListener('abort', onAbort);
      throw error;
    }).finally(() => {
      if (deferred) for (const owner of owners) {
        if (config.delivery.background) owner.dedupeRawDecoded()
        owner.sealFiles(config.delivery.background)
      }
      settleLease();
    });
    const collected = { ...real.collected };
    for (const owner of owners) collected[owner.name] = owner.reader;
    const additions = {
      done, outputSettled, collected: freeze(collected),
      terminate(...args) {
        // Direct kill/dispose need not abort spec.signal. Record interruption
        // before delegating, but never retroactively spoil a completed result
        // merely because an owner invokes idempotent cleanup after settlement.
        if (!processSettled || !owners.every(owner => owner.isSettled())) {
          for (const owner of owners) owner.markAborted();
          armDrain('terminate-drain-timeout');
        }
        return real.terminate(...args);
      },
      outputFacts: () => freeze({
        ...Object.fromEntries(owners.map(owner => [owner.name, owner.facts()])),
        budget: freeze({ maxTotalBytes: config.maxTotalBytes, reservedMemoryBytes, artifactBytes: budget.artifactBytes, maxArtifactBytes: budget.limit }),
      }),
      ...Object.fromEntries(names.map(name => [name, undefined])),
    };
    return delegate(real, additions);
  }
  return delegate(provider, { spawn, provider, outputConfig: config });
}

// Bind unknown methods to their REAL receiver (including private-field methods).
// Do not mutate provider/handle identity or their service registration.
function delegate(real, additions) {
  return new Proxy(Object.create(null), {
    get(_target, key) {
      if (Object.hasOwn(additions, key)) return additions[key];
      const value = Reflect.get(real, key, real);
      return typeof value === 'function' ? value.bind(real) : value;
    },
    has: (_target, key) => Object.hasOwn(additions, key) || key in real,
    set() { return false; },
  });
}

function makeOwner(name, mode, cap, config, budget, scratchBytes) {
  const label = config[`${name}Encoding`];
  const collector = new config.OutputCollector(cap, `native-${name}`); // no host-private spill fields
  const decoder = label === 'raw' ? undefined : new TextDecoder(label, { fatal: config.errors === 'strict', ignoreBOM: true });
  // A fatal validator distinguishes actual invalid bytes from a legitimate U+FFFD.
  let validator = label === 'raw' || config.errors === 'strict' ? undefined : new TextDecoder(label, { fatal: true, ignoreBOM: true });
  let rawBytes = 0, decodedUtf8Bytes = 0, decodeError, storageError, streamError;
  let settled = false, naturalEOF = false, aborted = false, termination, stream, stopText = false;
  let resolveSettled;
  const settledPromise = new Promise(resolve => { resolveSettled = resolve; });
  const artifacts = {};
  function recordStorage(error) { storageError ??= failure(error, 'NATIVE_OUTPUT_STORAGE'); }
  function artifact(kind) {
    if (!config.artifactDirectory && !budget.lease) return undefined;
    return artifacts[kind] ??= { kind, encoding: kind === 'raw' ? label : 'utf-8', bytes: 0, capReached: false, error: undefined, path: undefined, fd: undefined, sealed: false };
  }
  function writeArtifact(kind, bytes) {
    const target = artifact(kind);
    if (!target || !bytes.length || target.error || target.capReached) return;
    const streamLimit = kind === 'decoded' ? Math.min(mode.spillMax ?? config.maxSpillBytes, config.maxSpillBytes) : config.maxSpillBytes;
    let length = Math.min(bytes.length, Math.max(0, budget.limit - budget.artifactBytes), Math.max(0, streamLimit - target.bytes));
    if (kind === 'decoded') length = alignedEnd(bytes, length);
    if (length < bytes.length) {
      target.capReached = true;
      if (budget.limit - budget.artifactBytes < bytes.length) budget.capped = true;
    }
    if (!length) return;
    try {
      if (target.fd === undefined) {
        const directory = config.artifactDirectory ?? budget.lease.directory();
        const filename = path.join(directory, `native-${randomUUID()}-${name}-${kind}.${kind === 'raw' ? 'bin' : 'utf8.log'}`);
        target.fd = fs.openSync(filename, 'wx', 0o600);
        target.path = filename;
      }
      let offset = 0;
      while (offset < length) {
        const written = fs.writeSync(target.fd, bytes, offset, length - offset);
        if (!Number.isSafeInteger(written) || written <= 0) throw new Error('Native artifact write made no progress');
        offset += written;
        target.bytes += written;
        budget.artifactBytes += written;
      }
    } catch (error) { target.error = failure(error, 'NATIVE_OUTPUT_SPILL'); recordStorage(error); }
  }
  function discardArtifact(kind) {
    const target = artifacts[kind];
    if (!target) return true;
    if (target.fd !== undefined) {
      try { fs.closeSync(target.fd); target.fd = undefined; }
      catch (error) { target.error ??= failure(error, 'NATIVE_OUTPUT_SPILL_CLOSE'); recordStorage(error); return false; }
    }
    if (target.path) {
      try { fs.unlinkSync(target.path); }
      catch (error) {
        if (error?.code !== 'ENOENT') { target.error ??= failure(error, 'NATIVE_OUTPUT_SPILL_REMOVE'); recordStorage(error); return false; }
      }
    }
    budget.artifactBytes = Math.max(0, budget.artifactBytes - target.bytes);
    target.bytes = 0;
    target.capReached = false;
    target.error = undefined;
    target.path = undefined;
    target.sealed = false;
    return true;
  }
  // Stage complete decoder chunks, never arbitrary slices of UTF8. A clean
  // short stream can discard both buffers. Once either fills, preserve the
  // whole prefix and batch subsequent writes; there is no async write queue.
  const pending = {};
  let spilled = false;
  let dedupeFallback = false;
  function flush(kind) {
    const block = pending[kind];
    if (!block?.used) return;
    writeArtifact(kind, block.bytes.subarray(0, block.used));
    block.used = 0;
  }
  function stage(kind, bytes) {
    if (!budget.blockSize) return writeArtifact(kind, bytes);
    if (!bytes.length || artifacts[kind]?.error || artifacts[kind]?.capReached) return;
    const block = pending[kind] ??= { bytes: Buffer.allocUnsafeSlow(budget.blockSize), used: 0 };
    if (block.used + bytes.length > budget.blockSize) {
      spilled = true;
      flush(kind);
      if (bytes.length > budget.blockSize) return writeArtifact(kind, bytes);
    }
    block.bytes.set(bytes, block.used);
    block.used += bytes.length;
  }
  function publish(text) {
    if (!text) return;
    const bytes = Buffer.from(text, 'utf8');
    decodedUtf8Bytes += bytes.length;
    stage('decoded', bytes);
    if (stopText) return;
    try {
      // Bound backing allocations, too: OutputCollector may retain subarray tails.
      // Every push owns a small copy, never a view of the provider's giant chunk.
      const step = Math.max(1, Math.min(scratchBytes, cap || 1));
      for (let offset = 0; offset < bytes.length; offset += step) {
        const slice = bytes.subarray(offset, offset + step);
        // Unpooled storage prevents a one-byte retained tail pinning an 8KiB slab.
        const owned = Buffer.allocUnsafeSlow(slice.length);
        owned.set(slice);
        collector.push(owned);
      }
    } catch (error) { recordStorage(error); stopText = true; }
  }
  function ingest(chunk) {
    if (settled) return;
    if (!(chunk instanceof Uint8Array)) {
      streamError ??= failure(new Error('Raw pipe emitted non-byte data (setEncoding must not be used)'), 'NATIVE_OUTPUT_NOT_BYTES');
      finish('stream-error');
      return;
    }
    rawBytes += chunk.byteLength;
    // Never decode a giant incoming chunk in one allocation. Borrow raw slices;
    // output/string scratch is bounded even after an error or artifact cap.
    for (let offset = 0; offset < chunk.byteLength; offset += scratchBytes) {
      const bytes = chunk.subarray(offset, offset + scratchBytes);
      stage('raw', bytes);
      if (!decoder || (decodeError && config.errors === 'strict')) continue;
      if (validator) {
        try { validator.decode(bytes, { stream: true }); }
        catch (error) { decodeError ??= failure(error, 'NATIVE_OUTPUT_DECODE'); validator = undefined; }
      }
      try { publish(decoder.decode(bytes, { stream: true })); }
      catch (error) { decodeError ??= failure(error, 'NATIVE_OUTPUT_DECODE'); }
    }
  }
  function finish(reason) {
    if (settled) return;
    settled = true;
    termination = reason;
    naturalEOF = reason === 'end';
    if (validator) {
      try { validator.decode(); }
      catch (error) { decodeError ??= failure(error, 'NATIVE_OUTPUT_DECODE'); }
    }
    if (decoder && !(decodeError && config.errors === 'strict')) {
      try { publish(decoder.decode()); }
      catch (error) { decodeError ??= failure(error, 'NATIVE_OUTPUT_DECODE'); }
    }
    try { collector.seal(); } catch (error) { recordStorage(error); }
    if (stream) {
      try {
        stream.removeListener('data', ingest);
        stream.removeListener('end', onEnd);
        stream.removeListener('close', onClose);
        // Keep a harmless error sink until close: destroy can schedule a late
        // error, which must not become an uncaught exception after settlement.
        if (stream.closed) stream.removeListener('error', onError);
        else stream.once('close', () => stream.removeListener('error', onError));
      } catch (error) { streamError ??= failure(error, 'NATIVE_OUTPUT_DETACH'); }
      try { if (!naturalEOF && !stream.destroyed) stream.destroy(); }
      catch (error) { streamError ??= failure(error, 'NATIVE_OUTPUT_DESTROY'); }
    }
    resolveSettled();
  }
  function needsFiles() {
    return budget.lease?.saveAll || spilled || decodedUtf8Bytes > cap || label === 'raw' ||
      decodeError || storageError || streamError || !naturalEOF || aborted;
  }
  function dedupeRawDecoded() {
    // A clean short UTF-8 stream has identical source and normalized bytes.
    // Share one complete file only while both full byte sequences are still
    // buffered and can fit every stream and operation quota. Any partial,
    // decoded, oversized, or already-spilled output keeps separate artifacts.
    if (label !== 'utf-8' || !naturalEOF || aborted || decodeError || storageError || streamError || !decoder || decodedUtf8Bytes > cap ||
        spilled || artifacts.raw || artifacts.decoded) return false
    const raw = pending.raw, decoded = pending.decoded
    if (!raw?.used || !decoded?.used || raw.used !== rawBytes || decoded.used !== decodedUtf8Bytes ||
        rawBytes !== decodedUtf8Bytes || !raw.bytes.subarray(0, raw.used).equals(decoded.bytes.subarray(0, decoded.used))) return false
    const decodedLimit = Math.min(mode.spillMax ?? config.maxSpillBytes, config.maxSpillBytes)
    if (rawBytes > config.maxSpillBytes || rawBytes > decodedLimit || rawBytes > budget.limit - budget.artifactBytes) return false

    // Keep the source-byte artifact canonical. If a filesystem write fails
    // after a partial write, its bytes can be rolled back before the normal
    // raw-first fallback, so the original output does not lose the shared
    // operation quota to an incomplete decoded file.
    const source = artifact('raw')
    if (!source) return false
    writeArtifact('raw', raw.bytes.subarray(0, raw.used))
    if (source.error || source.capReached || source.bytes !== rawBytes || !source.path) {
      dedupeFallback = discardArtifact('raw')
      return false
    }
    const alias = artifact('decoded')
    if (!alias) return false
    alias.alias = source
    raw.used = 0
    decoded.used = 0
    return true
  }
  function sealFiles(preserve) {
    if (preserve) {
      flush('raw');
      // A failed shared-write attempt may have been rolled back above. If the
      // ordinary raw-first fallback now saved every original byte, reuse that
      // complete file for its identical normalized UTF-8 view as well.
      const raw = artifacts.raw, decoded = pending.decoded
      if (dedupeFallback && label === 'utf-8' && naturalEOF && !aborted && !decodeError && !streamError &&
          !spilled && decodedUtf8Bytes <= cap && !artifacts.decoded &&
          !raw?.error && !raw?.capReached && raw?.path && raw.bytes === rawBytes &&
          decoded?.used === decodedUtf8Bytes && decodedUtf8Bytes === rawBytes &&
          rawBytes > 0 && raw.bytes === decodedUtf8Bytes &&
          raw.bytes === decoded.used) {
        const alias = artifact('decoded')
        if (alias && !alias.path && !alias.fd && !alias.error) {
          alias.alias = raw
          pending.raw.used = 0
          decoded.used = 0
        }
      }
      flush('decoded');
    }
    delete pending.raw;
    delete pending.decoded;
    for (const target of Object.values(artifacts)) {
      if (target.fd !== undefined) {
        try { fs.closeSync(target.fd); }
        catch (error) { target.error ??= failure(error, 'NATIVE_OUTPUT_SPILL_CLOSE'); recordStorage(error); }
        target.fd = undefined;
      }
      target.sealed = true;
    }
    for (const target of Object.values(artifacts)) {
      if (!target.alias) continue
      const source = target.alias
      target.path = source.path
      target.bytes = source.bytes
      target.capReached = source.capReached
      target.error = source.error
      target.sealed = source.sealed
      delete target.alias
    }
  }
  const onEnd = () => finish('end');
  const onClose = () => finish('close-before-end');
  const onError = error => { if (!settled) { streamError ??= failure(error, 'NATIVE_OUTPUT_STREAM'); finish('stream-error'); } };
  function artifactFacts() {
    return freeze(Object.fromEntries(Object.entries(artifacts).map(([kind, target]) => [kind, freeze({
      kind, encoding: target.encoding, path: target.path, bytes: target.bytes,
      complete: target.sealed && naturalEOF && !aborted && !target.error && !target.capReached && (kind === 'raw' || !decodeError),
      capReached: target.capReached, error: target.error,
    })])));
  }
  const reader = freeze({ readFrom(fromByte) {
    if (!Number.isSafeInteger(fromByte) || fromByte < 0 || fromByte > decodedUtf8Bytes) throw new RangeError('Expected a normalized UTF8 cursor between zero and decodedUtf8Bytes');
    let snapshot;
    try { snapshot = collector.snapshot(); }
    catch (error) { recordStorage(error); return { text: '', nextOffset: decodedUtf8Bytes, lossy: true }; }
    const start = snapshot.totalBytes - snapshot.bytes.length;
    const requested = Math.max(0, fromByte - start);
    const aligned = alignedStart(snapshot.bytes, requested);
    const spill = artifactFacts().decoded;
    return {
      text: snapshot.bytes.subarray(aligned).toString('utf8'),
      nextOffset: decodedUtf8Bytes,
      lossy: label === 'raw' || !!decodeError || !!storageError || fromByte < start || aligned !== requested,
      // Only finalized COMPLETE normalized text can be called a full-output path.
      ...(spill?.complete && spill.path ? { spillPath: spill.path } : {}),
    };
  } });
  return {
    name, reader, settled: settledPromise, finish, needsFiles, dedupeRawDecoded, sealFiles, isSettled: () => settled,
    markAborted() { aborted = true; },
    attachmentFailed(error) {
      streamError ??= failure(error, 'NATIVE_OUTPUT_ATTACH');
      finish(PIPE_ATTACH_ERROR);
    },
    attach(value) {
      stream = value;
      if (!stream || typeof stream.on !== 'function') {
        stream = undefined;
        streamError = failure(new Error('Provider did not expose requested raw pipe'), 'NATIVE_OUTPUT_PIPE_MISSING');
        finish('missing-pipe');
        return;
      }
      stream.on('error', onError);
      stream.once('end', onEnd);
      stream.once('close', onClose);
      stream.on('data', ingest);
      if (stream.readableEnded) finish('end');
      else if (stream.destroyed || stream.closed) finish('close-before-end');
    },
    facts() {
      const artifact = artifactFacts();
      const lossy = reader.readFrom(0).lossy;
      return freeze({
        encoding: label, errors: config.errors, rawBytes, decodedUtf8Bytes,
        rawCursor: rawBytes, decodedCursor: decodedUtf8Bytes,
        reliableText: label !== 'raw' && !decodeError && !streamError && !storageError,
        lossy, complete: naturalEOF && !aborted && !streamError && !decodeError && !storageError && (label !== 'raw' || artifact.raw?.complete === true),
        sourceComplete: naturalEOF, aborted, settled, termination, decodeError, streamError, storageError, artifact,
        retainedMaxBytes: cap,
      });
    },
  };
}
