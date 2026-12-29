/**
 * Mount a child plugin on a Cordis context across host generations.
 * dsh 0.4.1 deprecates ctx.plugin() in favour of ctx.use(); older hosts only
 * provide plugin(). Both return the mounted fiber.
 * @param {object} ctx - owning context or scope.
 * @param {any} plugin - plugin class, module or callback.
 * @returns {any} the mounted fiber.
 */
export function mountPlugin(ctx, plugin) {
  let use
  try { use = ctx?.use } catch { use = undefined }
  return typeof use === 'function' ? use.call(ctx, plugin) : ctx.plugin(plugin)
}

/** Whether this context exposes either mounting API; never probes undeclared services by bare access. */
export function canMountPlugin(ctx) {
  if (typeof ctx?.plugin === 'function') return true
  try { return typeof ctx.use === 'function' } catch { return false }
}
