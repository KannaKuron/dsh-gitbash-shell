// Cordis can finish disposing nested fibers on a later microtask, after the
// next tool capture. Withdraw only the exact registration owned by this mount.
export function registerForMount(tools, definition, signal, warn) {
  if (!signal) return tools.register(definition)
  if (signal.aborted) return () => {}
  let unregister = tools.register(definition)
  const release = () => {
    signal.removeEventListener('abort', release)
    const dispose = unregister
    unregister = undefined
    // Exceptions escaping an AbortSignal listener become uncaught exceptions
    // in Node. The owner still joins the surrounding fiber's cleanup.
    try { dispose?.() } catch (error) { warn?.(`${definition.name} withdrawal failed: ${error?.message ?? error}`) }
  }
  if (signal.aborted) release()
  else signal.addEventListener('abort', release, { once: true })
  return release
}

/** One agent's mount lifetime. The shared executor belongs to the plugin. */
export class AgentMount {
  controller = new AbortController()
  slots = Object.create(null)
  mountFailed = false
  nativeFailed = false
  hidePwsh = false
  #retry

  get phase() {
    if (this.controller.signal.aborted) return 'disposed'
    if (this.pending) return 'mounting'
    if (this.mountFailed) return 'failed'
    if (this.scope) return 'ready'
    return this.#retry ? 'waiting' : 'idle'
  }

  // A superseding observation takes responsibility for resolving the original
  // created promise, including any new async mount. Don't resolve on detach.
  detachRetry() {
    const retry = this.#retry
    if (retry) clearTimeout(retry.timer)
    this.#retry = undefined
    return retry
  }

  waitForFace(observe) {
    const retry = Promise.withResolvers()
    this.#retry = retry
    retry.timer = setTimeout(async () => {
      if (this.#retry !== retry) return
      this.detachRetry()
      try { await observe() } catch { /* creation must survive a broken registry */ }
      finally { retry.resolve() }
    }, 250)
    retry.timer.unref?.()
    return retry.promise
  }

  follow(retry, result) {
    if (!retry) return result
    return Promise.resolve(result).catch(() => {}).finally(retry.resolve)
  }

  releaseMasks(warn) {
    this.hidePwsh = false
    for (const key of ['denyPwsh', 'denyOpsShell']) {
      const release = this[key]
      this[key] = undefined
      try { release?.() } catch (error) { warn(`failed to release ${key}: ${error?.message ?? error}`) }
    }
  }

  releaseSlots() {
    for (const slot of Object.values(this.slots)) slot.dispose()
    this.slots = Object.create(null)
  }

  async dispose(warn) {
    this.detachRetry()?.resolve()
    this.controller.abort(new Error('inline bash agent disposed'))
    this.releaseSlots()
    this.native?.dispose()
    this.native = undefined
    this.releaseMasks(warn)
    // Claim before awaiting. A cancelled mount's finally may run immediately.
    const scope = this.scope
    this.scope = undefined
    // Preset selection is a synchronous broadcast. Start releasing registrations
    // before the host can capture the next step, then join asynchronous cleanup.
    const release = async () => scope?.dispose()
    const results = await Promise.allSettled([this.pending, release()])
    for (const result of results) if (result.status === 'rejected') warn(`agent cleanup failed: ${result.reason}`)
  }
}
