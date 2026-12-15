import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'

const MiB = 1024 * 1024
const HOUR = 3600_000
const MAX_DIRECTORIES = 4096

export function storageSettings({ quotaMiB = 256, retentionHours = 24, saveAll } = {}) {
  // A malformed explicit quota must never grant more disk space.
  const valid = Number.isSafeInteger(quotaMiB) && quotaMiB >= 0 && quotaMiB <= 4096
  return {
    quotaBytes: valid ? quotaMiB * MiB : 0,
    retentionHours: Number.isSafeInteger(retentionHours) && retentionHours >= 1 && retentionHours <= 8760 ? retentionHours : 24,
    saveAll: saveAll === true,
  }
}

function createDirectory() {
  const parent = tmpdir()
  if (!isAbsolute(parent)) throw new Error('No absolute native output temporary root')
  return mkdtempSync(join(parent, 'dsh-gitbash-native-'))
}

/** One ledger per plugin activation. No enumeration or adoption of old trees.
 * Each operation holds its full allowance until BOTH the writer and provider
 * have settled. A Jobs read, agent disposal or expiry is not a release from
 * every SDK/transcript reader: published directories stay pinned indefinitely.
 * The private directory keys are never included in diagnostic snapshots.
 */
export function createArtifactStore(readSettings, { now = Date.now, create = createDirectory } = {}) {
  const pinned = new Map()
  let active = 0, reservedBytes = 0, storedBytes = 0, limited = 0
  function begin(requestedBytes) {
    if (!Number.isSafeInteger(requestedBytes) || requestedBytes < 0) throw new TypeError('Invalid native output reservation')
    const { quotaBytes, saveAll } = storageSettings(readSettings())
    // No await between reading the balance and reserving it. Lowering the
    // quota stops new reservations without invalidating an existing writer.
    const free = Math.max(0, quotaBytes - storedBytes - reservedBytes)
    const limit = active + pinned.size >= MAX_DIRECTORIES ? 0 : Math.min(requestedBytes, free)
    reservedBytes += limit
    active++
    let directory, closed = false
    return {
      limit, saveAll,
      directory() {
        if (closed || !limit) throw new Error('No active native output reservation')
        if (directory === undefined) {
          const fresh = create()
          if (!isAbsolute(fresh) || pinned.has(fresh)) throw new Error('Invalid native output owner')
          directory = fresh
        }
        return directory
      },
      settle(bytes, capped) {
        if (closed) return
        closed = true
        active--
        reservedBytes -= limit
        if (capped && limit < requestedBytes) limited++
        if (directory !== undefined) {
          // Even a write/close failure can leave partial bytes or an empty
          // directory. Pin the record. Never refund an ambiguous byte count.
          const size = Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= limit ? bytes : limit
          storedBytes += size
          pinned.set(directory, { size, finished: now() })
        }
      },
    }
  }
  function preview() {
    const { quotaBytes, retentionHours } = storageSettings(readSettings())
    const cutoff = now() - retentionHours * HOUR
    let expired = 0
    for (const entry of pinned.values()) if (entry.finished <= cutoff) expired++
    return { active, reservedBytes, storedBytes, quotaBytes, retentionHours, protected: pinned.size,
      expired, reclaimableBytes: 0, limited }
  }
  return { begin, preview }
}
