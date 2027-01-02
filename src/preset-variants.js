import { dirname, join } from 'node:path'

import { minimalPluginsFor, pluginsFor, presetMetaFor } from './compositions.js'
import { PRESET_IDS } from './row-config.js'
import { cleanupLegacyTrees } from './legacy-presets.js'
import { debugLog, problemLog } from './log.js'

const TAG = '[gitbash-shell]'

// 只迁移部署默认值；已绑定预设的会话受 agent-preset/locked 保护，不能替换 ID。
export const VARIANT_DEFAULT_SUCCESSORS = Object.freeze({
  'standard-gitbash': 'standard',
  'minimal-gitbash': 'minimal',
  'code-gitbash': 'ptc',
  'cordis-gitbash': 'standard',
})

// 老会话仍需按 ID 解析隐藏项；仅在支持 availability 的宿主上写入。
export const VARIANT_AVAILABILITY = Object.freeze({
  'standard-gitbash': 'legacy',
  'minimal-gitbash': 'hidden',
  'cordis-gitbash': 'hidden',
})

/** Resolve the Creation-skills dir beside @deepseek-ai/dsh-agent-preset. */
async function resolveSkillsDir() {
  try {
    const { createRequire } = await import('node:module')
    const here = createRequire(import.meta.url)
    const pkg = here.resolve('@deepseek-ai/dsh-agent-preset/package.json')
    return join(dirname(pkg), 'skills')
  } catch {
    return undefined
  }
}

/**
 * 可选包缺失会使整个预设挂载失败，故按宿主解析基准探测。
 * toolCua 区分两代布局；profileContext 查服务而非包。
 * @param {object} ctx 宿主上下文
 * @param {Function} [resolve] 测试用包探测函数
 * @returns {Promise<{timeContext: boolean, toolSchedule: boolean,
 *   pluginMarket: boolean, compaction: boolean, office: boolean,
 *   progressUpdates: boolean, profileContext: boolean, toolCua: boolean}>}
 */
export async function probeHostExtras(ctx, resolve) {
  let ok = resolve
  if (ok === undefined) {
    try {
      const { createRequire } = await import('node:module')
      const req = createRequire(ctx?.baseUrl ?? import.meta.url)
      ok = (specifier) => {
        try { req.resolve(specifier); return true } catch { return false }
      }
    } catch {
      ok = () => false
    }
  }
  const [timeContext, toolSchedule, pluginMarket, compaction, office, progressUpdates, toolCua] = await Promise.all([
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-time-context')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-schedule')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-plugin-market/tools')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-compaction-basic')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-document')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-progress-updates')).then(Boolean),
    Promise.resolve(safeProbe(ok, '@deepseek-ai/dsh-tool-cua')).then(Boolean),
  ])
  let profileContext = false
  try {
    profileContext = ctx?.get?.('profileContext') !== undefined
  } catch {
    profileContext = false
  }
  return { timeContext, toolSchedule, pluginMarket, compaction, office, progressUpdates, profileContext, toolCua }
}

// 单项探测异常视为不可用，不中断启动。
function safeProbe(ok, specifier) {
  try {
    return ok(specifier)
  } catch {
    return false
  }
}

/**
 * 每次注册极简终端时重新解析；失败保留可见的启动错误，绝不换壳。
 * @param {() => object} [readResolution] 与执行器共用的路径读取器
 * @returns {string|undefined} 已验证的 Git Bash 路径
 */
export function minimalPtyBashPath(readResolution) {
  try {
    const resolution = readResolution()
    return resolution && resolution.ok && resolution.path ? resolution.path : undefined
  } catch {
    return undefined
  }
}

// 关闭变体时先确认后继在册，再写入并回读；迁移失败不得提前撤销注册。
export async function migrateVariantDefault(ctx, readVariants) {
  if (readVariants() === true) return true
  const readDefault = () => { try { return ctx.agentPresets.defaultId } catch { return undefined } }
  const current = readDefault()
  if (typeof current !== 'string' || !PRESET_IDS.includes(current)) return true
  const target = VARIANT_DEFAULT_SUCCESSORS[current]
  try {
    const settings = ctx.get('settings')
    if (!settings || typeof settings.update !== 'function') return false
    const roster = await ctx.agentPresets.list()
    if (!Array.isArray(roster) || !roster.some((row) => row && row.id === target)) {
      problemLog(TAG + ' default-preset migration stood down: successor "' + target + '" is not registered. Set an OFFICIAL default or turn variantPresets on.')
      return false
    }
    // A roster read is asynchronous: never overwrite a newer user selection.
    if (readVariants() === true || readDefault() !== current) return true
    await settings.update('agent-preset-registry', { selectedDefault: target })
    const after = readDefault()
    // 0.4.1: defaultId falls back to an offered preset when the saved target is
    // a legacy preset and the Legacy switch is off; the settings row is the
    // authoritative read-back in that case.
    let stuck = after !== target
    if (stuck && typeof settings.describe === 'function') {
      try {
        const row = settings.describe().find((entry) => entry && entry.ns === 'agent-preset-registry')
        if (row && row.value && row.value.selectedDefault === target) stuck = false
      } catch { /* keep the primary read-back verdict */ }
    }
    if (stuck) {
      problemLog(TAG + ' default-preset migration did not stick (read back "' + after + '"). Set an OFFICIAL default or turn variantPresets on.')
      return false
    }
    debugLog(TAG + ' deployment default migrated: "' + current + '" -> "' + target
      + '" (variantPresets is off). Pinned sessions are unchanged; agent-preset/locked still requires a NEW session.')
    return true
  } catch (error) {
    problemLog(TAG + ' default-preset migration failed: ' + (error?.message ?? error)
      + '. Set an OFFICIAL default or turn variantPresets on; variants were not retired.')
    return false
  }
}

