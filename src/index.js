// 只装配宿主服务；自有 bash 使用私有执行器，不替换根 PowerShell。
import { prepareToolOwnership } from './tool-ownership.js'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PRESET_IDS, rowBashPath, makeLiveReader, valueOf } from './row-config.js'
import { adoptSidebarShell, mountTerminalEditor, mountTerminalBundle, mountSidebar } from './terminal-integration.js'
export { Config, PRESET_IDS, rowBashPath, makeLiveReader, valueOf } from './row-config.js'
import { mountInlineTools } from './inline-tools.js'
import { mountDiagnostics } from './diagnostics.js'
import { debugLog, problemLog } from './log.js'
import { adoptGlobalPtcPatch, globalPtcReport } from './global-ptc.js'
import { resolveHostModule } from './bash-tool.js'
import { mountPlugin } from './cordis-mount.js'
import {
  bashResolutionReport,
  effectiveConfiguredBashPath, executorConfiguredBashPath, resolveGitBashCached,
} from './bash-path.js'
import { mountWebRoutes } from './web-routes.js'
import { MARKER_FILE, classify, hashTree } from './legacy-presets.js'
import {
  VARIANT_DEFAULT_SUCCESSORS, VARIANT_AVAILABILITY, probeHostExtras,
  registerVariant, migrateVariantDefault, runDeclarativeEra,
} from './preset-variants.js'
export { VARIANT_DEFAULT_SUCCESSORS, VARIANT_AVAILABILITY, probeHostExtras, minimalPtyBashPath } from './preset-variants.js'

export const name = 'dsh-gitbash-shell'
export const inject = ['agentPresets']

const TAG = '[gitbash-shell]'

// 多个预设可注册同一 inspect 提供者。仅兼容重复 ID，卸载时按对象身份释放。
const SHIM_FLAG = '__gitbashShellRegisterShim'

/** Wrap one inspect registry's `register` to tolerate duplicate registrations. */
export function installRegisterShim(reg) {
  const restore = () => {}
  if (!reg || typeof reg.register !== 'function' || !(reg.providers instanceof Map)) {
    return { installed: false, restore }
  }
  if (reg.register[SHIM_FLAG] === true) return { installed: false, restore }
  const original = reg.register
  try {
    const wrapped = function register(registration) {
      try {
        return original.call(this, registration)
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        if (!message.includes('is already registered')) throw error
        const manifest = registration && registration.manifest
        if (!manifest || typeof manifest.id !== 'string') throw error
        const stored = { ...registration, manifest }
        this.providers.set(manifest.id, stored)
        const self = this
        return () => {
          if (self.providers.get(manifest.id) === stored) self.providers.delete(manifest.id)
        }
      }
    }
    try { Object.defineProperty(wrapped, SHIM_FLAG, { value: true }) } catch { /* cosmetic */ }
    reg.register = wrapped
    return {
      installed: true,
      restore: () => {
        try { if (reg.register === wrapped) reg.register = original } catch { /* never block */ }
      },
    }
  } catch {
    return { installed: false, restore }
  }
}


