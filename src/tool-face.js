/**
 * dsh-gitbash-shell/tool-face — read the tools a scope can see, across host
 * generations.
 *
 * dsh 0.2.3-alpha.3 replaced the private `selectExecutor()/definitions()`
 * projection with the public root view `getAll(scope)`; dsh 0.3.0-rc.1 keeps
 * it. The plugin's compatibility floor is 0.2.2-rc.1, whose ToolsService has
 * `definitions(scope)` / `schemas(scope)` but NO `getAll` (that generation
 * still had the executor indirection). Native roots list visible tools. PTC
 * roots expose only `run_code` via getAll, whereas legacy definitions lists
 * SDK bindings and the selected executor projects them for the model.
 *
 * Every observation site goes through this one helper so the two host
 * generations can never disagree about what a scope's tool face is. Unknown
 * registries return `undefined` ("cannot observe"), never `[]` — callers must
 * distinguish "no tools" from "no inspection API".
 *
 * @module dsh-gitbash-shell/tool-face
 */

/**
 * List the definitions visible to `scope`.
 * @param {object|undefined} registry - the host ToolsService.
 * @param {object} [scope] - agent / scope to read the restricted face for.
 * @returns {object[]|undefined} the definitions, or undefined when the host
 *   offers no observation API.
 */
export function listedTools(registry, scope, { definitionsOnly = false } = {}) {
  if (registry === null || typeof registry !== 'object') return undefined
  // Schema projection can call description getters, which in turn read the
  // registry. Those readers must never fall back to schemas, even on a throw.
  for (const method of definitionsOnly ? ['getAll', 'definitions'] : ['getAll', 'definitions', 'schemas']) {
    if (typeof registry[method] !== 'function') continue
    try {
      const listed = registry[method](scope)
      if (Array.isArray(listed)) return listed
    } catch {
      // A throwing view is "cannot observe"; try the next generation's API.
    }
  }
  return undefined
}

/**
 * The names of the tools visible to `scope`.
 * @param {object|undefined} registry - the host ToolsService.
 * @param {object} [scope] - agent / scope to read the restricted face for.
 * @returns {string[]|undefined} the names, or undefined when unobservable.
 */
export function listedToolNames(registry, scope, options) {
  const listed = listedTools(registry, scope, options)
  if (listed === undefined) return undefined
  return listed.map(tool => tool?.name).filter(name => typeof name === 'string')
}
