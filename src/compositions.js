/**
 * dsh-gitbash-shell — declarative composition rows (dsh >= 0.2.2-rc.1,
 * 0.2.2-rc.5, 0.3.0-rc.1 through 0.3.0-rc.5, and the 0.4.0 generation through 0.4.0-alpha.2).
 * The 0.4.1 generation (through 0.4.1-alpha.1) adds tool-cua to the full
 * presets, moves tool-cordis into ptc, gates ptc's plugin-market on the live
 * profile context and drops the built-in cordis preset.
 *
 * A preset is a definition registered through agentPresets.register(). This
 * module is the committed, reviewable composition DATA for the four Git Bash
 * variants and mirrors the official presets of the host generation reported
 * by the runtime package probe
 * (packages/bundle/web-app/presets/{standard,minimal,ptc,cordis}.patch.yml) with the Git Bash
 * routing: full variants keep the official platform-gated shell rows, and the
 * inline patch adds OUR bash over a private executor on Windows. The minimal
 * variant instead keeps its persistent Git Bash terminal rows. On non-Windows
 * hosts the official stack stays native. Optional host extras ride
 * hostExtras probes so a package stripped from a profile degrades that row
 * instead of rejecting the whole preset mount.
 */

/** Default Git Bash binary — must match src/shell.js and the patch config. */
const DEFAULT_GIT_BASH = 'C:/Program Files/Git/bin/bash.exe'

function off(value) {
  return value === true ? { disabled: true } : {}
}

// Plan-mode section, byte-exact from the official full-tool patch files.
const PLAN_SECTION_TAIL = `Imperative language to implement changes means plan the implementation, not execute it. A user's conversational agreement — including an answer confirming something you asked — approves nothing and does not end plan mode; fold the confirmed decision into the plan and submit it through exit_plan_mode.

Explore first. Use non-mutating reads, searches, static analysis, and checks to ground the plan in the actual repository. Do not edit or write files, change configuration, run formatters or code generation that rewrites tracked files, commit, or otherwise carry out the plan. Prefer existing functions and patterns over new machinery.

The tool catalog stays the same across modes for request-cache stability. These plan-mode rules override any later tool description or guidance that suggests using mutation tools; those tools remain listed to keep the tool catalog unchanged. Do not use todo_write to track this planning phase: it tracks implementation after an approved plan, while the plan itself belongs in exit_plan_mode.

Resolve discoverable facts by inspection. Use ask_user_question only for user-owned choices or material ambiguity that inspection cannot answer. Do not ask the user where code lives or how current behavior works when you can find out.

Make the plan decision-complete: state the goal and success criteria; group implementation changes by subsystem; identify public API, schema, and data-flow changes; cover edge cases, failure modes, tests, acceptance criteria, and explicit assumptions. Keep it concise enough to review but detailed enough that another engineer can implement it without making design decisions.

When ready, call exit_plan_mode with the complete plan markdown, starting with a # title. Make exit_plan_mode the only and final tool call in that assistant response: it presents the plan for approval, and implementation begins only in a later step after approval. Do not paste the final plan as a plain reply or ask "should I proceed?" through prose or ask_user_question. If review rejects it, incorporate the feedback and present again. If the review channel is unavailable or aborted, stay in plan mode and ask the user to switch modes manually; do not proceed with implementation.
`

const PLAN_SECTION = `You are in plan mode. Stay in plan mode until the user approves your plan through exit_plan_mode or switches the session mode. ${PLAN_SECTION_TAIL}`

/** Whether the host layout places subagent tools at the root without workflow rows. */
function usesRootSubagents(hostExtras) {
  return hostExtras.progressUpdates === true || hostExtras.workflow === false
}