export async function apply(ctx, config = {}) {
  const presetIds = Array.isArray(config.presets) && config.presets.length > 0 ? config.presets : PRESET_IDS

  // 服务可能晚于插件激活，必须等待注入，不能在启动时只读一次。
  try {
    ctx.inject(['cordisInspect'], (inspectCtx) => {
      const shim = installRegisterShim(inspectCtx.get('cordisInspect'))
      if (!shim.installed) return
      inspectCtx.effect(() => () => shim.restore(), 'dsh-gitbash-shell: inspect-registry shim')
      debugLog(`${TAG} inspect-registry compatibility shim active (multiple cordis-mode sessions supported)`)
    })
  } catch (error) {
    problemLog(`${TAG} inspect-registry shim wiring failed: ${error?.message ?? error}`)
  }

  const liveSettings = makeLiveReader(ctx, config)
  let readAgents

  // 每次重读：旧执行器显式路径优先，其次本行配置，均为空才自动探测。
  const readConfiguredBashPath = () => effectiveConfiguredBashPath(executorConfiguredBashPath(ctx), rowBashPath(config))
  const readBashResolution = () => resolveGitBashCached({ configured: readConfiguredBashPath() })
  // Windows 启动时旧行可能尚未挂载。仅空配置探测失败时短暂等待，显式路径失败不回退。
  let settledBashResolution = null
  const bashSettleWaiters = []
  const onBashSettled = (listener) => {
    if (settledBashResolution !== null) listener(settledBashResolution)
    else bashSettleWaiters.push(listener)
  }
  const settleBashResolution = (resolution) => {
    settledBashResolution = resolution
    for (const listener of bashSettleWaiters.splice(0)) {
      try { listener(resolution) } catch { /* a waiter never blocks settling */ }
    }
  }
  const printBashResolution = (phase, resolution) => {
    debugLog(TAG + ' bash resolution' + (phase === '' ? '' : ' (' + phase + ')') + ': '
      + bashResolutionReport(resolution).split('\n').join('\n' + TAG + ' '))
  }
  const bootBashResolution = readBashResolution()
  printBashResolution('boot', bootBashResolution)
  // Non-win32 hosts settle immediately: resolution failure there is the
  // designed state (nothing consumes the capability), so no poll.
  if (bootBashResolution.ok || bootBashResolution.configured !== '' || process.platform !== 'win32') {
    settleBashResolution(bootBashResolution)
  } else {
    let ticks = 0
    const timer = setInterval(() => {
      ticks += 1
      if (readConfiguredBashPath() === '' && ticks < 20) return // rows still mounting
      clearInterval(timer)
      const settled = readBashResolution()
      if (settled.ok || settled.configured !== '') printBashResolution('settled', settled)
      settleBashResolution(settled)
    }, 250)
    ctx.effect(() => () => clearInterval(timer), 'dsh-gitbash-shell: bash resolution settle poll')
  }
  if (process.platform === 'win32') mountWebRoutes(ctx, readConfiguredBashPath)

  mountTerminalEditor(ctx, liveSettings, readBashResolution)
  mountTerminalBundle(ctx, liveSettings, readBashResolution)

  // 禁用也要处理：等在途写入结束后，只撤销收据和指纹仍匹配的行。
  try {
    ctx.inject(['profileContext'], (ptcPatchCtx) => {
      const enabled = valueOf(config.globalPtcSdk) === true
      let patchPath
      let atomic
      const write = (lift) => {
        const update = () => adoptGlobalPtcPatch(
          {
            readFile: (file) => readFileSync(file, 'utf8'),
            writeFileAtomic: (file, data) => atomic.writeFileAtomic(file, data, { mode: 0o600 }),
            yaml: () => resolveHostModule(ctx, 'yaml'),
          },
          { patchPath, enabled: !lift, lift },
        )
        // Same lock target as the terminal adoption: one serialisation point
        // for every profile-patch writer in this plugin, including disposal.
        return atomic.withFileLock(join(dirname(patchPath), 'package.json'), update)
      }
      const run = async () => {
        patchPath = ptcPatchCtx.get('profileContext')?.patchPath
        if (typeof patchPath !== 'string' || patchPath.trim() === '') {
          problemLog(`${TAG} global PTC SDK: no profile patch path — nothing to write`)
          return
        }
        atomic = await resolveHostModule(ctx, '@deepseek-ai/dsh-atomic-write')
        if (typeof atomic?.withFileLock !== 'function' || typeof atomic?.writeFileAtomic !== 'function') {
          throw new Error('current host atomic profile-edit capability unavailable')
        }
        const result = await write(!enabled)
        debugLog(`${TAG} ${globalPtcReport(result)}`)
      }
      const pending = run().catch((error) => problemLog(`${TAG} global PTC SDK wiring failed: ${error?.message ?? error}`))
      ptcPatchCtx.effect(() => async () => {
        await pending
        if (!enabled || !patchPath || !atomic) return
        try {
          const result = await write(true)
          debugLog(`${TAG} disable/uninstall: ${globalPtcReport(result)}`)
        } catch (error) {
          // Disposal must not fail the host shutdown. The log names the manual
          // follow-up because the patch is persistent by design.
          problemLog(`${TAG} global PTC SDK disable/uninstall lift failed: ${error?.message ?? error}; review the two executor rows in ${patchPath}`)
        }
      }, 'dsh-gitbash-shell: global PTC SDK restore')
    })
  } catch (error) {
    problemLog(`${TAG} global PTC SDK wiring failed: ${error?.message ?? error}`)
  }

  mountSidebar(ctx, liveSettings, onBashSettled)

  // 只在 agent 内补位；极简模式仍用持久终端。
  if (process.platform === 'win32') {
    await prepareToolOwnership(ctx)
    try {
      readAgents = mountInlineTools(ctx, {
        tools: (c) => { try { return c.get('tools') } catch { return undefined } },
        agents: (c) => { try { return c.get('agents') } catch { return undefined } },
        createScope: (agentCtx) => {
          let childCtx
          const fiber = mountPlugin(agentCtx, (c) => { childCtx = c })
          return {
            // plugin 异步激活，等待 fiber 后才能通过 getter 读取 childCtx。
            fiber,
            get ctx() { return childCtx },
            dispose: async () => { try { await fiber?.dispose?.() } catch { /* already gone */ } },
          }
        },
        pwshEnabled: () => liveSettings.pwshTool() === true,
        experimentalEnabled: () => liveSettings.experimentalNative(),
        log: (m) => debugLog(TAG + ' ' + m),
        warn: (m) => problemLog(TAG + ' ' + m),
      })
      debugLog(TAG + ' inline tool patch armed (own bash tool over a private Git Bash executor; official pwsh executor untouched)')
    } catch (error) {
      problemLog(TAG + ' inline tool patch wiring failed: ' + (error?.message ?? error))
    }
  }

  mountDiagnostics(ctx, { readBashResolution, readAgents: () => readAgents?.() })

  // 仅迁移部署默认值。已绑定的会话保留原预设 ID。
  try {
    ctx.inject(['settings'], () => {
      // Boot migration is detached: registry.list() may await the Loader boot.
      void migrateVariantDefault(ctx, () => liveSettings.variantPresets())
    })
  } catch (error) {
    problemLog(TAG + ' default-preset migration wiring failed: ' + (error?.message ?? error))
  }

  try {
    await runDeclarativeEra(ctx, presetIds, readBashResolution, () => liveSettings.variantPresets())
  } catch (error) {
    problemLog(TAG + ' declarative registration failed: ' + (error && error.message ? error.message : error))
  }
}
// Test surface: pure helpers, no Cordis context required.
export const _internal = { PRESET_IDS, VARIANT_DEFAULT_SUCCESSORS, VARIANT_AVAILABILITY, adoptSidebarShell, MARKER_FILE, classify, hashTree, installRegisterShim, probeHostExtras, registerVariant }
