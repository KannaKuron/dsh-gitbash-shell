/**
 * dsh-gitbash-shell/tool-face — read visible tools and remote bindings.
 *
 * Supported hosts are dsh >=0.4.0-rc.2, where `ToolsService` exposes
 * `getAll(scope)` and remote execution binds `exec.host`. Native roots list
 * visible tools; PTC roots list only `run_code` via `getAll` while program
 * bindings stay in the PTC registry (observeToolFace reads the preset
 * inventory for those).
 *
 * Unknown/unobservable registries return `undefined` (never `[]`) so callers
 * distinguish "cannot inspect" from "no tools".
 */

function methodOf(registry, key) {
  try {
    const method = registry?.[key]
    return typeof method === 'function' ? method : undefined
  } catch { return undefined }
}

/** A program entry proves neither the SDK transport nor the need for Bash. */
export function hasProgramEntry(names) {
  return names.includes('run_code') || names.includes('code_run')
}

/** Remote execution surface bound to this call (`exec.host`), if any. */
export function remoteBinding(exec) {
  return exec?.host !== undefined ? exec.host : undefined
}

/** Definitions visible to `scope` through the host's public getAll() view. */
export function listedTools(registry, scope) {
  const getAll = methodOf(registry, 'getAll')
  if (!getAll) return undefined
  try {
    const listed = getAll.call(registry, scope)
    return Array.isArray(listed) ? listed : undefined
  } catch { return undefined }
}

/** Names of the tools visible to `scope`. */
export function listedToolNames(registry, scope) {
  const listed = listedTools(registry, scope)
  if (listed === undefined) return undefined
  return listed.map(tool => tool?.name).filter(name => typeof name === 'string')
}