/**
 * The shared full-tool rows for standard / ptc / cordis variants (pure).
 * @param {object} input
 * @param {'standard'|'ptc'|'cordis'} input.kind - which official preset this
 *   variant mirrors.
 * @param {string|undefined} input.skillsDir - Authoring skills directory
 *   (standard/ptc/cordis variants; resolved beside the agent-preset package).
 *   The official presets carry it on skill-filesystem.customSkillDirs.
 * @returns {object[]} the declarative plugins list.
 */
export function pluginsFor({ kind, skillsDir, hostExtras = {} }) {
  const win = typeof process !== 'undefined' && process.platform === 'win32'
  // Route B preserves the root PowerShell executor. On Windows the official
  // tool-bash would execute through that executor, so full variants retain the
  // official pwsh face and let the same per-agent inline patch add OUR bash.
  const bashDisabled = win
  const pwshDisabled = !win
  const workflowOn = kind !== 'ptc'
  const rootSubagents = usesRootSubagents(hostExtras)
  // Row variants are selected by host capabilities, never by version number.
  // Tool rows carry modelDiscovery/modelSelection and list_agents inside
  // tool-subagent-control; manager and market rows follow profileContext.
  // Optional rows (time-context, tool-schedule, plugin market, minimal
  // compaction, office) are resolved from ctx.baseUrl at boot because a missing
  // package rejects the whole preset mount.
  // Older rc hosts use tool-executor-ptc, tool-office, tool-cordis only on
  // standard, and hard-disable manager on PTC. Hosts with progress-updates or
  // without the workflow packages (0.4.0 generation) put the three subagent rows
  // at the root and omit workflow-ptc/tool-workflow.
  const {
    timeContext = false, toolSchedule = false, pluginMarket = false,
    compaction = false, profileContext = false, office = false,
    toolOffice = false, toolRegistryPtc = false, toolExecutorPtc = false,
    progressUpdates = false, workflow,
    toolCua = false,
  } = hostExtras
  const legacyExecutors = toolExecutorPtc && !toolRegistryPtc
  const subagentRows = [
    { id: 'tool-subagent-control', name: '@deepseek-ai/dsh-tool-subagent-control', config: { interrupt: false } },
    {
      id: 'tool-subagent',
      name: '@deepseek-ai/dsh-tool-subagent',
      config: { provider: 'spawn', toolName: 'subagent', modelSelection: true, modelDiscovery: true },
    },
    {
      id: 'tool-subagent-fork',
      name: '@deepseek-ai/dsh-tool-subagent',
      config: { provider: 'fork', toolName: 'subagent_fork' },
    },
  ]
  const rows = [
    {
      id: 'persona',
      name: '@deepseek-ai/dsh-persona',
      config: {
        prefix: kind === 'cordis' && rootSubagents
          ? 'You are a coding agent powered by the {{model}} model. You help the user customize DeepSeek Harness itself.'
          : 'You are a coding agent powered by the {{model}} model.',
        // The working-directory runtime context supplies cwd; official
        // presets declare no suffix or cwd variable in persona.
      },
    },
    ...(progressUpdates ? [{ id: 'progress-updates', name: '@deepseek-ai/dsh-progress-updates' }] : []),
    {
      id: 'agent-instructions',
      name: '@deepseek-ai/dsh-agent-instructions',
      config: { maxBytes: 65536 },
    },
    ...(timeContext ? [{ id: 'time-context', name: '@deepseek-ai/dsh-time-context' }] : []),
    { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', ...off(bashDisabled) },
    { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh', ...off(pwshDisabled) },
    // The host derives apply_patch from `edit`; full presets carry no override.
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
    {
      id: 'tool-fs-search',
      name: '@deepseek-ai/dsh-tool-fs-search',
      config: { sampleOverCapGlobResults: false },
    },
    { id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs' },
    // 0.4.1: the native Computer use tool is a preset row; PTC exposes it as
    // `cua` inside run_code, the native presets as `cua_run_code`.
    ...(toolCua ? [{
      id: 'tool-cua',
      name: '@deepseek-ai/dsh-tool-cua',
      config: { exposedTool: kind === 'ptc' ? 'cua' : 'cua_run_code' },
    }] : []),
    ...(toolSchedule ? [{ id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule' }] : []),
    ...((kind === 'standard' || kind === 'ptc') ? [
      // Standard and PTC point skill-filesystem at the authoring skills beside
      // agent-preset. Cordis carries the same rows later with excludedSkills.
      { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem', ...(skillsDir ? { config: { customSkillDirs: [skillsDir] } } : {}) },
      { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
    ] : []),
    { id: 'command-goal', name: '@deepseek-ai/dsh-command-goal' },
    { id: 'tool-goal', name: '@deepseek-ai/dsh-tool-goal' },
    {
      id: 'planning',
      name: 'cordis:group',
      group: true,
      isolate: { planMode: true },
      config: [
        {
          id: 'plan-mode',
          name: '@deepseek-ai/dsh-plan-mode',
          config: { section: PLAN_SECTION },
        },
      ],
    },
    {
      id: 'compaction',
      name: 'cordis:group',
      group: true,
      isolate: { compaction: true, toolResultPruner: true },
      config: [
        { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
        { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
        {
          id: 'tool-result-pruner',
          name: '@deepseek-ai/dsh-compaction-tool-result-pruner',
          config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 },
        },
      ],
    },
    ...(rootSubagents ? subagentRows : [{
      id: 'delegation',
      name: 'cordis:group',
      group: true,
      isolate: { workflowEngine: true },
      config: [
        ...subagentRows,
        {
          id: 'workflow-ptc',
          name: '@deepseek-ai/dsh-workflow-ptc',
          ...off(!workflowOn),
          config: { provider: 'spawn' },
        },
        { id: 'tool-workflow', name: '@deepseek-ai/dsh-tool-workflow', ...off(!workflowOn) },
      ],
    }]),
    { id: 'tool-ask-user', name: '@deepseek-ai/dsh-tool-ask-user' },
    {
      id: 'tool-todo',
      name: '@deepseek-ai/dsh-tool-todo',
      config: { allowParallelInProgress: true },
    },
    {
      id: 'tool-web',
      name: '@deepseek-ai/dsh-tool-web',
      config: { fetch: true, searchTimeoutMs: 60000 },
    },
  ]
  if (kind === 'ptc') {
    // The explicit PTC registry row: the base deployment keeps
    // tool-registry-native, and this scoped row overrides it for this agent.
    // 0.2.3-alpha.3 renamed the row tool-executor-ptc -> tool-registry-ptc
    // (0.2.2-rc.5 still names the old one), so the dialect follows identity.
    if (legacyExecutors) rows.push({ id: 'tool-executor-ptc', name: '@deepseek-ai/dsh-tool-executor-ptc' })
    else rows.push({ id: 'tool-registry-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' })
  }
  if (kind === 'cordis' || (kind === 'standard' && !legacyExecutors) || (kind === 'ptc' && toolCua)) {
    // 0.2.3-alpha.3 keeps tool-cordis on the standard preset as well; on
    // 0.4.1 it moved into ptc too (the cordis preset was removed). The host
    // composition registers its inspect providers once.
    rows.push({ id: 'tool-cordis', name: '@deepseek-ai/dsh-tool-cordis' })
  }
  if (kind === 'cordis') {
    rows.push({ id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem', ...(skillsDir ? { config: { customSkillDirs: [skillsDir] } } : {}) })
    rows.push({ id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill', config: { excludedSkills: ['official-plugins', 'personalized-pages'] } })
  }
  rows.push({ id: 'present', name: '@deepseek-ai/dsh-tool-present' })
  if ((office || toolOffice) && (kind === 'standard' || kind === 'ptc')) {
    // Only the standard/ptc presets carry the office tool; cordis does not.
    // 0.2.3-alpha.3 renamed it tool-office -> tool-document (same intent).
    if (office) rows.push({ id: 'tool-document', name: '@deepseek-ai/dsh-tool-document' })
    else rows.push({ id: 'tool-office', name: '@deepseek-ai/dsh-tool-office' })
  }
  rows.push({
    id: 'tool-plugin-manager',
    name: '@deepseek-ai/dsh-plugin-manager/tools',
    // Newer full-tool presets gate it on the live profile context; the older
    // generation hard-disables it on the PTC preset (its official row does).
    ...off(legacyExecutors && kind === 'ptc' ? true : !profileContext),
  })
  if (pluginMarket) {
    rows.push({
      // alpha.3: cordis gates the market on the profile context, and 0.4.1
      // gates ptc the same way; standard keeps it off outright.
      id: 'tool-plugin-market',
      name: '@deepseek-ai/dsh-plugin-market/tools',
      ...off(kind === 'ptc' && toolCua ? !profileContext : (kind !== 'cordis' ? true : !profileContext)),
    })
  }
  return rows
}

/**
 * The minimal variant: the official single-tool preset with the Git Bash
 * delta — bash rows always on (the terminal row pins the Git Bash binary on
 * Windows), pwsh rows always off (pure).
 * @param {object} [input]
 * @param {string|undefined} [input.bashPath] - the RESOLVED Git for Windows
 *   bash (the ONE chain of src/bash-path.js, explicit tier first — the same
 *   resolver the executor runs; wired in src/index.js and read lazily at
 *   each registration). `undefined` when the chain failed: the row then
 *   pins the historical default, so a missing Git stays a VISIBLE spawn
 *   failure — never a substitute shell (issue #15: the hardcoded default
 *   broke every PTY spawn where Git lives outside `C:/Program Files/Git`).
 * @param {object} [input.hostExtras] - the host probe (probeHostExtras):
 *   `compaction` true adds the official minimal rows (an image-read-only
 *   tool-fs plus the pruner-less compaction group) ahead of the terminal.
 * @returns {object[]} the declarative plugins list.
 */
export function minimalPluginsFor({ bashPath, hostExtras = {} } = {}) {
  const { compaction = false } = hostExtras
  const win = typeof process !== 'undefined' && process.platform === 'win32'
  return [
    {
      id: 'persona',
      name: '@deepseek-ai/dsh-persona',
      config: {
        prefix: 'You are a helpful software engineer assistant.',
        complete: true,
        includeRuntimeContext: false,
      },
    },
    ...(compaction ? [
      {
        // Official minimal: image reads ride the fs tool; every other fs verb
        // stays with the persistent terminal.
        id: 'tool-fs',
        name: '@deepseek-ai/dsh-tool-fs',
        config: { read: false, readImage: true, write: false, edit: false },
      },
      {
        // Official minimal compaction group: NO pruner row (isolate carries
        // compaction alone, unlike the full presets).
        id: 'compaction',
        name: 'cordis:group',
        group: true,
        isolate: { compaction: true },
        config: [
          { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
          { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
        ],
      },
    ] : []),
    {
      id: 'persistent-shell',
      name: 'cordis:group',
      group: true,
      isolate: { terminals: true },
      config: [
        { id: 'pty', name: '@deepseek-ai/dsh-terminal' },
        {
          id: 'terminal-bash',
          name: '@deepseek-ai/dsh-terminal-bash',
          disabled: false,
          config: {
            timeoutMs: 300000,
            shellPath: win ? (typeof bashPath === 'string' && bashPath !== '' ? bashPath : DEFAULT_GIT_BASH) : '/bin/bash',
          },
        },
        {
          id: 'persistent-bash',
          name: '@deepseek-ai/dsh-tool-bash-persistent',
          disabled: false,
          config: {
            timeoutMs: 300000,
            description: [
              'Run commands in a bash shell (Git for Windows bash on Windows; PATH plus the rest of the environment are inherited from the host)',
              '* When invoking this tool, the contents of the "command" parameter does NOT need to be XML-escaped.',
              '* Network access depends on the task environment. Prefer configured mirrors/proxies when they are available.',
              '* State is persistent across command calls and discussions with the user.',
              '* To inspect a particular line range of a file, e.g. lines 10-25, try \'sed -n 10,25p /path/to/the/file\'.',
              '* Please avoid commands that may produce a very large amount of output.',
              '* Please run long lived commands in the background, e.g. \'sleep 10 &\' or start a server in the background.',
            ].join('\n'),
          },
        },
        {
          id: 'terminal-pwsh',
          name: '@deepseek-ai/dsh-terminal-bash',
          disabled: true,
          config: { shellDialect: 'pwsh', timeoutMs: 300000 },
        },
        {
          id: 'persistent-pwsh',
          name: '@deepseek-ai/dsh-tool-pwsh-persistent',
          disabled: true,
          config: {
            timeoutMs: 300000,
            description: [
              "Run commands in a PowerShell shell",
              "* When invoking this tool, the contents of the \"command\" parameter does NOT need to be XML-escaped.",
              "* You don't have access to the internet via this tool.",
              "* State is persistent across command calls and discussions with the user.",
              "* Use native Windows paths (C:\\...) and $env:NAME variables; this is PowerShell, not bash.",
              "* Please avoid commands that may produce a very large amount of output.",
              "* Please run long lived commands in the background, e.g. 'Start-Job' or start a server with Start-Process.",
            ].join('\n'),
          },
        },
      ],
    },
  ]
}

/** Display metadata for the four registrations (mirrors the committed preset.yml files). */
export const PRESET_META = {
  'standard-gitbash': {
    kind: 'standard',
    name: '传统模式 · Git Bash',
    description: '功能完整的编码 Agent,支持文件编辑、Shell、文件与网页检索、Skills、计划、目标、子代理和工作流。(Shell 使用 Git Bash)',
    rootSubagentDescription: '功能完整的编码 Agent,支持文件编辑、Shell、文件与网页检索、Skills、计划、目标、进度更新和子代理。(Shell 使用 Git Bash)',
    order: 3,
  },
  'code-gitbash': {
    kind: 'ptc',
    name: 'PTC 模式 · Git Bash',
    description: '功能完整的编码 Agent,但默认不提供 workflow 工具;其他工具通过 PTC 模式 SDK 呈现,让模型用一个 TypeScript 程序组合多步操作。(Shell 使用 Git Bash)',
    rootSubagentDescription: '功能完整的编码 Agent,工具通过 PTC 模式 SDK 呈现,让模型用一个 TypeScript 程序组合多步操作。(Shell 使用 Git Bash)',
    order: 1,
  },
  'minimal-gitbash': {
    kind: 'minimal',
    name: '极简模式 · Git Bash',
    description: '仅提供持久 shell 的单工具编码 Agent。(Shell 使用 Git Bash)',
    order: 4,
  },
  'cordis-gitbash': {
    kind: 'cordis',
    name: '创造模式 · Git Bash',
    description: '用于创建自定义 Agent preset:具备标准模式的全部能力,并提供运行时检查、插件实验和 preset 创作指导。(Shell 使用 Git Bash)',
    order: 5,
  },
}

/**
 * Resolve one variant display metadata for the probed host layout.
 * @param {string} presetId - one of the four registered variant ids.
 * @param {object} [hostExtras] - package probe result for the running host.
 * @returns {{kind:string,name:string,description:string,order:number}|undefined}
 *   display metadata without host-layout overrides, or undefined for an unknown id.
 */
export function presetMetaFor(presetId, hostExtras = {}) {
  const meta = PRESET_META[presetId]
  if (!meta) return undefined
  const { rootSubagentDescription, ...base } = meta
  return usesRootSubagents(hostExtras) && rootSubagentDescription !== undefined
    ? { ...base, description: rootSubagentDescription }
    : base
}
