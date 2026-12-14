import { programLanguageFor, runCodeHintFor } from './path-dialect.js'
import { listedTools, usesBindingView } from './tool-face.js'

/**
 * The routing addendum appended to the `bash` tool's description in the owned tool definition. TWO variants (v0.37.0, user decision):
 * the pwsh tool is hidden by default, and a routing sentence that names a tool
 * the agent cannot see only teaches the model to call a hidden name. The ON
 * variant names `pwsh` (the REAL PowerShell tool, real again since route B —
 * the official executor stays in place); the OFF variant states bash-only
 * routing. Both hold regardless of the path dialect a delegate sees.
 */
const shell = 'Prefer this bash tool for shell syntax, scripts, pipelines, redirection and POSIX utilities. Fix syntax in Bash.'
export const GITBASH_ROUTE_ADDENDUM = shell + ' Use pwsh only for PowerShell cmdlets, registry, services or WMI. Never embed `pwsh -Command` in Bash.'

/** The bash-only routing variant, used while the pwsh switch is off (the default). */
export const GITBASH_ROUTE_ADDENDUM_NO_PWSH = shell + ' Do not embed another interpreter as a workaround.'

/**
 * The dialect addendum (MSYS facts) — appended ONLY while this plugin's path
 * dialect is on for the assembling agent, because it describes the /c/ world
 * the dialect creates.
 */
export const GITBASH_MSYS_ADDENDUM = 'Local Git Bash uses MSYS drive roots (/c/Users/...).'

const ROUTING_START = '\n[gitbash tool routing]\n'
const ROUTING_END = '\n[/gitbash tool routing]'
const ROUTING_SAFETY = 'A policy/access denial is a stop condition. Never switch tools, shells or permissions to bypass it. After output errors keep exit facts and never blindly repeat a side-effecting command.'
const remote = 'Use guest-native paths for remote targets.'
export const nativeChoice = 'exact literal argv (/all or /c) or known per-stream encodings (raw for unknown/mixed bytes)'
export const pathChoice = 'a complete caller-declared MSYS filesystem path for Node fs/path, especially a runtime-built value; read result.native_path'
export const PTC_ROUTING = `Inside run_code, call only bindings actually offered by the SDK via await tools.<name>(...). Follow each binding's own description. Shell, typed native execution and path conversion are different operations. Never convert routes, search text or source. If a needed binding is absent, report the missing capability. ${remote} ${ROUTING_SAFETY}`

/** A root exposing run_code alone gives no evidence about individual SDK bindings. */
export function programRoutingFor(tools, { msys = false, legacy = false } = {}, language) {
  if (!Array.isArray(tools) || !tools.some(tool => tool?.name === 'run_code')) return ''
  return PTC_ROUTING + (msys ? runCodeHintFor(tools, legacy, language) : '')
}

// The program transport and the path policy apply independently of which
// plugin supplied bash. Bind this section once for the lifetime of the plugin.
export function mountProgramRouting(ctx, options) {
  const name = 'gitbash-shell:program-routing'
  const render = (context, sdk) => {
    const agent = context.agent ?? context.scope
    if (!agent || (context.scope && context.scope !== agent)) return ''
    const step = context.toolStep
    const tools = sdk ? [{ name: 'run_code' }] : step
      ? (step.agent === agent ? step.declarations : undefined)
      : listedTools(ctx.tools, agent, { definitionsOnly: true })
    return programRoutingFor(tools, options(agent), programLanguageFor(ctx, agent))
  }
  const legacy = usesBindingView(ctx.tools)
  ctx.systemPrompt.section({ name, order: ctx.systemPrompt.getSectionOrder('TOOL_BASH'),
    text: context => legacy ? '' : render(context, false) })
  // A legacy definitions() view exposes program bindings, not the selected
  // root. Only the executor's own SDK section confirms that transport.
  if (legacy) ctx.on('system-prompt/assemble', (assembly, context, next) => {
    const target = assembly.sections.find(row => row.name === name)
    if (target && assembly.sections.some(row => row.name === 'tools:sdk' && row.text)) target.text = render(context, true)
    return next()
  })
}

function companionLines(names, terminalGitBash) {
  const lines = []
  // v0.41.0: the persistent-terminal dialect fact. Said ONLY when the host
  // actually carries the terminal tools AND our terminal-bundle adoption has
  // settled the rows to Git Bash (the caller passes the settled flag) - a
  // bundle left at its official defaults runs pwsh there, and a sentence
  // must never describe a shell the button will not start.
  if (names.has('terminal_open')) lines.push('For persistent shell state use terminal_open.' + (terminalGitBash === true ? ' It runs Git Bash (MSYS).' : ''))
  if (names.has('grep')) lines.push('Use grep for ordinary searches. Keep search text unchanged.')
  if (names.has('gitbash_native')) lines.push(`Choose gitbash_native before execution for Windows .exe ${nativeChoice}.`)
  if (names.has('gitbash_to_native_path')) lines.push(`Use gitbash_to_native_path only for ${pathChoice}.`)
  return lines
}

// A definition getter has no step context. Resolve optional recommendations
// from the host's captured entries, never via a recursive schema projection.
export function stepRoutingHintFor(context, registry, routing, ownBash) {
  try {
    const { scope, agent = scope, toolStep, toolSet } = context
    if (scope !== routing.scope || agent !== scope || !ownBash) return ''
    let entries
    if (toolStep?.agent === agent) {
      const current = new Set(registry.getAll(agent))
      entries = toolStep.declarations.filter(entry => current.has(entry))
    } else if (toolSet?.view) entries = [...toolSet.view(agent).values()]
    if (!entries?.includes(ownBash)) return ''
    const names = new Set(entries.map(entry => entry.name))
    const options = routing.options(agent)
    const lines = companionLines(names, options.terminalGitBash)
    if (options.pwshVisible && names.has('pwsh')) lines.unshift('Use pwsh only for PowerShell cmdlets, registry, services or WMI.')
    return lines.join('\n')
  } catch { return '' }
}

/** Model guidance names only tools in this assembly, not a switch's intent. */
export function toolRoutingHintFor(tools, { pwshVisible = false, terminalGitBash = false } = {}) {
  const names = new Set((Array.isArray(tools) ? tools : []).map(tool => tool?.name))
  if (!names.has('bash')) return ''
  const lines = [pwshVisible && names.has('pwsh') ? GITBASH_ROUTE_ADDENDUM : GITBASH_ROUTE_ADDENDUM_NO_PWSH]
  lines.push(...companionLines(names, terminalGitBash))
  lines.push(remote, ROUTING_SAFETY)
  return lines.join('\n')
}

/** Add a replaceable, idempotent block; a reused assembly follows visibility. */
export function applyToolRouting(tools, { pwshVisible = false, msys = false, terminalGitBash = false } = {}) {
  if (!Array.isArray(tools)) return
  for (const tool of tools) {
    if (!tool || typeof tool.description !== 'string' || !['bash', 'run_code'].includes(tool.name)) continue
    let description = tool.description
    const start = description.indexOf(ROUTING_START)
    const end = start < 0 ? -1 : description.indexOf(ROUTING_END, start)
    if (end >= 0) description = description.slice(0, start) + description.slice(end + ROUTING_END.length)
    const hint = tool.name === 'bash'
      ? toolRoutingHintFor(tools, { pwshVisible, terminalGitBash }) + (msys ? '\n' + GITBASH_MSYS_ADDENDUM : '')
      : PTC_ROUTING
    tool.description = description + ROUTING_START + hint + ROUTING_END
  }
}
