import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { performance, monitorEventLoopDelay } from 'node:perf_hooks'
import { mkdtempSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import { LocalSubprocessRuntime } from '@deepseek-ai/dsh-subprocess-local'
import { OutputCollector } from '@deepseek-ai/dsh-subprocess-local/output'

// DSH_NATIVE_OUTPUT_MODULE may point at a baseline adapter file URL for an
// apples-to-apples before/after run. Ordinary runs measure the current source.
const adapterModule = process.env.DSH_NATIVE_OUTPUT_MODULE
  ? new URL(process.env.DSH_NATIVE_OUTPUT_MODULE)
  : new URL('../src/native-output.js', import.meta.url)
const { createNativeOutputAdapter } = await import(adapterModule)
const adapterLabel = process.env.DSH_BENCH_LABEL || 'current'

const directory = mkdtempSync(path.join(tmpdir(), 'dsh-v0601-real-output-bench-'))
const chunk = Buffer.alloc(32 * 1024, 65)
const original = { openSync: fs.openSync, writeSync: fs.writeSync, closeSync: fs.closeSync }

async function run(runtime, background, { iterations = 30, slowWriteMs = 0 } = {}) {
  let filesCreated = 0, syncFileOperations = 0, syncWrittenBytes = 0, syncIoMs = 0, worstSingleSyncIoMs = 0
  const tracked = new Set()
  fs.openSync = function (filename, ...args) {
    const fd = original.openSync.call(fs, filename, ...args)
    if (String(filename).startsWith(directory) && path.basename(String(filename)).startsWith('native-')) {
      tracked.add(fd)
      filesCreated++
      syncFileOperations++
    }
    return fd
  }
  fs.writeSync = function (fd, ...args) {
    if (!tracked.has(fd)) return original.writeSync.call(fs, fd, ...args)
    const start = performance.now()
    if (slowWriteMs > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, slowWriteMs)
    try {
      const written = original.writeSync.call(fs, fd, ...args)
      const elapsed = performance.now() - start
      syncIoMs += elapsed
      worstSingleSyncIoMs = Math.max(worstSingleSyncIoMs, elapsed)
      syncFileOperations++
      syncWrittenBytes += written
      return written
    } catch (error) {
      const elapsed = performance.now() - start
      syncIoMs += elapsed
      worstSingleSyncIoMs = Math.max(worstSingleSyncIoMs, elapsed)
      syncFileOperations++
      throw error
    }
  }
  fs.closeSync = function (fd, ...args) {
    const isArtifact = tracked.has(fd)
    const start = isArtifact ? performance.now() : 0
    try { return original.closeSync.call(fs, fd, ...args) }
    finally {
      if (isArtifact) {
        const elapsed = performance.now() - start
        syncIoMs += elapsed
        worstSingleSyncIoMs = Math.max(worstSingleSyncIoMs, elapsed)
        syncFileOperations++
        tracked.delete(fd)
      }
    }
  }
  const store = { begin(limit) { return { limit, directory: () => directory, settle() {} } } }
  const adapter = createNativeOutputAdapter(runtime, {
    OutputCollector, artifactStore: store, artifactPolicyValidated: true,
    delivery: { background }, maxTotalBytes: 16 * 1024 * 1024,
    maxSpillBytes: 8 * 1024 * 1024,
  })
  const eventLoop = monitorEventLoopDelay({ resolution: 1 })
  eventLoop.enable()
  let maxHeartbeatGapMs = 0, lastHeartbeat = performance.now()
  const heartbeat = setInterval(() => {
    const now = performance.now()
    maxHeartbeatGapMs = Math.max(maxHeartbeatGapMs, now - lastHeartbeat)
    lastHeartbeat = now
  }, 1)
  const start = performance.now()
  try {
    for (let i = 0; i < iterations; i++) {
      const code = `process.stdout.write(Buffer.alloc(${chunk.length},65));process.stderr.write(Buffer.alloc(${chunk.length},66))`
      const handle = adapter.spawn({ argv: [process.execPath, '-e', code], cwd: directory, graceMs: 100,
        stdio: {
          stdin: 'ignore',
          stdout: { maxBytes: 64_000, spill: { maxBytes: 8 * 1024 * 1024 } },
          stderr: { maxBytes: 64_000, spill: { maxBytes: 8 * 1024 * 1024 } },
        },
      })
      const outcome = await handle.done
      if (outcome.exitCode !== 0) throw new Error(`controlled child exited ${outcome.exitCode}`)
      const facts = handle.outputFacts()
      if (background) {
        for (const name of ['stdout', 'stderr']) {
          const artifact = facts[name].artifact
          if (!artifact.raw?.complete || !artifact.decoded?.complete) throw new Error(`incomplete ${name} output artifact`)
        }
      } else if (facts.stdout.artifact.raw || facts.stdout.artifact.decoded || facts.stderr.artifact.raw || facts.stderr.artifact.decoded) {
        throw new Error('short foreground output unexpectedly created artifacts')
      }
    }
  } finally {
    clearInterval(heartbeat)
    eventLoop.disable()
    fs.openSync = original.openSync
    fs.writeSync = original.writeSync
    fs.closeSync = original.closeSync
  }
  return {
    adapter: adapterLabel, background, slowWriteMs, iterations, outputBytesPerJob: chunk.length * 2,
    elapsedMs: Math.round((performance.now() - start) * 100) / 100,
    filesCreated, syncFileOperations, syncWrittenBytes,
    syncIoMs: Math.round(syncIoMs * 100) / 100,
    worstSingleSyncIoMs: Math.round(worstSingleSyncIoMs * 1000) / 1000,
    eventLoopP99Ms: Math.round(eventLoop.percentile(99) / 1e6 * 1000) / 1000,
    maxHeartbeatGapMs: Math.round(maxHeartbeatGapMs * 1000) / 1000,
  }
}

const root = new Context()
const fiber = root.plugin(LocalSubprocessRuntime)
try {
  await fiber
  const runtime = root.get('subprocess')
  runtime.internals.spillDir = directory
  console.log(JSON.stringify(await run(runtime, false)))
  console.log(JSON.stringify(await run(runtime, true)))
  console.log(JSON.stringify(await run(runtime, true, { slowWriteMs: 5 })))
} finally {
  await fiber.dispose()
  fs.rmSync(directory, { recursive: true, force: true })
}