export async function registerVariant(ctx, presetId, { skillsDir, hostExtras = {}, readBashResolution }) {
  const meta = presetMetaFor(presetId, hostExtras)
  if (!meta) return undefined
  const plugins = meta.kind === 'minimal'
    ? minimalPluginsFor({ bashPath: minimalPtyBashPath(readBashResolution), hostExtras })
    : pluginsFor({ kind: meta.kind, skillsDir, hostExtras })
  const definition = {
    id: presetId,
    name: meta.name,
    description: meta.description,
    order: meta.order,
    plugins,
  }
  // `availability` exists from 0.4.1 on; the tool-cua package is this
  // generation's marker, so older registries never receive the unknown key.
  if (hostExtras.toolCua === true) {
    const availability = VARIANT_AVAILABILITY[presetId]
    if (availability !== undefined) definition.availability = availability
  }
  return ctx.agentPresets.register(definition)
}

// 开关变化时先退役再注册；等待首次协调完成，后续变更串行处理。
export async function runDeclarativeEra(ctx, presetIds, readBashResolution, readVariants) {
  cleanupLegacyTrees(presetIds)
  const skillsDir = await resolveSkillsDir()
  // Optional official rows (time-context / tool-schedule / plugin-market /
  // minimal compaction) probe once per boot and ride every (re-)registration
  // below — the profile's package set cannot change under a running host.
  const hostExtras = await probeHostExtras(ctx)
  /** presetId -> unregister, i.e. exactly what is live right now. */
  const live = new Map()
  let serial = Promise.resolve()
  let closed = false
  ctx.effect(() => async () => {
    closed = true
    await serial
    const failures = []
    for (const [presetId, off] of [...live]) {
      live.delete(presetId)
      try { await off() } catch (error) { failures.push(error) }
    }
    if (failures.length) throw new AggregateError(failures, 'Git Bash preset cleanup failed')
  }, 'dsh-gitbash-shell: declarative preset registrations')

  // v0.35.0: the variant roster is opt-in (`variantPresets`, default OFF).
  // OFF means an EMPTY desired set — the cleanup above still runs, so a
  // legacy materialized tree never survives just because the switch is off.
  const desired = () => (readVariants && readVariants() === true ? presetIds : [])

  const reconcile = () => {
    if (closed) return serial
    serial = serial.then(async () => {
      if (closed) return
      const want = desired()
      // Dynamic OFF repairs the deployment default BEFORE retiring its id.
      // Keep registrations if the official migration cannot be verified.
      if (live.size > 0 && readVariants() !== true
        && !await migrateVariantDefault(ctx, readVariants)) return
      if (closed) return
      for (const [presetId, off] of [...live]) {
        if (want.includes(presetId)) continue
        live.delete(presetId)
        try {
          await off()
          debugLog(TAG + " preset '" + presetId + "' retired")
        } catch (error) {
          live.set(presetId, off)
          problemLog(TAG + " preset '" + presetId + "' retirement failed: " + (error && error.message ? error.message : error))
          return
        }
      }
      for (const presetId of want) {
        if (closed) break
        if (live.has(presetId)) continue
        try {
          const unregister = await registerVariant(ctx, presetId, { skillsDir, hostExtras, readBashResolution })
          if (unregister) {
            if (closed) { await unregister(); break }
            live.set(presetId, unregister)
            debugLog(TAG + " preset '" + presetId + "' registered declaratively")
          }
        } catch (error) {
          problemLog(TAG + " preset '" + presetId + "' registration failed: " + (error && error.message ? error.message : error))
        }
      }
    }).catch((error) => {
      problemLog(TAG + ' preset reconcile failed: ' + (error && error.message ? error.message : error))
    })
    return serial
  }

  await reconcile()
  if (closed) return
  debugLog(TAG + ' registered ' + live.size + ' preset(s) declaratively (' + [...live.keys()].join(', ') + ')'
    + (live.size === 0 ? ' — variantPresets is off: the official presets carry Git Bash through the inline tool patch (see the CHANGELOG)'
      : '')
    + (hostExtras.timeContext || hostExtras.toolSchedule || hostExtras.pluginMarket || hostExtras.compaction
      || hostExtras.progressUpdates || hostExtras.toolCua
    ? ' [host rows: ' + [
        hostExtras.timeContext ? 'time-context' : '',
        hostExtras.toolSchedule ? 'tool-schedule' : '',
        hostExtras.pluginMarket ? 'plugin-market' : '',
        hostExtras.compaction ? 'minimal compaction' : '',
        hostExtras.progressUpdates ? 'progress-updates' : '',
        hostExtras.toolCua ? 'tool-cua' : '',
      ].filter(Boolean).join(' + ') + ']'
    : ''))

  // The switches themselves: a volatile Config edit on this row lands as a
  // loader/volatile-update event on this fiber (v0.35.0 adds variantPresets).
  try {
    ctx.on('loader/volatile-update', (paths) => {
      try {
        if (!Array.isArray(paths) || !paths.some((path) => Array.isArray(path)
          && path[0] === 'variantPresets')) return
        void reconcile()
      } catch (error) {
        problemLog(TAG + ' variant switch handling failed: ' + (error && error.message ? error.message : error))
      }
    })
  } catch (error) {
    problemLog(TAG + ' variant switch wiring failed: ' + (error && error.message ? error.message : error))
  }

  // If settings appears after an OFF transition failed closed, retry it.
  ctx.inject(['settings'], () => { void reconcile() })
}
