import { toolNameOccupied } from './tool-ownership.js'
import { registerForMount } from './agent-mount.js'
/** Live registration for agent-owned companions; restrict() accepts global names only. */
export function registerExperimentalTool(ctx, definition, enabled, { scope, log = () => {}, warn = log, watchKeys = ['experimentalNative'], onRegistrationChange, mountSignal, registrationSlot } = {}) {
  const watched = Array.isArray(watchKeys) ? watchKeys : ['experimentalNative']
  let unregister
  let closed = false
  const report = active => {
    try { onRegistrationChange?.(active) } catch { /* diagnostics cannot affect the registry */ }
  }
  const refresh = () => {
    if (closed || mountSignal?.aborted) return
    unregister?.()
    unregister = undefined
    report(false)
    if (enabled?.() === false) {
      registrationSlot?.dispose()
      return
    }
    const candidate = definition()
    if (registrationSlot?.waiting) {
      unregister = registrationSlot.install(candidate)
      report(true)
      return
    }
    // Global and ancestor registrations remain owned even when hidden here.
    let occupied
    try {
      occupied = toolNameOccupied(ctx.tools, candidate.name, scope)
    } catch (error) {
      warn(`${candidate.name} registration skipped: ${error?.message ?? error}`)
      return
    }
    if (occupied) {
      warn(`${candidate.name} registration skipped: an existing tool owns this name`)
      return
    }
    try {
      const guarded = mountSignal ? { ...candidate, async execute(...args) {
        mountSignal.throwIfAborted()
        return candidate.execute(...args)
      } } : candidate
      unregister = registerForMount(ctx.tools, guarded, mountSignal, warn)
    } catch (error) {
      // A registration conflict must not abort a volatile update or prevent
      // another companion's refresh. Other failures remain explicit in logs.
      warn(`${candidate.name} registration failed: ${error?.message ?? error}`)
      return
    }
    report(true)
    log(`${candidate.name} registered in the agent-owned scope`)
  }
  ctx.effect(() => () => { closed = true; unregister?.(); unregister = undefined; report(false) })
  ctx.on('loader/volatile-update', paths => {
    if (Array.isArray(paths) && paths.some(path => Array.isArray(path) && watched.includes(path[0]))) refresh()
  })
  refresh()
  return refresh
}
