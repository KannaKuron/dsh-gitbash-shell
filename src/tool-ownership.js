import { resolveHostModule } from './bash-tool.js'
import { listedToolNames } from './tool-face.js'
let scopeModule = await resolveHostModule(undefined, '@deepseek-ai/dsh-scope')

export async function prepareToolOwnership(ctx) {
  const host = await resolveHostModule(ctx, '@deepseek-ai/dsh-scope')
  if (typeof host?.scopeChainOf === 'function') scopeModule = host
}

// The opaque parent identifies the actual mounted revision, even when two
// revisions share a preset id. A missing identity cannot prove a no-op.
export function presetScope(agent) {
  return scopeModule?.scopeParentOf?.(agent)
}

/** Inspect each owner's own view: a child's mask must not erase ownership.
 *
 * dsh 0.2.3-alpha.3 removed `schemas()`/`definitions()`; `getAll(scope)` is the
 * public root view on 0.2.3-alpha.4 and 0.3.0-rc.1, while 0.2.2-rc.5 answers
 * through `definitions(scope)`. The shared observer spans both. A PTC root
 * lists only run_code, so bindings stay invisible here — callers treat the
 * duplicate-registration error as the fallback signal.
 */
export function toolNameOccupied(registry, name, scope) {
  const global = listedToolNames(registry)
  if (global === undefined) throw new Error('tool ownership inspection unavailable')
  if (global.includes(name)) return true
  if (scope === undefined) return false
  if (typeof scopeModule?.scopeChainOf !== 'function') throw new Error('host scope ownership inspection unavailable')
  for (const owner of scopeModule.scopeChainOf(scope)) {
    const listed = listedToolNames(registry, owner)
    if (listed === undefined) throw new Error('tool ownership inspection unavailable')
    if (listed.includes(name)) return true
  }
  return false
}
