/**
 * dsh-gitbash-shell — browser half (hand-written ModuleLoader bundle).
 *
 * ONE job: the Settings → Plugins card that gates the unified POSIX path
 * dialect. The card lives on the plugin's detail page (the
 * plugins.bundle.config seat, keyed by the package name).
 *
 * The card flips one boolean — posixPaths — through this plugin's row Config form:
 *   on  → the host injects the order-126 directive (every tool takes MSYS
 *         drive roots /c/...) and the tools/execute wrapper translates
 *         path-argument fields (/x/ → X:/) for the Node-backed file tools;
 *   off → directive text is empty (dropped at assembly, zero prompt noise)
 *         and the wrapper passes calls through untouched (dsh-native).
 * Bash itself is always Git Bash while the plugin is installed; the switch
 * only governs the cross-tool path dialect.
 *
 * Hand-written bundle rules (no build step in this repo):
 *   - ONE window.__ModuleLoader__.load({...}) call, id = package name;
 *   - require restricted to the client-module BASELINE whitelist
 *     (react and @deepseek-ai/dsh-client-ui-primitives only, smoke-enforced);
 *   - plain React.createElement, no JSX/TS; components at module level;
 *   - dsh.client.inject in package.json lists the packages that must load
 *     first so locale / configForms / slots exist when this applies;
 *   - copy ships in three layers: zh/en inline, one LOCALES entry per third
 *     language (each preceded by a locale marker line), every dictionary
 *     key-aligned with zh (smoke-enforced) and read through a live lookup —
 *     DSH's language preference switches without a page reload.
 */
window.__ModuleLoader__.load({
	id: "dsh-gitbash-shell",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		var React = require("react");
		var ui = require("@deepseek-ai/dsh-client-ui-primitives");

		var E = React.createElement;
		var useState = React.useState;
		var useEffect = React.useEffect;

		var TAG = "[gitbash-shell/client]";
		/** Dictionary namespace (the plugin's own t seat). */
		var NS = "gitbashShell";
		/** The plugin row id the host half serves (also its configForms key). */
		var ROW_NAMESPACE = "gitbash-shell";
		/** The PEER row this card mirrors: dsh-ptc-cordis-preset's own entry. Only
		   its existence is read here — the dedupe switch value itself lives on
		   THIS plugin's row (the single authoritative copy the peer card binds
		   too) — and the section is drawn only while that entry is served.
		   dsh-ptc-cordis-preset's package key on the plugins.bundle.config root.
		   alpha.3 serves an empty Config for that plugin, so it no longer opens a
		   configForms namespace; the slot key is the durable existence signal. */
		var PEER_PLUGIN_KEY = "dsh-ptc-cordis-preset";

		// ── dictionaries ────────────────────────────────────────────────────────
		// zh/en stay inline; the third languages live in LOCALES below, one entry
		// per language behind a locale marker line. EVERY shipped dictionary MUST
		// carry zh's exact key set: a missing key falls back to English at lookup
		// time, which reads as a half-translated card (smoke-enforced).

		// Keep all data in one loader factory. Only the live lookup and the
		// registration method cross the boundary to the React components.
		var copy = createLocaleCatalog();
		var translatorOf = copy.translatorOf;
		function createLocaleCatalog() {
		var zh = {
			"title": "Git Bash 路径方言",
			"cardDesc": "运行在本机的工具统一 /c/ POSIX 路径形式(默认开启)",
			"state.label": "当前状态",
			"state.on": "已启用",
			"state.off": "已关闭",
			"switch.on": "启用",
			"switch.off": "停用",
			"error": "写入失败",
			"hint": "启用后:本机工具(bash 命令与 workdir、read/write/edit/read_image/glob/grep 与 present 的路径参数)统一使用 MSYS 盘根 POSIX 路径(/c/Users/...);bash 的原生习惯——~ 家目录、/tmp 临时目录、/dev/null、/usr 等——在本机工具中同样有效(与 Git Bash 挂载表一致),路径参数由宿主自动翻译,模型无感;把路径交给 WSL、SSH、容器等另一台机器的工具原样传递(见下方「本机工具」)。停用后恢复 dsh 原生行为(文件工具用 Windows 路径)。bash 始终是 Git Bash,不受此开关影响。",
			"sec.mode": "模式",
			"sec.inline": "行内工具",
			"sec.executor": "执行器",
			"sec.peer": "插件联动",
			"sec.dialect": "路径方言",
			"sec.terminal": "终端",
			"mnts.label": "虚拟路径挂载",
			"mnts.hint": "bash 的原生路径习惯——~ 家目录、/tmp、/usr 等——按 Git Bash 挂载表在所有工具解析;关闭则仅 /c/ 盘根形式。",
			"errs.label": "报错路径翻译",
			"errs.hint": "文件工具与 run_code 报错里的 Windows 路径翻回 /c/ 形式(含程序里捕获到的错误消息)并附设备路径引导;关闭则保留原文(便于排障复制)。",
			"split.label": "glob 绝对路径拆分",
			"split.hint": "glob 的绝对 pattern(/c/.../*.md)自动拆为 path + 相对 pattern;关闭则原样传递。",
			"code.label": "run_code 程序内路径",
			"code.strict": "严格（Strict）",
			"code.legacy": "旧版（Legacy）",
			"code.hint": "Strict（默认）保留 TypeScript 中的字符串。⚠ Legacy 会把形似 MSYS 路径的字符串转为本机路径，可能误改路由或搜索词。",
			"temp.label": "run_code 临时目录",
			"temp.hint": "仅补齐缺失的 TEMP/TMP。未单独设置时沿用旧开关 codePaths，默认启用。要完全保留源码，请选择 Strict 并停用此项。",
			"bashmiss.title": "找不到 Git Bash —— 命令无法执行",
			"bashmiss.body": "本插件只用 Git for Windows 自带的 bash(不接受 WSL、MSYS2、Cygwin 的 bash),也不会回退到 PowerShell/cmd —— 所以这里只报错,不偷偷换一个能跑的顶上。请在下面填写 bash.exe 的完整路径,或先安装 Git for Windows。",
			"bashmiss.tried": "按顺序探测过这些位置(都被拒绝):",
			"bashmiss.download": "去下载 Git for Windows",
			"bashmiss.where": "也可以稍后到「设置 → 插件 → dsh-gitbash-shell」的「Git Bash 路径」里填写;host 启动日志里有同一份探测清单。",
			"bashmiss.close": "关闭",
			"sub.label": "子代理/队员使用 Git Bash",
			"sub.hint": "默认开启:子代理与团队队员(含嵌套子代理)的提示词方言、路径参数翻译、结果回显与 DSH_PATH_DIALECT 环境事实与主代理一致。关闭后这些只对主代理生效,子代理按官方 shell 语义运行(提示词不改写、路径参数不翻译);注意 dsh 每个进程只有一个 shell 执行器,所以 Git Bash 二进制本身仍是全局的,此开关管的是方言/翻译层。",
			"local.label": "本机工具",
			"local.hint": "只对在本机执行的工具翻译路径参数(内置官方文件与 shell 工具、ops_ 与 gb_ 桥接)。WSL、SSH、容器等把路径交给另一台机器的工具原样传递,需要更多就在此填工具名或前缀通配(如 my_tool、my_*),用逗号或空格分隔。",
			"term.label": "自动接管侧栏终端",
			"term.hint": "默认开启:Windows 上把官方「新建终端」的 shell 自动设成探测到的 Git Bash(写进官方 terminal-controller 行的配置,由官方配置编辑器落盘)——没有这一项时,dsh 会按环境默认 shell 启动终端,而 PATH 里的 bash 常常是 WSL 启动器,于是新终端跑的是 Ubuntu。只在该行**没有**自己的 shell 时才写;你已经手动指定过别的 shell 就绝不覆盖,只会在宿主日志里提示。新终端立即生效,已打开的终端保持原样。 注意:关掉这个开关只会阻止**以后**的自动写入,不会删除已经写进 profile 配置的 shell 字段 —— 要彻底恢复原样,请把 profile 的 patch 里 terminal-controller 行的 shell 字段删掉再重启 DSH。",
			"eol.label": "Git 行尾(与 Linux 一致)",
			"eol.hint": "模型跑的 git 命令按 Linux 行为:core.autocrlf=input、core.eol=lf。你自己终端的 git 与仓库里的 .gitattributes 都不受影响。",
			"bash.label": "Git Bash 路径",
			"bash.hint": "自定义 bash.exe 完整路径,用于 /usr 等挂载的 Git 根解析;留空自动探测默认安装与 PATH。",
			"bash.saveFailed": "保存未生效:宿主拒绝了这次写入 —— 确认路径存在且是 Git for Windows 的 bash,或查看宿主日志",
			"bash.save": "保存",
			"bash.saved": "已保存",
			"init.label": "bash 初始化脚本",
			"init.hint": "留空不启用:填一个脚本路径后,本插件每次执行 bash 命令都会按 bash 自己的 BASH_ENV 机制先 source 它——适合 fnm / nvm 这类需要初始化的工具(写入 eval \"$(fnm env)\" 即可让 node/npm 在每条命令里可见)。脚本里的输出会混进命令输出,请勿在脚本里 echo。改动立即生效,无需重启。",
			"adopt.label": "接管侧栏终端",
			"adopt.hint": "开启时把 dsh-better-sidebar 的终端 shell 写成 Git Bash(默认开启);关闭后恢复接管前的值,已手动改过的终端设置不会被碰。模型侧的 bash 工具不受此开关影响——那由插件本体提供。",
			"sec.dedupe": "与 PTC 创造模式去重",
			"dedupe.label": "「创造模式 · Git Bash」重复项",
			"dedupe.hint": "dsh-ptc-cordis-preset 同装时,它的「PTC 创造模式」在联动下已是 Git Bash 版,与本插件的「创造模式 · Git Bash」指向同一件事。开启去重后本插件不再注册那一条(名录少一项);默认关闭,保持四个变体不变。此开关就是对方设置卡上的同一个开关——两侧共享同一份状态,任一侧改动另一侧立即同步。仅在已安装 dsh-ptc-cordis-preset 时显示。",
			"sec.diag": "诊断与临时输出",
			"diag.unknown": "未知",
			"diag.access": "权限",
			"diag.tools": "注册数 / 根工具可见数（按 Agent）",
			"diag.jobs": "任务（运行 / 结束）",
			"diag.space": "临时输出（已写 / 预留 / 配额）",
			"diag.writers": "写入任务 / 受限次数",
			"diag.preview": "清理预览（受保护 / 已过期 / 可回收）",
			"diag.copy": "复制脱敏报告",
			"diag.copied": "已复制",
			"diag.failed": "复制失败",
			"diag.quota": "配额（MiB）",
			"diag.hours": "保留期（小时）",
			"diag.all": "同时保存短前台输出",
			"diag.note": "即使关闭此项，后台任务（含超时转后台）也会在配额内尝试保存 stdout 和 stderr。配额为 0 时不保存新文件。只统计本次挂载。过期只作提示，文件不会自动删除。",
			"sec.tools": "终端工具",
			"tools.hint": "从 winget 官方源安装常用命令行工具。已经存在的(无论什么来源)一律不重复安装;由 LLVM、WinLibs 等提供的工具链也不会被升级,只如实显示来源。",
			"tools.refresh": "刷新状态",
			"tools.run": "安装 / 升级选中",
			"tools.selectMissing": "全选可安装",
			"tools.loading": "正在检测…",
			"tools.nowinget": "未检测到 winget,无法安装或升级。Windows 10 1809 起系统自带,可在 Microsoft Store 更新「应用安装程序」。",
			"tools.state.missing": "未安装",
			"tools.state.external": "已有(其他来源)",
			"tools.state.managed": "可升级",
			"tools.state.current": "已是最新",
			"tools.adminHint": "需要管理员权限:会弹出 UAC 窗口,请在电脑上确认",
			"tools.working": "处理中",
			"tools.cancel": "取消",
			"tools.cancelledNote": "已取消:完成的条目保留结果,其余已跳过。",
			"tools.kind.cancelled": "已取消",
			"tools.kind.skipped": "已跳过",
			"tools.kind.timeout": "超时",
			"tools.kind.network": "网络失败",
			"tools.resultOk": "成功",
			"tools.resultFail": "失败",
			"tools.installing": "安装中…",
			"tools.updating": "更新中…",
			"variant.label": "四个「·Git Bash」变体模式",
			"variant.hint": "默认关闭:官方四个模式经行内工具补位直接获得 Git Bash,模式列表保持官方原样。开启后注册四个变体(standard/minimal/ptc/cordis · Git Bash)并停用官方模式的工具补位——两者互斥。钉在变体 id 上的旧会话在关闭升级后需重新选择模式;变更对新会话生效。",
			"experimental.label": "实验原生执行 / fail-closed",
			"experimental.hint": "默认开启：Windows 受限或未确定访问模式拒绝 Git Bash，并提供 gitbash_native / gitbash_to_native_path。修改立即作用于现有会话的后续调用。关闭会隐藏并禁用两个工具，恢复明确标注 UNCONFINED 的旧版 Bash：不执行 shell 文件写入限制。如保留拒绝机制，请由用户在会话访问模式控件中选择 danger-full-access。  ⚠ 工具面可见性：保存后需重启 DSH 才会在运行中会话更新；原生工具的执行门禁仍按当前开关立即生效。",
			"pathTool.label": "路径工具（gitbash_to_native_path）",
			"pathTool.hint": "默认开启：随「实验原生执行」注册 gitbash_to_native_path，把 /c/... 形式的路径转成 Windows 原生路径。关闭只隐藏并禁用这一个工具，gitbash_native 与 fail-closed 拒绝仍由上一个开关管理。修改立即作用于现有会话的后续调用；工具面可见性保存后需重启 DSH。",
			"gptc.label": "全局 PTC SDK（重启后生效）",
			"gptc.hint": "默认关闭。写入 profile patch：root executor 切换为 PTC（native 关、ptc 开），未显式挂 scoped native executor 的 agent 通过 run_code SDK 调用工具；SDK 含 Git Bash，无独立 pwsh。重启 DSH 后生效。不支持 preset-minimal：其 complete persona 会抹掉 SDK，需自行维护 preset 覆盖。关闭、禁用或卸载时只撤回本开关写入且未被改过的行；用户手写或后来修改（含注释）的行保留。",
			"gptc.manualHint": "注意：关闭后若 PTC 仍生效，说明 profile patch 里的两个 executor 行被修改并保留了下来；请检查这两行，或查看宿主日志中的 kept-user-choice / lifted-partial。",
			"pwsh.label": "pwsh 工具(官方 PowerShell)",
			"pwsh.hint": "默认关闭:开启后宿主官方的 pwsh 工具对会话可见——它是真正的 PowerShell(官方解析器自动优先 PowerShell 7),可直接用于 Windows 原生操作(注册表/服务/WMI)。关闭(默认)时该工具被隐藏,主机保持 bash 优先。无需安装任何额外组件;旧 PowerShell 7 旁路工具已随新架构退役。命令仍然首选 bash 工具。  ⚠ 工具面可见性：保存后需重启 DSH 才会在运行中会话更新；不会中途丢工具。",
			"fctx.label": "FastCtx 文件工具(gb_*)",
			"fctx.hint": "默认关闭(v0.39.4 起弃用,可显式开启):发布 gb_inspect_local_file / gb_grep / gb_glob / gb_replace(Rust 实现:批量读取带 token 预算、编码探测)。它们是官方 read/grep/glob/edit 的补充——官方工具接文件沙箱,仍是默认推荐;检测到 dsh-ops(ops_* 工具)时本组自动让位。",
		};

		var en = {
			"title": "Git Bash path dialect",
			"cardDesc": "One /c/ POSIX path style for every tool that runs on this machine (on by default)",
			"state.label": "Current state",
			"state.on": "Enabled",
			"state.off": "Disabled",
			"switch.on": "Enable",
			"switch.off": "Disable",
			"error": "write failed",
			"hint": "Enabled: local tools (bash commands and workdir, read/write/edit/read_image/glob/grep and present path arguments) uses MSYS drive-root POSIX paths (/c/Users/...); bash-native habits — the ~ home shorthand, /tmp, /dev/null, /usr — resolve in those tools exactly as bash itself resolves them, and the host translates the path fields automatically. Disabled restores dsh-native behavior (Windows paths for file tools). Bash is always Git Bash while the plugin is installed; this switch only governs the cross-tool path dialect.",
			"sec.mode": "Mode",
			"sec.inline": "Inline tools",
			"sec.executor": "Executor",
			"sec.peer": "Plugin integrations",
			"sec.dialect": "Path dialect",
			"sec.terminal": "Terminal",
			"mnts.label": "Virtual path mounts",
			"mnts.hint": "Bash-native habits — ~ home, /tmp, /usr — resolve through the Git Bash mount table in every tool; off = /c/ drive roots only.",
			"errs.label": "Error-path translation",
			"errs.hint": "Windows paths in file-tool and run_code failures rewrite back to /c/ — including the message a run_code program catches — with NUL guidance; off keeps raw text (easier to copy while debugging).",
			"split.label": "Glob absolute-pattern split",
			"split.hint": "An absolute glob pattern (/c/.../*.md) splits into path + relative pattern; off passes it through verbatim.",
			"code.label": "run_code program paths",
			"code.strict": "Strict",
			"code.legacy": "Legacy",
			"code.hint": "Strict (default) preserves TypeScript strings. ⚠ Legacy converts strings that look like MSYS paths and may change routes or search terms by mistake.",
			"temp.label": "run_code temporary directory",
			"temp.hint": "Only sets missing TEMP/TMP values. Inherits the old codePaths setting (on by default) until you choose. Select Strict and disable this option to leave source code untouched.",
			"bashmiss.title": "Git Bash not found — commands cannot run",
			"bashmiss.body": "This plugin only accepts the bash shipped with Git for Windows (WSL, MSYS2 and Cygwin bash are refused) and never falls back to PowerShell/cmd — so it reports the failure instead of quietly swapping in something runnable. Enter the full path to bash.exe below, or install Git for Windows first.",
			"bashmiss.tried": "Probed these locations in order (all rejected):",
			"bashmiss.download": "Download Git for Windows",
			"bashmiss.where": "You can also fill this in later under Settings → Plugins → dsh-gitbash-shell → “Git Bash path”; the host startup log carries the same probe list.",
			"bashmiss.close": "Close",
			"sub.label": "Subagents/teammates use Git Bash",
			"sub.hint": "On (default): subagents and team members — nested ones included — get the same prompt dialect, path-argument translation, result echo and DSH_PATH_DIALECT fact as the main agent. Off: those apply to the main agent only, and delegated agents run with the official shell semantics (no prompt rewrite, no path translation). Note that dsh has exactly one shell executor per process, so the Git Bash binary stays global; this switch governs the dialect/translation layers.",
			"local.label": "Local tools",
			"local.hint": "Path arguments are translated only for tools that run on this machine (official file and shell tools plus the ops_ and gb_ bridges are built in). Tools that forward paths to WSL, SSH, a container or another machine receive them unchanged; add extra names or prefix* wildcards here, separated by commas or spaces.",
			"term.label": "Adopt the sidebar terminal",
			"term.hint": "On by default: on Windows the official “new terminal” shell is set to the detected Git Bash (written into the official terminal-controller row through the official config editor). Without it dsh starts the terminal with the environment default shell, and PATH's bash is often the WSL launcher — so the new terminal runs Ubuntu. It only writes when that row has NO shell of its own; an explicit choice is never overwritten, it just gets a host-log line. New terminals pick it up immediately, already-open ones keep their shell. Note: turning this switch off only stops FUTURE writes — it does not remove a shell field already written into the profile config. To restore the original exactly, delete the shell field from the terminal-controller row in the profile patch and restart DSH.",
			"eol.label": "Git line endings (Linux match)",
			"eol.hint": "Git commands the model runs behave like Linux: core.autocrlf=input, core.eol=lf. Your own terminal's git and a repository's .gitattributes are unaffected.",
			"bash.label": "Git Bash path",
			"bash.hint": "Full path of a custom bash.exe for resolving /usr mounts; empty = auto-detect the default install and PATH.",
			"bash.saveFailed": "The save did not take effect: the host refused the write — check that the path exists and points at Git for Windows’ bash, or read the host log",
			"bash.save": "Save",
			"bash.saved": "Saved",
			"init.label": "Bash init script",
			"init.hint": "Empty = off. Point this at a script and every bash command this plugin runs sources it first, through bash's own BASH_ENV hook — the right place for fnm/nvm initialisation (write eval \"$(fnm env)\" there and node/npm become visible to every command). Anything the script prints lands in the command's output, so do not echo in it. Applies immediately, no restart.",
			"adopt.label": "Adopt sidebar terminal",
			"adopt.hint": "On (default) writes Git Bash into dsh-better-sidebar's terminal shell; turning it off restores the pre-adoption value and never touches a manually chosen one. The model-side bash tool is unaffected — the plugin itself provides that.",
			"sec.dedupe": "Dedupe with PTC creation mode",
			"dedupe.label": "\"Creation mode · Git Bash\" duplicate",
			"dedupe.hint": "With dsh-ptc-cordis-preset installed alongside, its \"PTC creation mode\" is already the Git Bash variant under the link-up, so it and this plugin's \"creation mode · Git Bash\" point at the same thing. With dedupe on, this plugin stops registering that entry (one fewer in the roster); off by default, which keeps the four variants unchanged. This switch is the very same switch on the peer's settings card — both sides share one state, so a change on either side syncs to the other immediately. Shown only while dsh-ptc-cordis-preset is installed.",
			"sec.diag": "Diagnostics and temporary output",
			"diag.unknown": "Unknown",
			"diag.access": "Access",
			"diag.tools": "Registered / visible at root (agent counts)",
			"diag.jobs": "Jobs (running / finished)",
			"diag.space": "Temporary output (stored / reserved / quota)",
			"diag.writers": "Active writers / times limited",
			"diag.preview": "Cleanup preview (protected / expired / reclaimable)",
			"diag.copy": "Copy redacted report",
			"diag.copied": "Copied",
			"diag.failed": "Copy failed",
			"diag.quota": "Quota (MiB)",
			"diag.hours": "Retention (hours)",
			"diag.all": "Also save short foreground output",
			"diag.note": "Even with this off, background jobs (including those moved to the background after a timeout) try to save stdout and stderr within the quota. A zero quota prevents new files. Stats cover this activation only. Expiry is advisory. Files are never deleted automatically.",
			"sec.tools": "Terminal tools",
			"tools.hint": "Installs common command-line tools from the official winget source. Anything already present is never re-installed, and a toolchain provided by LLVM, WinLibs or similar is never upgraded — its origin is simply shown.",
			"tools.refresh": "Refresh",
			"tools.run": "Install / upgrade selected",
			"tools.selectMissing": "Select installable",
			"tools.loading": "Checking…",
			"tools.nowinget": "winget was not found, so nothing can be installed or upgraded. It ships with Windows 10 1809+; update “App Installer” in the Microsoft Store.",
			"tools.state.missing": "Not installed",
			"tools.state.external": "Present (other source)",
			"tools.state.managed": "Upgrade available",
			"tools.state.current": "Up to date",
			"tools.adminHint": "Needs administrator: a UAC prompt will appear — accept it on this machine",
			"tools.working": "Working",
			"tools.cancel": "取消",
			"tools.cancelledNote": "已取消:完成的条目保留结果,其余已跳过。",
			"tools.kind.cancelled": "已取消",
			"tools.kind.skipped": "已跳过",
			"tools.kind.timeout": "超时",
			"tools.kind.network": "网络失败",
			"tools.resultOk": "succeeded",
			"tools.resultFail": "failed",
			"tools.installing": "Installing…",
			"tools.updating": "Updating…",
			"variant.label": "The four \"· Git Bash\" variant presets",
			"variant.hint": "Off by default: the four OFFICIAL presets get Git Bash through the inline tool patch and the roster stays official. On: register the four variants (standard/minimal/ptc/cordis · Git Bash) and stop patching the official presets — the two are exclusive. A session pinned to a variant id must re-select a preset after upgrading with the switch off. Applies to new sessions.",
			"experimental.label": "Experimental native execution / fail-closed",
			"experimental.hint": "Default ON: refuse Windows Git Bash in restricted or unresolved access modes and offer gitbash_native / gitbash_to_native_path. Changes apply to subsequent calls in existing sessions. OFF hides and disables both tools and restores legacy explicitly UNCONFINED Bash; shell file-write restrictions are NOT enforced. To keep refusal enabled, select danger-full-access in the session access-mode control yourself.  ⚠ Tool-face visibility: a saved change reaches a running session only after a DSH restart; the native tools' execution gate still follows the current switch immediately.",
			"pathTool.label": "Path tool (gitbash_to_native_path)",
			"pathTool.hint": "On by default: registers gitbash_to_native_path alongside Experimental native execution to convert /c/... paths to Windows form. Turning this off hides and disables only this tool; gitbash_native and the fail-closed refusal stay governed by the switch above. Changes apply to subsequent calls immediately; tool-face visibility updates after restarting DSH.",
			"gptc.label": "Global PTC SDK (restart to apply)",
			"gptc.hint": "Off by default. Writes the profile patch: native off and ptc on, so agents without an explicitly scoped native executor use the run_code SDK, with Git Bash and no separate pwsh. Takes effect after a DSH restart. preset-minimal is NOT supported: its complete persona erases the SDK; maintain your own preset override for minimal. OFF, disable, or uninstall lifts only rows written by this switch and left unchanged; handwritten or later-edited rows, including comments, are preserved.",
			"gptc.manualHint": "Note: if PTC still runs after OFF, the two executor rows in the profile patch were edited and kept; inspect those rows or the kept-user-choice / lifted-partial entries in the host log.",
			"pwsh.label": "pwsh tool (official PowerShell)",
			"pwsh.hint": "Off by default: when on, the host's official pwsh tool becomes visible to sessions — REAL PowerShell (the official resolver prefers PowerShell 7 automatically) for Windows-native work (registry/services/WMI). Off (the default) hides it and keeps the host bash-first. Nothing extra to install; the retired PowerShell 7 side-channel tool is gone. Commands still prefer the bash tool.  ⚠ Tool-face visibility: a saved change reaches a running session only after a DSH restart; tools are never dropped mid-session.",
			"fctx.label": "FastCtx file tools (gb_*)",
			"fctx.hint": "Off by default since v0.39.4 (deprecated; re-enable explicitly): publishes gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: batched reads with a token budget, encoding detection). ADDITIONS to the official read/grep/glob/edit — the official tools keep the file sandbox and stay the default. Stands down automatically when dsh-ops is installed.",
		};

		/* Third-language dictionaries: one entry per language, each preceded
		   by a locale marker line the smoke test slices on. Adding a language is
		   one entry here and nothing else — the dictionaries also ride the
		   ctx.locale.register call below, so host-side consumers read the same
		   copy the card does. Every key set MUST equal zh's exactly: a missing
		   key falls back to English silently and the card looks half-translated.
		   zh-hk and zh-mo ship one Cantonese-flavoured copy; zh-tw carries the
		   Taiwan wording. */
		var LOCALES = {
			/* locale: ar */
			"ar": {
				"title": "لهجة مسارات Git Bash",
				"cardDesc": "صيغة مسار POSIX موحّدة /c/ لكل الأدوات (مُفعَّلة افتراضيًا)",
				"state.label": "الحالة الحالية",
				"state.on": "مُفعَّلة",
				"state.off": "مُعطَّلة",
				"switch.on": "تفعيل",
				"switch.off": "تعطيل",
				"error": "فشل الكتابة",
				"hint": "عند التفعيل: تستخدم كل الأدوات (أوامر bash و workdir، ومعاملات المسار في read/write/edit/read_image/glob/grep و present) مسارات POSIX من جذر قرص MSYS (/c/Users/...)؛ وعادات bash الأصلية — ~ للمجلد الرئيسي و /tmp و /dev/null و /usr — تعمل في كل أداة تمامًا كما تحلّها bash نفسها، ويتولّى المضيف ترجمة حقول المسار تلقائيًا. عند التعطيل يعود السلوك الأصلي لـ dsh (مسارات Windows لأدوات الملفات). يبقى bash دائمًا Git Bash ما دامت الإضافة مثبَّتة؛ هذا المفتاح لا يحكم سوى لهجة المسارات بين الأدوات.",
				"sec.mode": "الوضع",
				"sec.inline": "الأدوات المضمنة",
				"sec.executor": "المنفّذ",
				"sec.peer": "تكامل الإضافات",
				"sec.dialect": "لهجة المسارات",
				"sec.terminal": "الطرفية",
				"mnts.label": "التركيبات الافتراضية للمسارات",
				"mnts.hint": "عادات bash الأصلية — ~ و /tmp و /usr — تُحل عبر جدول تحميلات Git Bash في كل أداة؛ الإيقاف يعني جذور الأقراص /c/ فقط.",
				"errs.label": "ترجمة مسارات الأخطاء",
				"errs.hint": "مسارات Windows في أخطاء أدوات الملفات و run_code تُعاد بصيغة /c/ — بما فيها الرسالة التي يلتقطها البرنامج — مع إرشاد NUL؛ الإيقاف يحتفظ بالنص الأصلي.",
				"split.label": "تقسيم نمط glob المطلق",
				"split.hint": "نمط glob المطلق يُقسم إلى path + نمط نسبي؛ الإيقاف يمرره كما هو.",
				"code.label": "مسارات برامج run_code",
				"code.strict": "صارم (Strict)",
				"code.legacy": "قديم (Legacy)",
				"code.hint": "يحافظ وضع Strict الافتراضي على نصوص TypeScript. ⚠ يحوّل وضع Legacy النصوص التي تشبه مسارات MSYS وقد يغيّر مسارات عناوين URL أو عبارات البحث بالخطأ.",
				"temp.label": "مجلد run_code المؤقت",
				"temp.hint": "يُعيّن فقط قيم TEMP/TMP المفقودة. يتبع إعداد codePaths السابق (مفعّل افتراضيًا) حتى تغيّره. لإبقاء الشفرة كما هي اختر Strict وعطّل هذا الخيار.",
				"bashmiss.title": "لم يُعثر على Git Bash — لا يمكن تنفيذ الأوامر",
				"bashmiss.body": "هذه الإضافة تقبل فقط bash المرفق مع Git for Windows (ولا تقبل bash الخاص بـ WSL أو MSYS2 أو Cygwin)، ولا ترجع أبدًا إلى PowerShell/cmd — لذلك تُبلغ عن الفشل بدل استبداله بصمت. أدخل المسار الكامل لـ bash.exe أدناه أو ثبّت Git for Windows أولًا.",
				"bashmiss.tried": "تم فحص هذه المواقع بالترتيب (ورُفضت جميعها):",
				"bashmiss.download": "تنزيل Git for Windows",
				"bashmiss.where": "يمكنك أيضًا تعبئة هذا لاحقًا من «الإعدادات → الإضافات → dsh-gitbash-shell → مسار Git Bash»؛ وسجل تشغيل المضيف يحمل نفس قائمة الفحص.",
				"bashmiss.close": "إغلاق",
				"sub.label": "استخدام الوكلاء الفرعيين لـ Git Bash",
				"sub.hint": "مُفعَّل (افتراضيًا): يحصل الوكلاء الفرعيون وأعضاء الفريق — بما في ذلك المتداخلون — على لهجة المطالبة وترجمة مسارات الوسائط وصدى النتائج وحقيقة DSH_PATH_DIALECT نفسها التي يحصل عليها الوكيل الرئيسي. عند الإيقاف تُطبَّق هذه على الوكيل الرئيسي فقط ويعمل الوكلاء المفوَّضون بدلالات الصدفة الرسمية (دون إعادة كتابة المطالبة أو ترجمة المسارات). لاحظ أن dsh يملك مُنفِّذ صدفة واحدًا لكل عملية، لذا يبقى ثنائي Git Bash عامًّا؛ هذا المفتاح يحكم طبقتي اللهجة والترجمة.",
				"local.label": "أدوات محلية",
				"local.hint": "تُترجم وسائط المسار فقط للأدوات التي تعمل على هذا الجهاز (أدوات الملفات والصدفة الرسمية وجسور ops_ وgb_ مضمنة). الأدوات التي تمرر المسارات إلى WSL أو SSH أو الحاويات أو جهاز آخر تستلمها دون تغيير؛ أضف الأسماء أو أنماط prefix* هنا مفصولة بفواصل أو مسافات.",
				"term.label": "تبنّي طرفية الشريط الجانبي",
				"term.hint": "مُفعَّل افتراضيًا: على Windows يُضبط shell الخاص بـ«الطرفية الجديدة» الرسمية على Git Bash المكتشف (يُكتب في صف terminal-controller الرسمي عبر محرر الإعدادات الرسمي). بدونه يبدأ dsh الطرفية بالـ shell الافتراضي للبيئة، وغالبًا ما يكون bash في PATH هو مشغّل WSL فتعمل الطرفية الجديدة على Ubuntu. لا يُكتب إلا عندما لا يملك ذلك الصف shell خاصًا به؛ ولا يُستبدل اختيار صريح أبدًا، بل يُسجَّل سطر في سجل المضيف. الطرفيات الجديدة تسري فورًا، والمفتوحة تبقى كما هي. ملاحظة: إيقاف هذا المفتاح يمنع الكتابات المستقبلية فقط ولا يحذف حقل shell المكتوب بالفعل في إعدادات الملف الشخصي؛ لاستعادة الأصل تمامًا احذف حقل shell من صف terminal-controller في patch الملف الشخصي ثم أعد تشغيل DSH.",
				"eol.label": "نهايات أسطر Git (مطابقة لينكس)",
				"eol.hint": "أوامر git التي يشغّلها النموذج تتبع سلوك لينكس: core.autocrlf=input و core.eol=lf؛ لا يتأثر طرفيتك ولا ملف .gitattributes للمستودع.",
				"bash.label": "مسار Git Bash",
				"bash.hint": "المسار الكامل لنسخة bash.exe مخصصة؛ فارغ = اكتشاف تلقائي.",
				"bash.saveFailed": "لم يُطبَّق الحفظ: رفض المضيف هذه الكتابة — تحقق من وجود المسار وأنه bash الخاص بـ Git for Windows، أو راجع سجل المضيف",
				"bash.save": "حفظ",
				"bash.saved": "تم الحفظ",
				"init.label": "سكربت تهيئة bash",
				"init.hint": "فارغ = معطّل. عند إدخال مسار سكربت، يقوم كل أمر bash تشغّله الإضافة بتحميله أولًا عبر آلية BASH_ENV الأصلية في bash — المكان المناسب لتهيئة fnm/nvm (اكتب فيه eval \"$(fnm env)\" ليظهر node/npm في كل أمر). أي إخراج من السكربت يظهر ضمن مخرجات الأمر، لذا لا تستخدم echo فيه. يسري فورًا دون إعادة تشغيل.",
				"adopt.label": "تبنّي طرفية الشريط الجانبي",
				"adopt.hint": "عند التفعيل (افتراضي) تُكتب Git Bash كـ shell لطرفية dsh-better-sidebar؛ وعند التعطيل تُستعاد القيمة السابقة ولا تُلمس القيمة المختارة يدويًا أبدًا. أداة bash الخاصة بالنموذج لا تتأثر — الإضافة نفسها توفرها.",
				"sec.dedupe": "إزالة التكرار مع وضع PTC الإبداعي",
				"dedupe.label": "عنصر «وضع الإبداع · Git Bash» المكرر",
				"dedupe.hint": "عند تثبيت dsh-ptc-cordis-preset معًا، يكون «وضع PTC الإبداعي» لديه بالفعل نسخة Git Bash في إطار الربط، فيشير هو و«وضع الإبداع · Git Bash» في هذه الإضافة إلى الشيء نفسه. عند تفعيل إزالة التكرار تتوقف هذه الإضافة عن تسجيل ذلك العنصر (عنصر أقل في القائمة)؛ والمعطَّل افتراضيًا يُبقي المتغيّرات الأربعة كما هي. هذا المفتاح هو نفسه المفتاح الموجود على بطاقة إعدادات الطرف الآخر — الجانبان يتشاركان الحالة نفسها، وأي تغيير في أحد الجانبين يُزامَن فورًا مع الآخر. يظهر فقط عندما يكون dsh-ptc-cordis-preset مثبَّتًا.",
				"sec.diag": "التشخيص والمخرجات المؤقتة",
				"diag.unknown": "غير معروف",
				"diag.access": "الصلاحيات",
				"diag.tools": "المسجّل / الظاهر في الجذر (عدد الوكلاء)",
				"diag.jobs": "المهام (جارية / منتهية)",
				"diag.space": "المخرجات المؤقتة (محفوظ / محجوز / حصة)",
				"diag.writers": "كتابة نشطة / مرات التقييد",
				"diag.preview": "معاينة التنظيف (محمي / منتهي الصلاحية / قابل للاسترداد)",
				"diag.copy": "نسخ التقرير المنقّح",
				"diag.copied": "تم النسخ",
				"diag.failed": "تعذّر النسخ",
				"diag.quota": "الحصة (MiB)",
				"diag.hours": "الاحتفاظ (ساعات)",
				"diag.all": "حفظ المخرجات القصيرة لمهام المقدمة أيضًا",
				"diag.note": "حتى عند تعطيل هذا الخيار، تحاول مهام الخلفية، بما فيها المهام المنقولة إليها بعد انتهاء المهلة، حفظ stdout وstderr ضمن الحصة. إذا كانت الحصة صفرًا، فلن تُحفظ ملفات جديدة. تخص الإحصاءات التفعيل الحالي فقط. انتهاء المدة للتنبيه فقط ولا تُحذف الملفات تلقائيًا.",
				"sec.tools": "أدوات الطرفية",
				"tools.hint": "يثبّت أدوات سطر أوامر شائعة من مصدر winget الرسمي. لا يُعاد تثبيت أي أداة موجودة أصلًا، ولا تُرقّى سلسلة أدوات يوفّرها LLVM أو WinLibs أو ما شابه — يُعرض مصدرها فقط.",
				"tools.refresh": "تحديث الحالة",
				"tools.run": "تثبيت / ترقية المحدد",
				"tools.selectMissing": "تحديد القابل للتثبيت",
				"tools.loading": "جارٍ الفحص…",
				"tools.nowinget": "لم يُعثر على winget، فلا يمكن التثبيت أو الترقية. يأتي مع Windows 10 إصدار 1809 وما بعده؛ حدّث «مثبّت التطبيقات» من متجر Microsoft.",
				"tools.state.missing": "غير مثبَّت",
				"tools.state.external": "موجود (مصدر آخر)",
				"tools.state.managed": "ترقية متاحة",
				"tools.state.current": "محدَّث",
				"tools.adminHint": "يتطلب صلاحيات المسؤول: ستظهر نافذة UAC — أكّدها على هذا الجهاز",
				"tools.working": "جارٍ العمل",
				"tools.cancel": "إلغاء",
				"tools.cancelledNote": "تم الإلغاء: تحتفظ الإدخالات المكتملة بنتائجها، وتخطّي الباقي.",
				"tools.kind.cancelled": "أُلغي",
				"tools.kind.skipped": "تم التخطي",
				"tools.kind.timeout": "انتهت المهلة",
				"tools.kind.network": "فشل الشبكة",
				"tools.resultOk": "نجح",
				"tools.resultFail": "فشل",
				"tools.installing": "جارٍ التثبيت…",
				"tools.updating": "جارٍ الترقية…",
			"variant.label": "الأنماط الأربعة «· Git Bash»",
			"variant.hint": "معطَّل افتراضيًا: تحصل الأنماط الرسمية الأربعة على Git Bash عبر ترقيع الأدوات داخل العملية وتبقى القائمة رسمية. عند التفعيل تُسجَّل الأنماط الأربعة المتغيّرة وتتوقف ترقيع الأنماط الرسمية — الاثنان حصريان متباددان. الجلسة المثبَّتة على معرّف متغيّر تحتاج إعادة اختيار بعد الترقية مع بقاء المفتاح معطَّلًا.",
			"experimental.label": "التنفيذ الأصلي التجريبي / الرفض الآمن",
			"experimental.hint": "مفعّل افتراضيًا: يرفض Git Bash على Windows في أوضاع الوصول المقيّدة أو غير المحدّدة، ويتيح gitbash_native وgitbash_to_native_path. يسري التغيير على الاستدعاءات التالية في الجلسات الحالية. إيقافه يخفي الأداتين ويعطّلهما، ويعيد سلوك Bash القديم المعلن بأنه UNCONFINED: لا تُفرض قيود كتابة الملفات عبر shell. للإبقاء على الرفض الآمن، اختر بنفسك danger-full-access من عنصر التحكم في وضع وصول الجلسة.",
			"pathTool.label": "أداة المسارات (gitbash_to_native_path)",
			"pathTool.hint": "مُفعَّلة افتراضيًا: تُسجِّل gitbash_to_native_path مع التنفيذ الأصلي التجريبي لتحويل المسارات بصيغة ‎/c/... إلى مسارات Windows. إيقافها يخفي ويعطّل هذه الأداة وحدها؛ يبقى gitbash_native ورفض fail-closed تحت تحكّم المفتاح أعلاه. تسري التغييرات على الاستدعاءات اللاحقة فورًا؛ ويظهر تحديث سطح الأدوات بعد إعادة تشغيل DSH.",
			"gptc.label": "PTC SDK العام (يسري بعد إعادة التشغيل)",
			"gptc.hint": "معطّل افتراضيًا. يكتب في profile patch: إيقاف native وتشغيل ptc، بحيث يستخدم العملاء دون native executor محدد النطاق run_code SDK مع Git Bash ودون pwsh مستقل. يسري بعد إعادة تشغيل DSH. لا يدعم preset-minimal: فـ complete persona يمحو SDK؛ صُن تجاوز preset الخاص بك لـ minimal. عند الإيقاف أو التعطيل أو الإزالة، تُسحب فقط الصفوف التي كتبها هذا المفتاح ولم تتغير؛ أما الصفوف المكتوبة يدويًا أو المعدلة لاحقًا، بما فيها التعليقات، فتبقى.",
			"gptc.manualHint": "ملاحظة: إذا ظل PTC يعمل بعد الإيقاف، فهذا يعني أن صفّي executor في profile patch قد عُدّلا واحتُفظ بهما؛ افحص هذين الصفين أو ابحث عن kept-user-choice / lifted-partial في سجل المضيف.",
			"pwsh.label": "أداة pwsh (PowerShell الرسمية)",
			"pwsh.hint": "مُعطَّلة افتراضيًا: عند التفعيل تصبح أداة pwsh الرسمية للمضيف مرئية للجلسات — وهي PowerShell حقيقية (يفضِّل المُحلِّل الرسمي PowerShell 7 تلقائيًا) لأعمال Windows الأصلية (السجل/الخدمات/WMI). وعند الإيقاف (الافتراضي) تُخفى الأداة ويبقى المضيف يفضِّل bash. لا حاجة لتثبيت أي شيء إضافي؛ أداة PowerShell 7 الجانبية القديمة أُوقفت مع المعمارية الجديدة. مرِّر الأوامر عبر أداة bash كالمعتاد.",
			"fctx.label": "أدوات ملفات FastCtx (gb_*)",
			"fctx.hint": "مُعطَّلة افتراضيًا (مهجورة منذ v0.39.4؛ يمكن تفعيلها صراحةً): تنشر gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: قراءات دفعية بميزانية رموز وكشف ترميز). إضافة إلى read/grep/glob/edit الرسمية التي تحتفظ بصندوق الرمل وتبقى الافتراض؛ تتوقف تلقائيًا عند تثبيت dsh-ops.",
			},
			/* locale: de */
			"de": {
				"title": "Git-Bash-Pfaddialekt",
				"cardDesc": "Eine einheitliche /c/-POSIX-Pfadform für alle Tools (standardmäßig an)",
				"state.label": "Aktueller Status",
				"state.on": "Aktiviert",
				"state.off": "Deaktiviert",
				"switch.on": "Aktivieren",
				"switch.off": "Deaktivieren",
				"error": "Schreiben fehlgeschlagen",
				"hint": "Aktiviert: Alle Tools (bash-Befehle und workdir sowie Pfadargumente von read/write/edit/read_image/glob/grep und present) verwenden POSIX-Pfade ab der MSYS-Laufwerkswurzel (/c/Users/...); bash-eigene Gewohnheiten — ~ für das Home-Verzeichnis, /tmp, /dev/null, /usr — funktionieren in jedem Tool genau so, wie bash sie selbst auflöst, und der Host übersetzt die Pfadfelder automatisch. Deaktiviert stellt das dsh-native Verhalten wieder her (Windows-Pfade für Dateitools). Bash ist bei installiertem Plugin immer Git Bash; dieser Schalter steuert nur den Pfaddialekt zwischen den Tools.",
				"sec.mode": "Modus",
				"sec.inline": "Inline-Werkzeuge",
				"sec.executor": "Executor",
				"sec.peer": "Plugin-Integrationen",
				"sec.dialect": "Pfaddialekt",
				"sec.terminal": "Terminal",
				"mnts.label": "Virtuelle Pfad-Mounts",
				"mnts.hint": "Bash-eigene Gewohnheiten — ~ Home, /tmp, /usr — werden über die Git-Bash-Mount-Tabelle in jedem Tool aufgelöst; aus = nur /c/-Laufwerkswurzeln.",
				"errs.label": "Fehlerpfad-Übersetzung",
				"errs.hint": "Windows-Pfade in Fehlern von Dateitools und run_code werden zu /c/ zurückgeschrieben — auch die im Programm gefangene Meldung; aus erhält den Originaltext.",
				"split.label": "Glob-Absolutmuster-Split",
				"split.hint": "Ein absolutes Glob-Muster zerfällt in Pfad + relatives Muster; aus übergibt es unverändert.",
				"code.label": "Pfade in run_code-Programmen",
				"code.strict": "Strikt (Strict)",
				"code.legacy": "Bisherig (Legacy)",
				"code.hint": "Strict (Standard) lässt TypeScript-Zeichenketten unverändert. ⚠ Legacy wandelt Zeichenketten um, die wie MSYS-Pfade aussehen, und kann dabei Routen oder Suchbegriffe verfälschen.",
				"temp.label": "Temporärer Ordner für run_code",
				"temp.hint": "Ergänzt nur fehlende TEMP/TMP-Werte. Ohne eigene Auswahl gilt die alte Einstellung codePaths (standardmäßig an). Für unveränderten Quellcode Strict wählen und diese Option ausschalten.",
				"bashmiss.title": "Git Bash nicht gefunden — Befehle können nicht laufen",
				"bashmiss.body": "Dieses Plugin akzeptiert nur die mit Git for Windows gelieferte bash (WSL-, MSYS2- und Cygwin-bash werden abgelehnt) und fällt nie auf PowerShell/cmd zurück — es meldet den Fehler, statt still etwas Lauffähiges einzusetzen. Trage unten den vollständigen Pfad zu bash.exe ein oder installiere zuerst Git for Windows.",
				"bashmiss.tried": "Der Reihe nach geprüft (alle abgelehnt):",
				"bashmiss.download": "Git for Windows herunterladen",
				"bashmiss.where": "Du kannst das später auch unter „Einstellungen → Plugins → dsh-gitbash-shell → Git-Bash-Pfad“ eintragen; das Startprotokoll des Hosts enthält dieselbe Liste.",
				"bashmiss.close": "Schließen",
				"sub.label": "Subagenten/Teammitglieder nutzen Git Bash",
				"sub.hint": "An (Standard): Subagenten und Teammitglieder — auch verschachtelte — erhalten denselben Prompt-Dialekt, dieselbe Pfadargument-Übersetzung, dieselbe Ergebnisanzeige und dieselbe DSH_PATH_DIALECT-Tatsache wie der Hauptagent. Aus: Das gilt nur für den Hauptagenten, delegierte Agenten laufen mit den offiziellen Shell-Semantiken (keine Prompt-Umschreibung, keine Pfadübersetzung). Beachte: dsh hat genau einen Shell-Executor pro Prozess, das Git-Bash-Binary bleibt also global; dieser Schalter steuert die Dialekt-/Übersetzungsschichten.",
				"local.label": "Lokale Tools",
				"local.hint": "Pfadargumente werden nur für Tools übersetzt, die auf DIESEM Rechner laufen (offizielle Datei- und Shell-Tools sowie die ops_- und gb_-Brücken sind eingebaut). Tools, die Pfade an WSL, SSH, Container oder einen anderen Rechner weiterreichen, erhalten sie unverändert; hier Namen oder prefix*-Muster ergänzen, durch Kommas oder Leerzeichen getrennt.",
				"term.label": "Seitenleisten-Terminal übernehmen",
				"term.hint": "Standardmäßig an: Unter Windows wird die Shell des offiziellen „Neuen Terminals“ auf die erkannte Git Bash gesetzt (geschrieben in die offizielle terminal-controller-Zeile über den offiziellen Konfigurationseditor). Ohne das startet dsh das Terminal mit der Umgebungs-Standardshell, und das bash im PATH ist oft der WSL-Starter — das neue Terminal läuft dann unter Ubuntu. Geschrieben wird nur, wenn diese Zeile KEINE eigene Shell hat; eine ausdrückliche Wahl wird nie überschrieben, sondern nur im Host-Protokoll vermerkt. Neue Terminals übernehmen es sofort, bereits offene behalten ihre Shell. Hinweis: Dieser Schalter verhindert nur KÜNFTIGE Schreibvorgänge — ein bereits in die Profilkonfiguration geschriebenes shell-Feld wird nicht entfernt. Für den exakten Originalzustand das shell-Feld in der terminal-controller-Zeile des Profil-Patchs löschen und DSH neu starten.",
				"eol.label": "Git-Zeilenenden (Linux-gleich)",
				"eol.hint": "Vom Modell ausgeführte git-Befehle verhalten sich wie unter Linux: core.autocrlf=input, core.eol=lf. Dein eigenes Terminal und die .gitattributes eines Repos bleiben unberührt.",
				"bash.label": "Git-Bash-Pfad",
				"bash.hint": "Vollständiger Pfad einer benutzerdefinierten bash.exe; leer = automatische Erkennung.",
				"bash.saveFailed": "Speichern ohne Wirkung: Der Host hat den Schreibvorgang abgelehnt — prüfe, ob der Pfad existiert und zu Git for Windows gehört, oder lies das Host-Protokoll",
				"bash.save": "Speichern",
				"bash.saved": "Gespeichert",
				"init.label": "Bash-Init-Skript",
				"init.hint": "Leer = aus. Mit einem Skriptpfad lädt jeder von diesem Plugin ausgeführte Bash-Befehl es zuerst über die BASH_ENV-Mechanik von bash — der richtige Ort für fnm/nvm-Initialisierung (dort eval \"$(fnm env)\" eintragen, dann ist node/npm bei jedem Befehl sichtbar). Ausgaben des Skripts landen in der Befehlsausgabe, daher kein echo darin. Gilt sofort, kein Neustart nötig.",
				"adopt.label": "Sidebar-Terminal übernehmen",
				"adopt.hint": "Ein (Standard) schreibt Git Bash als Shell des dsh-better-sidebar-Terminals; Aus stellt den vorherigen Wert wieder her und fasst nie eine manuell gewählte Einstellung an. Das bash-Werkzeug des Modells bleibt unberührt — das liefert das Plugin selbst.",
				"sec.dedupe": "Deduplizierung mit dem PTC-Kreativmodus",
				"dedupe.label": "Doppelter Eintrag „Kreativmodus · Git Bash“",
				"dedupe.hint": "Ist dsh-ptc-cordis-preset mitinstalliert, ist dessen „PTC-Kreativmodus“ durch die Verknüpfung bereits die Git-Bash-Fassung und zeigt damit auf dasselbe wie der „Kreativmodus · Git Bash“ dieses Plugins. Mit aktiver Deduplizierung registriert dieses Plugin den eigenen Eintrag nicht mehr (ein Eintrag weniger im Verzeichnis); standardmäßig aus, die vier Varianten bleiben unverändert. Dieser Schalter ist derselbe Schalter auf der Einstellungskarte der Gegenseite — beide Seiten teilen einen Zustand, eine Änderung auf einer Seite erreicht die andere sofort. Nur sichtbar, solange dsh-ptc-cordis-preset installiert ist.",
				"sec.diag": "Diagnose und temporäre Ausgaben",
				"diag.unknown": "Unbekannt",
				"diag.access": "Zugriff",
				"diag.tools": "Registriert / auf oberster Ebene sichtbar (Agenten)",
				"diag.jobs": "Aufträge (laufend / beendet)",
				"diag.space": "Temporär (gespeichert / reserviert / Limit)",
				"diag.writers": "Aktive Schreiber / Begrenzungen",
				"diag.preview": "Bereinigungsvorschau (geschützt / abgelaufen / freigebbar)",
				"diag.copy": "Bereinigten Bericht kopieren",
				"diag.copied": "Kopiert",
				"diag.failed": "Kopieren fehlgeschlagen",
				"diag.quota": "Limit (MiB)",
				"diag.hours": "Aufbewahrung (Stunden)",
				"diag.all": "Auch kurze Ausgaben von Vordergrundprozessen speichern",
				"diag.note": "Auch bei deaktivierter Option versuchen Hintergrundaufträge, stdout und stderr innerhalb des Limits zu speichern. Das gilt auch nach einem Wechsel in den Hintergrund wegen Zeitüberschreitung. Bei Limit 0 werden keine neuen Dateien gespeichert. Die Statistik gilt nur für diese Aktivierung. Der Ablauf ist ein Hinweis. Dateien werden nicht automatisch gelöscht.",
				"sec.tools": "Terminal-Werkzeuge",
				"tools.hint": "Installiert gängige Kommandozeilen-Werkzeuge aus der offiziellen winget-Quelle. Bereits Vorhandenes wird nie erneut installiert, und eine Toolchain von LLVM, WinLibs o. Ä. wird nie aktualisiert — ihre Herkunft wird nur angezeigt.",
				"tools.refresh": "Status aktualisieren",
				"tools.run": "Ausgewählte installieren / aktualisieren",
				"tools.selectMissing": "Installierbare auswählen",
				"tools.loading": "Prüfe…",
				"tools.nowinget": "winget wurde nicht gefunden, es kann nichts installiert oder aktualisiert werden. Es ist ab Windows 10 1809 enthalten; „App-Installer“ im Microsoft Store aktualisieren.",
				"tools.state.missing": "Nicht installiert",
				"tools.state.external": "Vorhanden (andere Quelle)",
				"tools.state.managed": "Update verfügbar",
				"tools.state.current": "Aktuell",
				"tools.adminHint": "Erfordert Administratorrechte: Ein UAC-Fenster erscheint — bitte an diesem Rechner bestätigen",
				"tools.working": "Läuft",
				"tools.cancel": "Abbrechen",
				"tools.cancelledNote": "Abgebrochen: abgeschlossene Einträge behalten ihr Ergebnis, der Rest wurde übersprungen.",
				"tools.kind.cancelled": "Abgebrochen",
				"tools.kind.skipped": "Übersprungen",
				"tools.kind.timeout": "Timeout",
				"tools.kind.network": "Netzwerkfehler",
				"tools.resultOk": "erfolgreich",
				"tools.resultFail": "fehlgeschlagen",
				"tools.installing": "Wird installiert…",
				"tools.updating": "Wird aktualisiert…",
			"variant.label": "Die vier „· Git Bash“-Varianten",
			"variant.hint": "Standardmäßig aus: Die vier OFFIZIELLEN Presets bekommen Git Bash durch den Inline-Tool-Patch, die Liste bleibt offiziell. Ein: Registriert die vier Varianten und stoppt das Patchen der offiziellen Presets — beides schließt sich aus. Eine am Varianten-Id festhängende Sitzung muss nach dem Upgrade neu wählen. Gilt für neue Sitzungen.",
			"experimental.label": "Experimentelle native Ausführung / sichere Ablehnung",
			"experimental.hint": "Standardmäßig EIN: Windows Git Bash wird bei eingeschränktem oder ungeklärtem Zugriffsmodus abgelehnt; gitbash_native und gitbash_to_native_path werden angeboten. Änderungen gelten für nachfolgende Aufrufe bestehender Sitzungen. AUS blendet beide Tools aus und deaktiviert sie; Bash kehrt zum ausdrücklich UNCONFINED gekennzeichneten Verhalten zurück, ohne Schreibbeschränkungen der Shell. Um die sichere Ablehnung beizubehalten, wählen Sie selbst danger-full-access in der Zugriffsmodus-Steuerung der Sitzung.",
			"pathTool.label": "Pfadwerkzeug (gitbash_to_native_path)",
			"pathTool.hint": "Standardmäßig an: registriert gitbash_to_native_path zusammen mit der experimentellen nativen Ausführung, um /c/...-Pfade in Windows-Pfade umzuwandeln. Ausschalten blendet nur dieses Werkzeug aus und deaktiviert es; gitbash_native und die fail-closed-Ablehnung bleiben beim Schalter oben. Änderungen wirken sofort auf folgende Aufrufe; die Werkzeugliste aktualisiert sich nach einem DSH-Neustart.",
			"gptc.label": "Globales PTC SDK (nach Neustart wirksam)",
			"gptc.hint": "Standardmäßig aus. Schreibt in den Profile-Patch: native aus und ptc an; Agents ohne explizit begrenzten nativen Executor nutzen das run_code SDK mit Git Bash und ohne separates pwsh. Wirksam nach einem DSH-Neustart. preset-minimal wird NICHT unterstützt: dessen complete persona löscht das SDK; pflege für minimal einen eigenen Preset-Override. Aus, Deaktivieren oder Deinstallieren entfernt nur unveränderte Zeilen dieses Schalters; handgeschriebene oder später bearbeitete Zeilen, einschließlich Kommentaren, bleiben erhalten.",
			"gptc.manualHint": "Hinweis: Läuft PTC nach dem Ausschalten weiter, wurden die beiden Executor-Zeilen im Profile-Patch bearbeitet und behalten; prüfe diese Zeilen oder kept-user-choice / lifted-partial im Host-Log.",
			"pwsh.label": "pwsh-Werkzeug (offizielles PowerShell)",
			"pwsh.hint": "Standardmäßig aus: Beim Einschalten wird das offizielle pwsh-Werkzeug des Hosts für Sitzungen sichtbar — ECHTES PowerShell (der offizielle Resolver bevorzugt PowerShell 7 automatisch) für Windows-natives Arbeiten (Registry/Dienste/WMI). Im Aus-Zustand (der Standard) bleibt es verborgen und der Host bleibt bash-first. Nichts zusätzlich zu installieren; das alte PowerShell-7-Seitenkanal-Werkzeug ist mit der neuen Architektur entfallen. Befehle laufen weiterhin bevorzugt über das bash-Werkzeug.",
			"fctx.label": "FastCtx-Dateiwerkzeuge (gb_*)",
			"fctx.hint": "Standardmäßig aus (seit v0.39.4 veraltet; explizit aktivierbar): Veröffentlicht gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: stapelweise Lesevorgänge mit Token-Budget, Kodierungserkennung). ERGÄNZUNGEN zu read/grep/glob/edit — die offiziellen Werkzeuge behalten die Datei-Sandbox und bleiben Standard. Weicht automatisch zurück, wenn dsh-ops installiert ist.",
			},
			/* locale: fr */
			"fr": {
				"title": "Dialecte de chemins Git Bash",
				"cardDesc": "Une forme de chemin POSIX /c/ unique pour tous les outils (activée par défaut)",
				"state.label": "État actuel",
				"state.on": "Activé",
				"state.off": "Désactivé",
				"switch.on": "Activer",
				"switch.off": "Désactiver",
				"error": "échec de l'écriture",
				"hint": "Activé : tous les outils (commandes bash et workdir, arguments de chemin de read/write/edit/read_image/glob/grep et de present) utilisent des chemins POSIX à racine de lecteur MSYS (/c/Users/...) ; les habitudes natives de bash — ~ pour le dossier personnel, /tmp, /dev/null, /usr — fonctionnent dans chaque outil exactement comme bash les résout lui-même, et l'hôte traduit les champs de chemin automatiquement. Désactivé rétablit le comportement natif de dsh (chemins Windows pour les outils de fichiers). Bash reste toujours Git Bash tant que le plugin est installé ; ce commutateur ne régit que le dialecte de chemins entre outils.",
				"sec.mode": "Mode",
				"sec.inline": "Outils en ligne",
				"sec.executor": "Exécuteur",
				"sec.peer": "Intégrations de plugins",
				"sec.dialect": "Dialecte de chemins",
				"sec.terminal": "Terminal",
				"mnts.label": "Montages de chemins virtuels",
				"mnts.hint": "Les habitudes natives de bash — ~ home, /tmp, /usr — se résolvent via la table de montages de Git Bash dans chaque outil ; désactivé = racines /c/ uniquement.",
				"errs.label": "Traduction des chemins d'erreur",
				"errs.hint": "Les chemins Windows dans les erreurs des outils fichiers et de run_code sont réécrits en /c/ — y compris le message capturé par le programme ; désactivé conserve le texte brut.",
				"split.label": "Découpage des motifs glob absolus",
				"split.hint": "Un motif glob absolu se scinde en chemin + motif relatif ; désactivé le passe tel quel.",
				"code.label": "chemins dans les programmes run_code",
				"code.strict": "Strict",
				"code.legacy": "Ancien mode (Legacy)",
				"code.hint": "Strict (par défaut) préserve les chaînes TypeScript. ⚠ Legacy convertit celles qui ressemblent à des chemins MSYS et risque de modifier des routes ou des termes de recherche par erreur.",
				"temp.label": "Dossier temporaire de run_code",
				"temp.hint": "Définit uniquement les valeurs TEMP/TMP manquantes. Sans choix explicite, l’ancien réglage codePaths s’applique (activé par défaut). Pour garder le code source intact, choisissez Strict et désactivez cette option.",
				"bashmiss.title": "Git Bash introuvable — les commandes ne peuvent pas s'exécuter",
				"bashmiss.body": "Ce plugin n'accepte que le bash fourni avec Git for Windows (les bash WSL, MSYS2 et Cygwin sont refusés) et ne retombe jamais sur PowerShell/cmd : il signale la panne au lieu de substituer discrètement un shell utilisable. Saisissez ci-dessous le chemin complet de bash.exe, ou installez d'abord Git for Windows.",
				"bashmiss.tried": "Emplacements testés dans l'ordre (tous refusés) :",
				"bashmiss.download": "Télécharger Git for Windows",
				"bashmiss.where": "Vous pourrez aussi le renseigner plus tard dans « Paramètres → Plugins → dsh-gitbash-shell → Chemin Git Bash » ; le journal de démarrage de l'hôte contient la même liste.",
				"bashmiss.close": "Fermer",
				"sub.label": "Les sous-agents utilisent Git Bash",
				"sub.hint": "Activé (par défaut) : les sous-agents et membres d'équipe — y compris imbriqués — reçoivent le même dialecte de prompt, la même traduction des chemins d'arguments, le même écho de résultat et le même fait DSH_PATH_DIALECT que l'agent principal. Désactivé : ces éléments ne s'appliquent qu'à l'agent principal et les agents délégués suivent les sémantiques de shell officielles (pas de réécriture du prompt, pas de traduction des chemins). À noter : dsh n'a qu'un seul exécuteur de shell par processus, le binaire Git Bash reste donc global ; cet interrupteur régit les couches de dialecte et de traduction.",
				"local.label": "Outils locaux",
				"local.hint": "Les chemins d'arguments ne sont traduits que pour les outils qui s'exécutent sur CETTE machine (les outils officiels de fichiers et de shell ainsi que les ponts ops_ et gb_ sont inclus). Les outils qui transmettent des chemins à WSL, SSH, un conteneur ou une autre machine les reçoivent inchangés ; ajoutez ici des noms ou des motifs prefix*, séparés par des virgules ou des espaces.",
				"term.label": "Adopter le terminal latéral",
				"term.hint": "Activé par défaut : sous Windows, le shell du « nouveau terminal » officiel est réglé sur le Git Bash détecté (écrit dans la ligne officielle terminal-controller via l'éditeur de configuration officiel). Sans cela, dsh démarre le terminal avec le shell par défaut de l'environnement, et le bash du PATH est souvent le lanceur WSL — le nouveau terminal tourne alors sous Ubuntu. L'écriture n'a lieu que si cette ligne n'a AUCUN shell propre ; un choix explicite n'est jamais écrasé, seulement consigné dans le journal de l'hôte. Les nouveaux terminaux en profitent immédiatement, ceux déjà ouverts gardent leur shell. Remarque : désactiver ce commutateur n'empêche que les écritures FUTURES — il ne supprime pas un champ shell déjà écrit dans la configuration du profil. Pour revenir exactement à l'état initial, supprimez le champ shell de la ligne terminal-controller du patch de profil puis redémarrez DSH.",
				"eol.label": "fins de ligne Git (comme Linux)",
				"eol.hint": "Les commandes git lancées par le modèle suivent le comportement Linux : core.autocrlf=input, core.eol=lf. Votre terminal et les .gitattributes du dépôt ne sont pas touchés.",
				"bash.label": "Chemin Git Bash",
				"bash.hint": "Chemin complet d'un bash.exe personnalisé ; vide = détection automatique.",
				"bash.saveFailed": "L’enregistrement n’a pas pris effet : l’hôte a refusé l’écriture — vérifiez que le chemin existe et correspond au bash de Git for Windows, ou consultez le journal de l’hôte",
				"bash.save": "Enregistrer",
				"bash.saved": "Enregistré",
				"init.label": "Script d'initialisation bash",
				"init.hint": "Vide = désactivé. Indiquez un chemin de script : chaque commande bash lancée par ce plugin le sourcera d'abord via le mécanisme BASH_ENV natif de bash — l'endroit idéal pour l'initialisation de fnm/nvm (y écrire eval \"$(fnm env)\" rend node/npm visible à chaque commande). Ce que le script imprime s'ajoute à la sortie de la commande : n'y mettez pas d'echo. Prise en compte immédiate, sans redémarrage.",
				"adopt.label": "Adopter le terminal latéral",
				"adopt.hint": "Activé (par défaut) : écrit Git Bash comme shell du terminal dsh-better-sidebar ; désactivé : restaure la valeur davant et ne touche jamais un choix manuel. Loutil bash du modèle nest pas concerné — le plugin le fournit lui-même.",
				"sec.dedupe": "Dédoublonnage avec le mode création PTC",
				"dedupe.label": "Entrée en double « mode création · Git Bash »",
				"dedupe.hint": "Lorsque dsh-ptc-cordis-preset est installé en même temps, son « mode création PTC » est déjà la version Git Bash grâce à l'appairage : lui et le « mode création · Git Bash » de ce plugin désignent la même chose. Une fois le dédoublonnage activé, ce plugin n'enregistre plus sa propre entrée (une entrée de moins dans le catalogue) ; désactivé par défaut, ce qui laisse les quatre variantes intactes. Cet interrupteur est exactement le même que sur la carte de réglages d'en face — les deux côtés partagent un seul état, toute modification d'un côté est synchronisée immédiatement de l'autre. Affiché uniquement lorsque dsh-ptc-cordis-preset est installé.",
				"sec.diag": "Diagnostic et sorties temporaires",
				"diag.unknown": "Inconnu",
				"diag.access": "Accès",
				"diag.tools": "Enregistrés / visibles à la racine (agents)",
				"diag.jobs": "Tâches (en cours / terminées)",
				"diag.space": "Stockage temporaire (écrit / réservé / quota)",
				"diag.writers": "Écritures actives / limitations",
				"diag.preview": "Aperçu du nettoyage (protégés / expirés / récupérable)",
				"diag.copy": "Copier le rapport expurgé",
				"diag.copied": "Copié",
				"diag.failed": "Échec de la copie",
				"diag.quota": "Quota (MiB)",
				"diag.hours": "Conservation (heures)",
				"diag.all": "Enregistrer aussi les sorties courtes au premier plan",
				"diag.note": "Même si cette option est désactivée, les tâches en arrière-plan, y compris après expiration du délai, tentent d’enregistrer stdout et stderr dans la limite du quota. Un quota nul empêche la création de fichiers. Statistiques de l’activation en cours uniquement. L’expiration est indicative. Aucun fichier n’est supprimé automatiquement.",
				"sec.tools": "Outils de terminal",
				"tools.hint": "Installe des outils en ligne de commande courants depuis la source winget officielle. Ce qui est déjà présent n'est jamais réinstallé, et une chaîne d'outils fournie par LLVM, WinLibs ou similaire n'est jamais mise à jour — son origine est simplement affichée.",
				"tools.refresh": "Actualiser",
				"tools.run": "Installer / mettre à jour la sélection",
				"tools.selectMissing": "Sélectionner les installables",
				"tools.loading": "Vérification…",
				"tools.nowinget": "winget est introuvable : rien ne peut être installé ni mis à jour. Il est fourni avec Windows 10 1809 et versions ultérieures ; mettez à jour « App Installer » dans le Microsoft Store.",
				"tools.state.missing": "Non installé",
				"tools.state.external": "Présent (autre source)",
				"tools.state.managed": "Mise à jour disponible",
				"tools.state.current": "À jour",
				"tools.adminHint": "Nécessite les droits administrateur : une fenêtre UAC va s'afficher — validez-la sur cette machine",
				"tools.working": "En cours",
				"tools.cancel": "Annuler",
				"tools.cancelledNote": "Annulé : les entrées terminées conservent leur résultat, les autres ont été ignorées.",
				"tools.kind.cancelled": "Annulé",
				"tools.kind.skipped": "Ignoré",
				"tools.kind.timeout": "Expiré",
				"tools.kind.network": "Échec réseau",
				"tools.resultOk": "réussi",
				"tools.resultFail": "échec",
				"tools.installing": "Installation…",
				"tools.updating": "Mise à jour…",
			"variant.label": "Les quatre variantes « · Git Bash »",
			"variant.hint": "Désactivé par défaut : les quatre presets OFFICIELS obtiennent Git Bash via le correctif d’outils en ligne et la liste reste officielle. Activé : enregistre les quatre variantes et cesse de corriger les presets officiels — les deux s’excluent. Une session attachée à un id de variante doit être rechoisie après mise à niveau. S’applique aux nouvelles sessions.",
			"experimental.label": "Exécution native expérimentale / refus sécurisé",
			"experimental.hint": "Activé par défaut : refuse Git Bash sur Windows en mode d’accès restreint ou indéterminé et propose gitbash_native / gitbash_to_native_path. Les changements concernent les appels suivants des sessions existantes. Désactiver masque et désactive les deux outils et rétablit Bash explicitement UNCONFINED, sans restrictions d’écriture de fichiers par le shell. Pour conserver le refus sécurisé, sélectionnez vous-même danger-full-access dans le contrôle du mode d’accès de la session.",
			"pathTool.label": "Outil de chemin (gitbash_to_native_path)",
			"pathTool.hint": "Activé par défaut : enregistre gitbash_to_native_path avec l’exécution native expérimentale pour convertir les chemins /c/... en chemins Windows. Le désactiver masque et désactive uniquement cet outil ; gitbash_native et le refus fail-closed restent régis par l’interrupteur ci-dessus. Les changements s’appliquent immédiatement aux appels suivants ; la liste des outils est actualisée après redémarrage de DSH.",
			"gptc.label": "SDK PTC global (après redémarrage)",
			"gptc.hint": "Désactivé par défaut. Écrit dans le patch de profil : native désactivé et ptc activé ; les agents sans exécuteur natif explicitement limité utilisent le SDK run_code, avec Git Bash et sans pwsh séparé. Effet après redémarrage de DSH. preset-minimal n’est PAS pris en charge : sa persona complete efface le SDK ; conservez votre propre dérogation de preset pour minimal. Désactivation ou désinstallation ne retire que les lignes écrites par ce commutateur et restées inchangées ; les lignes manuscrites ou modifiées ensuite, commentaires compris, sont conservées.",
			"gptc.manualHint": "Remarque : si PTC reste actif après la désactivation, les deux lignes executor du patch de profil ont été modifiées et conservées ; vérifiez ces lignes ou kept-user-choice / lifted-partial dans le journal de l’hôte.",
			"pwsh.label": "Outil pwsh (PowerShell officiel)",
			"pwsh.hint": "Désactivé par défaut : activé, l'outil pwsh officiel de l'hôte devient visible pour les sessions — du VRAI PowerShell (le résolveur officiel préfère automatiquement PowerShell 7) pour le travail Windows natif (registre/services/WMI). Désactivé (défaut), il reste masqué et l'hôte garde bash en priorité. Rien à installer ; l'ancien outil PowerShell 7 en parallèle a été retiré avec la nouvelle architecture. Passez toujours par l'outil bash en premier.",
			"fctx.label": "Outils de fichiers FastCtx (gb_*)",
			"fctx.hint": "Désactivé par défaut (abandonné depuis v0.39.4 ; réactivable explicitement) : publie gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust : lectures par lots avec budget de tokens, détection d’encodage). COMPLÉMENTS aux outils officiels read/grep/glob/edit — ceux-ci conservent le bac à sable fichiers et restent la valeur par défaut. Se retire automatiquement si dsh-ops est installé.",
			},
			/* locale: hi */
			"hi": {
				"title": "Git Bash पथ शैली",
				"cardDesc": "सभी टूल के लिए एक ही /c/ POSIX पथ रूप (डिफ़ॉल्ट रूप से सक्षम)",
				"state.label": "वर्तमान स्थिति",
				"state.on": "सक्षम",
				"state.off": "अक्षम",
				"switch.on": "सक्षम करें",
				"switch.off": "अक्षम करें",
				"error": "लिखना विफल रहा",
				"hint": "सक्षम होने पर: सभी टूल (bash कमांड और workdir, तथा read/write/edit/read_image/glob/grep और present के पथ तर्क) MSYS ड्राइव-रूट POSIX पथ (/c/Users/...) का उपयोग करते हैं; bash की मूल आदतें — होम के लिए ~, /tmp, /dev/null, /usr — हर टूल में ठीक वैसे काम करती हैं जैसे bash स्वयं उन्हें हल करता है, और होस्ट पथ फ़ील्ड स्वतः अनुवादित करता है। अक्षम करने पर dsh का मूल व्यवहार बहाल होता है (फ़ाइल टूल के लिए Windows पथ)। जब तक प्लगइन इंस्टॉल है bash हमेशा Git Bash रहता है; यह स्विच केवल टूल के बीच पथ शैली नियंत्रित करता है।",
				"sec.mode": "मोड",
				"sec.inline": "इनलाइन टूल्स",
				"sec.executor": "एक्ज़ीक्यूटर",
				"sec.peer": "प्लगइन एकीकरण",
				"sec.dialect": "पथ बोली",
				"sec.terminal": "टर्मिनल",
				"mnts.label": "वर्चुअल पथ माउंट",
				"mnts.hint": "bash की मूल आदतें — ~ होम, /tmp, /usr — हर टूल में Git Bash माउंट तालिका से हल होती हैं; बंद = केवल /c/ ड्राइव-रूट।",
				"errs.label": "त्रुटि-पथ अनुवाद",
				"errs.hint": "फ़ाइल टूल और run_code की त्रुटियों में Windows पथ /c/ रूप में लिखे जाते हैं — प्रोग्राम में पकड़े गए संदेश सहित; बंद = मूल पाठ।",
				"split.label": "glob एब्सोल्यूट-पैटर्न विभाजन",
				"split.hint": "एब्सोल्यूट glob पैटर्न path + रिलेटिव पैटर्न में विभाजित होता है; बंद इसे वैसे ही पास करता है।",
				"code.label": "run_code प्रोग्राम पथ",
				"code.strict": "सख्त (Strict)",
				"code.legacy": "पुराना (Legacy)",
				"code.hint": "Strict (डिफ़ॉल्ट) TypeScript स्ट्रिंग को जस का तस रखता है। ⚠ Legacy उन स्ट्रिंग को बदलता है जो MSYS पथ जैसी दिखती हैं। इससे रूट या खोज शब्द गलती से बदल सकते हैं।",
				"temp.label": "run_code की अस्थायी डायरेक्टरी",
				"temp.hint": "केवल TEMP/TMP के अनुपलब्ध मान भरता है। अलग से चुनने तक पुरानी codePaths सेटिंग लागू होती है (डिफ़ॉल्ट रूप से चालू)। स्रोत कोड जस का तस रखने के लिए Strict चुनें और यह विकल्प बंद करें।",
				"bashmiss.title": "Git Bash नहीं मिला — कमांड नहीं चल सकतीं",
				"bashmiss.body": "यह प्लगइन केवल Git for Windows के साथ आने वाले bash को स्वीकार करता है (WSL, MSYS2 और Cygwin का bash अस्वीकार है) और कभी PowerShell/cmd पर नहीं लौटता — इसलिए यह विफलता बताता है, चुपचाप कोई चलने वाला शेल नहीं लगाता। नीचे bash.exe का पूरा पाथ भरें, या पहले Git for Windows इंस्टॉल करें।",
				"bashmiss.tried": "इन स्थानों को क्रम से जाँचा गया (सभी अस्वीकृत):",
				"bashmiss.download": "Git for Windows डाउनलोड करें",
				"bashmiss.where": "बाद में «सेटिंग्स → प्लगइन → dsh-gitbash-shell → Git Bash पाथ» में भी भर सकते हैं; होस्ट स्टार्टअप लॉग में वही सूची है।",
				"bashmiss.close": "बंद करें",
				"sub.label": "सबएजेंट/टीम सदस्य Git Bash इस्तेमाल करें",
				"sub.hint": "चालू (डिफ़ॉल्ट): सबएजेंट और टीम सदस्य — नेस्टेड सहित — मुख्य एजेंट जैसा ही प्रॉम्प्ट डायलेक्ट, पाथ आर्ग्युमेंट अनुवाद, परिणाम इको और DSH_PATH_DIALECT तथ्य पाते हैं। बंद: ये केवल मुख्य एजेंट पर लागू होते हैं और प्रतिनिधित एजेंट आधिकारिक शेल अर्थ में चलते हैं (प्रॉम्प्ट नहीं बदलता, पाथ अनुवाद नहीं होता)। ध्यान दें: dsh में प्रति प्रोसेस एक ही शेल एक्ज़ीक्यूटर होता है, इसलिए Git Bash बाइनरी वैश्विक रहती है; यह स्विच डायलेक्ट/अनुवाद परतों को नियंत्रित करता है।",
				"local.label": "स्थानीय टूल",
				"local.hint": "पाथ आर्ग्युमेंट केवल उन्हीं टूल के लिए अनुवादित होते हैं जो इसी मशीन पर चलते हैं (आधिकारिक फ़ाइल और शेल टूल तथा ops_ व gb_ ब्रिज अंतर्निहित हैं)। जो टूल पाथ को WSL, SSH, कंटेनर या किसी अन्य मशीनへ भेजते हैं, उन्हें पाथ बिना बदले मिलते हैं; यहाँ नाम या prefix* पैटर्न जोड़ें, अल्पविराम या स्पेस से अलग करके।",
				"term.label": "साइडबार टर्मिनल अपनाएँ",
				"term.hint": "डिफ़ॉल्ट रूप से चालू: Windows पर आधिकारिक «नया टर्मिनल» का shell पहचाने गए Git Bash पर सेट होता है (आधिकारिक कॉन्फ़िग एडिटर के ज़रिए आधिकारिक terminal-controller पंक्ति में लिखा जाता है)। इसके बिना dsh टर्मिनल को पर्यावरण के डिफ़ॉल्ट shell से शुरू करता है, और PATH का bash अक्सर WSL लॉन्चर होता है — तब नया टर्मिनल Ubuntu पर चलता है। लिखा तभी जाता है जब उस पंक्ति का अपना कोई shell न हो; स्पष्ट चयन कभी अधिलेखित नहीं होता, केवल होस्ट लॉग में दर्ज होता है। नए टर्मिनल तुरंत इसे लेते हैं, खुले हुए अपना shell रखते हैं। ध्यान दें: यह स्विच बंद करने से केवल आगे की लेखन रुकती है — प्रोफ़ाइल कॉन्फ़िग में पहले से लिखा shell फ़ील्ड हटता नहीं। पूरी तरह मूल स्थिति में लौटने के लिए प्रोफ़ाइल patch की terminal-controller पंक्ति से shell फ़ील्ड हटाकर DSH पुनः आरंभ करें।",
				"eol.label": "Git पंक्ति-अंत (Linux जैसा)",
				"eol.hint": "मॉडल द्वारा चलाए git कमांड Linux व्यवहार अपनाते हैं: core.autocrlf=input, core.eol=lf। आपका टर्मिनल और रेपो का .gitattributes अछूते रहते हैं।",
				"bash.label": "Git Bash पथ",
				"bash.hint": "कस्टम bash.exe का पूर्ण पथ; खाली = ऑटो-डिटेक्ट।",
				"bash.saveFailed": "सहेजना लागू नहीं हुआ: होस्ट ने यह लेखन अस्वीकार किया — जाँचें कि पाथ मौजूद है और Git for Windows का bash है, या होस्ट लॉग देखें",
				"bash.save": "सहेजें",
				"bash.saved": "सहेजा गया",
				"init.label": "bash प्रारंभ स्क्रिप्ट",
				"init.hint": "खाली = बंद। स्क्रिप्ट का पथ दें तो यह प्लगइन जो भी bash कमांड चलाएगा, वह पहले इसे bash के मूल BASH_ENV तंत्र से source करेगा — fnm/nvm इनिशियलाइज़ेशन के लिए सही जगह (वहाँ eval \"$(fnm env)\" लिखें, फिर हर कमांड में node/npm दिखेंगे)। स्क्रिप्ट का कोई भी आउटपुट कमांड के आउटपुट में जुड़ जाएगा, इसलिए उसमें echo न करें। बदलाव तुरंत लागू होता है, पुनः आरंभ की ज़रूरत नहीं।",
				"adopt.label": "साइडबार टर्मिनल अपनाएँ",
				"adopt.hint": "चालू (डिफ़ॉल्ट) होने पर dsh-better-sidebar के टर्मिनल में Git Bash लिखा जाता है; बंद करने पर पहले वाली मान बहाल होती है और मैन्युअल चुनी गई सेटिंग कभी नहीं छुई जाती। मॉडल का bash टूल अप्रभावित रहता है — वह प्लगइन स्वयं देता है।",
				"sec.dedupe": "PTC क्रिएशन मोड के साथ डुप्लीकेट हटाना",
				"dedupe.label": "«क्रिएशन मोड · Git Bash» की डुप्लीकेट प्रविष्टि",
				"dedupe.hint": "जब dsh-ptc-cordis-preset साथ में इंस्टॉल होता है, तो लिंक-अप के कारण उसका «PTC क्रिएशन मोड» पहले से Git Bash रूप है, और वह इस प्लगइन के «क्रिएशन मोड · Git Bash» के साथ एक ही चीज़ दर्शाता है। डुप्लीकेट हटाना चालू करने पर यह प्लगइन अपनी वह प्रविष्टि पंजीकृत नहीं करता (सूची में एक कम); डिफ़ॉल्ट रूप से बंद, जिससे चारों वेरिएंट अपरिवर्तित रहते हैं। यह स्विच सामने वाले की सेटिंग कार्ड पर मौजूद ठीक वही स्विच है — दोनों ओर एक ही स्थिति साझा होती है, किसी एक ओर बदलाव तुरंत दूसरी ओर सिंक होता है। यह केवल तभी दिखता है जब dsh-ptc-cordis-preset इंस्टॉल हो।",
				"sec.diag": "निदान और अस्थायी आउटपुट",
				"diag.unknown": "अज्ञात",
				"diag.access": "अनुमति",
				"diag.tools": "पंजीकृत / रूट पर दिखाई देने वाले (एजेंट संख्या)",
				"diag.jobs": "कार्य (चल रहे / समाप्त)",
				"diag.space": "अस्थायी आउटपुट (सहेजा / आरक्षित / कोटा)",
				"diag.writers": "सक्रिय लेखक / सीमित बार",
				"diag.preview": "सफ़ाई पूर्वावलोकन (सुरक्षित / अवधि समाप्त / खाली करने योग्य)",
				"diag.copy": "संवेदनशील डेटा रहित रिपोर्ट कॉपी करें",
				"diag.copied": "कॉपी किया",
				"diag.failed": "कॉपी विफल",
				"diag.quota": "कोटा (MiB)",
				"diag.hours": "अवधि (घंटे)",
				"diag.all": "फ़ोरग्राउंड कार्यों का छोटा आउटपुट भी सहेजें",
				"diag.note": "यह विकल्प बंद होने पर भी बैकग्राउंड कार्य कोटे के भीतर stdout और stderr सहेजने की कोशिश करते हैं। इसमें समय सीमा के बाद बैकग्राउंड में भेजे गए कार्य भी शामिल हैं। कोटा शून्य होने पर नई फ़ाइलें नहीं बनतीं। आँकड़े केवल मौजूदा सक्रियण के हैं। अवधि समाप्ति सिर्फ़ सूचना है। फ़ाइलें अपने आप नहीं हटतीं।",
				"sec.tools": "टर्मिनल टूल",
				"tools.hint": "आधिकारिक winget स्रोत से सामान्य कमांड-लाइन टूल इंस्टॉल करता है। जो पहले से मौजूद है उसे दोबारा इंस्टॉल नहीं किया जाता, और LLVM, WinLibs आदि द्वारा दी गई टूलचेन को कभी अपग्रेड नहीं किया जाता — केवल उसका स्रोत दिखाया जाता है।",
				"tools.refresh": "स्थिति ताज़ा करें",
				"tools.run": "चयनित इंस्टॉल / अपग्रेड करें",
				"tools.selectMissing": "इंस्टॉल-योग्य चुनें",
				"tools.loading": "जाँच हो रही है…",
				"tools.nowinget": "winget नहीं मिला, इसलिए कुछ भी इंस्टॉल या अपग्रेड नहीं हो सकता। यह Windows 10 1809 और उसके बाद के साथ आता है; Microsoft Store से “App Installer” अपडेट करें।",
				"tools.state.missing": "इंस्टॉल नहीं है",
				"tools.state.external": "मौजूद (अन्य स्रोत)",
				"tools.state.managed": "अपग्रेड उपलब्ध",
				"tools.state.current": "अद्यतन",
				"tools.adminHint": "व्यवस्थापक अनुमति चाहिए: एक UAC विंडो दिखेगी — इस मशीन पर पुष्टि करें",
				"tools.working": "चल रहा है",
				"tools.cancel": "रद्द करें",
				"tools.cancelledNote": "रद्द: पूर्ण प्रविष्टियाँ अपना परिणाम रखती हैं; शेष छोड़ दिए गए।",
				"tools.kind.cancelled": "रद्द",
				"tools.kind.skipped": "छोड़ा गया",
				"tools.kind.timeout": "समय समाप्त",
				"tools.kind.network": "नेटवर्क विफल",
				"tools.resultOk": "सफल",
				"tools.resultFail": "विफल",
				"tools.installing": "इंस्टॉल हो रहा है…",
				"tools.updating": "अपडेट हो रहा है…",
			"variant.label": "चार «· Git Bash» वेरिएंट प्रीसेट",
			"variant.hint": "डिफ़ॉल्ट रूप से बंद: चार आधिकारिक प्रीसेट को इनलाइन टूल पैच से Git Bash मिलता है और सूची आधिकारिक रहती है। चालू: चार वेरिएंट पंजीकृत होते हैं और आधिकारिक प्रीसेट पैचिंग रुक जाती है — दोनों परस्पर अनन्य हैं। वेरिएंट id पर बंधे सत्र को अपग्रेड के बाद दोबारा चुनना पड़ेगा। नए सत्रों पर लागू।",
			"experimental.label": "प्रायोगिक नेटिव निष्पादन / सुरक्षित अस्वीकृति",
			"experimental.hint": "डिफ़ॉल्ट रूप से चालू: सीमित या अनिर्धारित पहुँच मोड में Windows Git Bash को अस्वीकार करता है और gitbash_native / gitbash_to_native_path उपलब्ध कराता है। बदलाव मौजूदा सत्रों की अगली कॉल पर लागू होते हैं। बंद करने पर दोनों टूल छिप जाते हैं और निष्क्रिय हो जाते हैं; Bash का स्पष्ट रूप से UNCONFINED पुराना व्यवहार लौट आता है, जिसमें shell की फ़ाइल लेखन पाबंदियाँ लागू नहीं होतीं। सुरक्षित अस्वीकृति बनाए रखने के लिए सत्र के पहुँच मोड नियंत्रण में स्वयं danger-full-access चुनें।",
			"pathTool.label": "पाथ टूल (gitbash_to_native_path)",
			"pathTool.hint": "डिफ़ॉल्ट रूप से चालू: प्रयोगात्मक नेटिव निष्पादन के साथ gitbash_to_native_path पंजीकृत करता है और /c/... पाथ को Windows पाथ में बदलता है। इसे बंद करने पर केवल यही टूल छिपता और अक्षम होता है; gitbash_native और fail-closed अस्वीकृति ऊपर के स्विच से नियंत्रित रहते हैं। बदलाव अगली कॉल पर तुरंत लागू होते हैं; टूल सूची DSH पुनः आरंभ के बाद अपडेट होती है।",
			"gptc.label": "ग्लोबल PTC SDK (रीस्टार्ट के बाद लागू)",
			"gptc.hint": "डिफ़ॉल्ट रूप से बंद। profile patch में native बंद और ptc चालू लिखता है, जिससे स्पष्ट scoped native executor न रखने वाले agents run_code SDK का उपयोग करें; SDK में Git Bash है, अलग pwsh नहीं। DSH रीस्टार्ट के बाद लागू होता है। preset-minimal समर्थित नहीं है: उसका complete persona SDK मिटा देता है; minimal के लिए अपना preset override बनाए रखें। बंद, अक्षम या अनइंस्टॉल करने पर केवल इस स्विच द्वारा लिखी गई अपरिवर्तित पंक्तियाँ हटती हैं; हस्तलिखित या बाद में बदली गई पंक्तियाँ, टिप्पणियों सहित, सुरक्षित रहती हैं।",
			"gptc.manualHint": "ध्यान दें: बंद करने के बाद भी PTC चालू रहे, तो profile patch की दो executor पंक्तियाँ बदली गई हैं और रखी गई हैं; उन पंक्तियों या होस्ट लॉग में kept-user-choice / lifted-partial की जाँच करें।",
			"pwsh.label": "pwsh टूल (आधिकारिक PowerShell)",
			"pwsh.hint": "डिफ़ॉल्ट रूप से बंद: चालू करने पर होस्ट का आधिकारिक pwsh टूल सत्रों के लिए दिखाई देता है — असली PowerShell (आधिकारिक रिज़ॉल्वर स्वतः PowerShell 7 को प्राथमिकता देता है), Windows-नेटिव काम (रजिस्ट्री/सेवाएँ/WMI) के लिए सीधे उपयोगी। बंद (डिफ़ॉल्ट) रहने पर यह छिपा रहता है और होस्ट bash-प्राथमिकता बनाए रखता है। कुछ भी अतिरिक्त इंस्टॉल करने की ज़रूरत नहीं; पुराना PowerShell 7 साइड-चैनल टूल नए आर्किटेक्चर के साथ सेवामुक्त हो गया। कमांड अब भी पहले bash टूल से चलाएँ।",
			"fctx.label": "FastCtx फ़ाइल उपकरण (gb_*)",
			"fctx.hint": "डिफ़ॉल्ट रूप से बंद (v0.39.4 से deprecated; स्पष्ट रूप से चालू करें): gb_inspect_local_file / gb_grep / gb_glob / gb_replace प्रकाशित करता है (Rust: टोकन बजट के साथ बैच रीड, एनकोडिंग पहचान)। आधिकारिक read/grep/glob/edit के अतिरिक्त — आधिकारिक उपकरण फ़ाइल सैंडबॉक्स रखते हैं और डिफ़ॉल्ट बने रहते हैं। dsh-ops इंस्टॉल होने पर स्वतः पीछे हट जाता है।",
			},
			/* locale: id */
			"id": {
				"title": "Dialek path Git Bash",
				"cardDesc": "Satu bentuk path POSIX /c/ untuk semua alat (aktif secara bawaan)",
				"state.label": "Status saat ini",
				"state.on": "Aktif",
				"state.off": "Nonaktif",
				"switch.on": "Aktifkan",
				"switch.off": "Nonaktifkan",
				"error": "gagal menulis",
				"hint": "Saat aktif: semua alat (perintah bash dan workdir, serta argumen path read/write/edit/read_image/glob/grep dan present) memakai path POSIX berakar drive MSYS (/c/Users/...); kebiasaan asli bash — ~ untuk direktori home, /tmp, /dev/null, /usr — bekerja di setiap alat persis seperti bash sendiri menyelesaikannya, dan host menerjemahkan bidang path secara otomatis. Saat nonaktif, perilaku asli dsh dipulihkan (path Windows untuk alat berkas). Bash selalu Git Bash selama plugin terpasang; sakelar ini hanya mengatur dialek path antaralat.",
				"sec.mode": "Mode",
				"sec.inline": "Alat inline",
				"sec.executor": "Eksekutor",
				"sec.peer": "Integrasi plugin",
				"sec.dialect": "Dialek path",
				"sec.terminal": "Terminal",
				"mnts.label": "Mount path virtual",
				"mnts.hint": "Kebiasaan asli bash — ~ home, /tmp, /usr — diselesaikan lewat tabel mount Git Bash di setiap alat; nonaktif = hanya akar drive /c/.",
				"errs.label": "Terjemahan path error",
				"errs.hint": "Path Windows di error alat berkas dan run_code ditulis balik ke /c/ — termasuk pesan yang ditangkap program; nonaktif mempertahankan teks asli.",
				"split.label": "Pemisahan pattern glob absolut",
				"split.hint": "Pattern glob absolut dipecah menjadi path + pattern relatif; nonaktif meneruskannya apa adanya.",
				"code.label": "jalur dalam program run_code",
				"code.strict": "Ketat (Strict)",
				"code.legacy": "Lama (Legacy)",
				"code.hint": "Strict (bawaan) mempertahankan string TypeScript. ⚠ Legacy mengonversi string yang menyerupai jalur MSYS dan dapat keliru mengubah rute atau kata pencarian.",
				"temp.label": "Direktori sementara run_code",
				"temp.hint": "Hanya mengisi nilai TEMP/TMP yang belum diatur. Pengaturan lama codePaths berlaku sampai Anda memilih (aktif secara bawaan). Pilih Strict dan nonaktifkan opsi ini agar kode sumber tetap utuh.",
				"bashmiss.title": "Git Bash tidak ditemukan — perintah tidak bisa jalan",
				"bashmiss.body": "Plugin ini hanya menerima bash bawaan Git for Windows (bash WSL, MSYS2 dan Cygwin ditolak) dan tidak pernah mundur ke PowerShell/cmd — jadi ia melaporkan kegagalan alih-alih diam-diam memasang shell lain. Isi path lengkap bash.exe di bawah, atau pasang Git for Windows dulu.",
				"bashmiss.tried": "Diperiksa berurutan (semua ditolak):",
				"bashmiss.download": "Unduh Git for Windows",
				"bashmiss.where": "Bisa juga diisi nanti di «Setelan → Plugin → dsh-gitbash-shell → Path Git Bash»; log mulai host memuat daftar yang sama.",
				"bashmiss.close": "Tutup",
				"sub.label": "Subagen/teman tim memakai Git Bash",
				"sub.hint": "Aktif (bawaan): subagen dan anggota tim — termasuk yang bersarang — mendapat dialek prompt, terjemahan argumen path, gema hasil, dan fakta DSH_PATH_DIALECT yang sama seperti agen utama. Nonaktif: semuanya hanya berlaku untuk agen utama dan agen yang didelegasikan berjalan dengan semantik shell resmi (prompt tidak ditulis ulang, path tidak diterjemahkan). Catatan: dsh hanya punya satu eksekutor shell per proses, jadi biner Git Bash tetap global; sakelar ini mengatur lapisan dialek/terjemahan.",
				"local.label": "Alat lokal",
				"local.hint": "Argumen path hanya diterjemahkan untuk alat yang berjalan di mesin INI (alat file dan shell resmi serta jembatan ops_ dan gb_ sudah termasuk). Alat yang meneruskan path ke WSL, SSH, kontainer, atau mesin lain menerimanya tanpa perubahan; tambahkan nama atau pola prefix* di sini, dipisahkan koma atau spasi.",
				"term.label": "Adopsi terminal sidebar",
				"term.hint": "Aktif secara bawaan: di Windows, shell «terminal baru» resmi disetel ke Git Bash yang terdeteksi (ditulis ke baris terminal-controller resmi lewat editor konfigurasi resmi). Tanpanya dsh memulai terminal dengan shell bawaan lingkungan, dan bash di PATH sering kali peluncur WSL — terminal baru pun berjalan di Ubuntu. Penulisan hanya terjadi bila baris itu TIDAK punya shell sendiri; pilihan eksplisit tidak pernah ditimpa, hanya dicatat di log host. Terminal baru langsung memakainya, yang sudah terbuka tetap seperti semula. Catatan: mematikan sakelar ini hanya menghentikan penulisan BERIKUTNYA — tidak menghapus bidang shell yang sudah tertulis di konfigurasi profil. Untuk kembali persis seperti semula, hapus bidang shell dari baris terminal-controller di patch profil lalu mulai ulang DSH.",
				"eol.label": "akhir baris Git (sama seperti Linux)",
				"eol.hint": "Perintah git yang dijalankan model mengikuti perilaku Linux: core.autocrlf=input, core.eol=lf. Terminal Anda dan .gitattributes repo tidak terpengaruh.",
				"bash.label": "Path Git Bash",
				"bash.hint": "Path lengkap bash.exe kustom; kosong = deteksi otomatis.",
				"bash.saveFailed": "Penyimpanan tidak berlaku: host menolak penulisan ini — pastikan path ada dan menunjuk ke bash Git for Windows, atau baca log host",
				"bash.save": "Simpan",
				"bash.saved": "Tersimpan",
				"init.label": "Skrip inisialisasi bash",
				"init.hint": "Kosong = nonaktif. Isi path skrip dan setiap perintah bash dari plugin ini akan memuatnya lebih dulu lewat mekanisme BASH_ENV bawaan bash — tempat tepat untuk inisialisasi fnm/nvm (tulis eval \"$(fnm env)\" di sana agar node/npm terlihat di setiap perintah). Apa pun yang dicetak skrip ikut masuk ke keluaran perintah, jadi jangan memakai echo di dalamnya. Berlaku segera, tanpa restart.",
				"adopt.label": "Adopsi terminal sidebar",
				"adopt.hint": "Nyala (bawaan) menulis Git Bash sebagai shell terminal dsh-better-sidebar; dimatikan memulihkan nilai sebelumnya dan tidak pernah menyentuh pilihan manual. Alat bash sisi model tak terpengaruh — plugin sendiri yang menyediakannya.",
				"sec.dedupe": "Deduplikasi dengan mode kreatif PTC",
				"dedupe.label": "Entri duplikat «mode kreatif · Git Bash»",
				"dedupe.hint": "Saat dsh-ptc-cordis-preset terpasang bersama, «mode kreatif PTC» miliknya sudah menjadi versi Git Bash berkat keterkaitan, sehingga ia dan «mode kreatif · Git Bash» plugin ini menunjuk hal yang sama. Dengan deduplikasi aktif, plugin ini berhenti mendaftarkan entrinya sendiri (berkurang satu di daftar); nonaktif secara bawaan, sehingga keempat varian tetap utuh. Sakelar ini adalah sakelar yang sama di kartu setelan pihak lain — kedua sisi berbagi satu status, perubahan di salah satu sisi langsung tersinkron ke sisi lain. Hanya tampil saat dsh-ptc-cordis-preset terpasang.",
				"sec.diag": "Diagnostik dan keluaran sementara",
				"diag.unknown": "Tidak diketahui",
				"diag.access": "Akses",
				"diag.tools": "Terdaftar / terlihat di akar (jumlah agen)",
				"diag.jobs": "Tugas (berjalan / selesai)",
				"diag.space": "Sementara (tersimpan / dicadangkan / kuota)",
				"diag.writers": "Penulis aktif / pembatasan",
				"diag.preview": "Pratinjau pembersihan (dilindungi / kedaluwarsa / dapat dibebaskan)",
				"diag.copy": "Salin laporan tersaring",
				"diag.copied": "Disalin",
				"diag.failed": "Gagal menyalin",
				"diag.quota": "Kuota (MiB)",
				"diag.hours": "Retensi (jam)",
				"diag.all": "Simpan juga keluaran pendek tugas latar depan",
				"diag.note": "Meski opsi ini nonaktif, tugas latar belakang, termasuk yang dialihkan setelah batas waktu habis, tetap mencoba menyimpan stdout dan stderr sesuai kuota. Kuota nol mencegah pembuatan berkas baru. Statistik hanya untuk aktivasi ini. Kedaluwarsa hanya pengingat. Berkas tidak dihapus otomatis.",
				"sec.tools": "Alat terminal",
				"tools.hint": "Memasang alat baris perintah umum dari sumber winget resmi. Yang sudah ada tidak pernah dipasang ulang, dan toolchain dari LLVM, WinLibs, dan sejenisnya tidak pernah ditingkatkan — asalnya hanya ditampilkan.",
				"tools.refresh": "Segarkan status",
				"tools.run": "Pasang / tingkatkan yang dipilih",
				"tools.selectMissing": "Pilih yang bisa dipasang",
				"tools.loading": "Memeriksa…",
				"tools.nowinget": "winget tidak ditemukan, jadi tidak ada yang bisa dipasang atau ditingkatkan. winget tersedia sejak Windows 10 1809; perbarui “App Installer” di Microsoft Store.",
				"tools.state.missing": "Belum terpasang",
				"tools.state.external": "Ada (sumber lain)",
				"tools.state.managed": "Ada peningkatan",
				"tools.state.current": "Terbaru",
				"tools.adminHint": "Perlu administrator: jendela UAC akan muncul — setujui di komputer ini",
				"tools.working": "Memproses",
				"tools.cancel": "Batalkan",
				"tools.cancelledNote": "Dibatalkan: entri yang selesai tetap berhasil; sisanya dilewati.",
				"tools.kind.cancelled": "Dibatalkan",
				"tools.kind.skipped": "Dilewati",
				"tools.kind.timeout": "Habis waktu",
				"tools.kind.network": "Kegagalan jaringan",
				"tools.resultOk": "berhasil",
				"tools.resultFail": "gagal",
				"tools.installing": "Memasang…",
				"tools.updating": "Memperbarui…",
			"variant.label": "Empat preset varian «· Git Bash»",
			"variant.hint": "Nonaktif secara bawaan: empat preset RESMI mendapat Git Bash melalui patch alat inline dan daftar tetap resmi. Aktif: mendaftarkan empat varian dan berhenti mem-patch preset resmi — keduanya saling eksklusif. Sesi yang terikat pada id varian harus memilih ulang setelah peningkatan. Berlaku untuk sesi baru.",
			"experimental.label": "Eksekusi native eksperimental / penolakan aman",
			"experimental.hint": "Aktif secara default: menolak Git Bash Windows pada mode akses terbatas atau belum ditentukan, serta menyediakan gitbash_native / gitbash_to_native_path. Perubahan berlaku pada panggilan berikutnya dalam sesi yang sudah ada. Menonaktifkan menyembunyikan dan menonaktifkan kedua alat, lalu mengembalikan Bash lama yang secara jelas UNCONFINED, tanpa pembatasan penulisan file shell. Untuk mempertahankan penolakan aman, pilih sendiri danger-full-access pada kontrol mode akses sesi.",
			"pathTool.label": "Alat path (gitbash_to_native_path)",
			"pathTool.hint": "Aktif secara bawaan: mendaftarkan gitbash_to_native_path bersama Eksekusi native eksperimental untuk mengubah path /c/... menjadi path Windows. Mematikannya hanya menyembunyikan dan menonaktifkan alat ini; gitbash_native dan penolakan fail-closed tetap diatur oleh sakelar di atas. Perubahan langsung berlaku pada panggilan berikutnya; daftar alat diperbarui setelah DSH dimulai ulang.",
			"gptc.label": "PTC SDK global (berlaku setelah mulai ulang)",
			"gptc.hint": "Nonaktif secara default. Menulis ke profile patch: native mati dan ptc aktif, sehingga agen tanpa native executor tercakup eksplisit memakai run_code SDK dengan Git Bash dan tanpa pwsh terpisah. Berlaku setelah DSH dimulai ulang. preset-minimal TIDAK didukung: complete persona-nya menghapus SDK; kelola override preset sendiri untuk minimal. Saat dimatikan, dinonaktifkan, atau dicopot, hanya baris yang ditulis sakelar ini dan belum diubah yang ditarik; baris tulisan tangan atau yang diubah kemudian, termasuk komentar, tetap dipertahankan.",
			"gptc.manualHint": "Catatan: jika PTC masih aktif setelah dimatikan, kedua baris executor di profile patch telah diubah dan dipertahankan; periksa baris tersebut atau kept-user-choice / lifted-partial di log host.",
			"pwsh.label": "Alat pwsh (PowerShell resmi)",
			"pwsh.hint": "Nonaktif secara default: saat aktif, alat pwsh resmi milik host menjadi terlihat bagi sesi — PowerShell ASLI (resolver resmi otomatis memilih PowerShell 7) untuk kerja native Windows (registry/layanan/WMI). Nonaktif (default) menyembunyikannya dan host tetap bash-first. Tidak perlu menginstal apa pun; alat samping PowerShell 7 yang lama sudah dipensiunkan bersama arsitektur baru. Jalankan perintah tetap lewat alat bash terlebih dahulu.",
			"fctx.label": "Alat berkas FastCtx (gb_*)",
			"fctx.hint": "Nonaktif secara bawaan (dihentikan sejak v0.39.4; aktifkan secara eksplisit): menerbitkan gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: pembacaan batch dengan anggaran token, deteksi enkode). TAMBAHAN untuk read/grep/glob/edit resmi — alat resmi tetap memiliki sandbox berkas dan menjadi bawaan. Mundur otomatis saat dsh-ops terinstal.",
			},
			/* locale: it */
			"it": {
				"title": "Dialetto dei percorsi Git Bash",
				"cardDesc": "Un'unica forma di percorso POSIX /c/ per tutti gli strumenti (attivata per impostazione predefinita)",
				"state.label": "Stato attuale",
				"state.on": "Attivato",
				"state.off": "Disattivato",
				"switch.on": "Attiva",
				"switch.off": "Disattiva",
				"error": "scrittura non riuscita",
				"hint": "Attivato: tutti gli strumenti (comandi bash e workdir, argomenti di percorso di read/write/edit/read_image/glob/grep e di present) usano percorsi POSIX con radice di unità MSYS (/c/Users/...); le abitudini native di bash — ~ per la home, /tmp, /dev/null, /usr — funzionano in ogni strumento esattamente come le risolve bash stesso, e l'host traduce automaticamente i campi di percorso. Disattivato ripristina il comportamento nativo di dsh (percorsi Windows per gli strumenti per i file). Bash resta sempre Git Bash finché il plugin è installato; questo interruttore governa solo il dialetto dei percorsi tra gli strumenti.",
				"sec.mode": "Modalità",
				"sec.inline": "Strumenti inline",
				"sec.executor": "Esecutore",
				"sec.peer": "Integrazioni plugin",
				"sec.dialect": "Dialetto dei percorsi",
				"sec.terminal": "Terminale",
				"mnts.label": "Mount di percorsi virtuali",
				"mnts.hint": "Le abitudini native di bash — ~ home, /tmp, /usr — si risolvono tramite la tabella di mount di Git Bash in ogni strumento; off = solo radici /c/.",
				"errs.label": "Traduzione dei percorsi d'errore",
				"errs.hint": "I percorsi Windows negli errori degli strumenti file e di run_code tornano in /c/ — incluso il messaggio catturato dal programma; off mantiene il testo originale.",
				"split.label": "Suddivisione pattern glob assoluti",
				"split.hint": "Un pattern glob assoluto si divide in percorso + pattern relativo; off lo passa invariato.",
				"code.label": "percorsi nei programmi run_code",
				"code.strict": "Rigoroso (Strict)",
				"code.legacy": "Precedente (Legacy)",
				"code.hint": "Strict (predefinito) conserva le stringhe TypeScript. ⚠ Legacy converte le stringhe che sembrano percorsi MSYS e può modificare per errore le rotte o i termini di ricerca.",
				"temp.label": "Cartella temporanea di run_code",
				"temp.hint": "Imposta solo i valori TEMP/TMP mancanti. Fino alla tua scelta vale la vecchia impostazione codePaths (attiva per impostazione predefinita). Per mantenere intatto il codice sorgente, scegli Strict e disattiva questa opzione.",
				"bashmiss.title": "Git Bash non trovato — i comandi non possono partire",
				"bashmiss.body": "Questo plugin accetta solo la bash fornita con Git for Windows (le bash WSL, MSYS2 e Cygwin sono rifiutate) e non ripiega mai su PowerShell/cmd: segnala il guasto invece di sostituire in silenzio una shell utilizzabile. Inserisci sotto il percorso completo di bash.exe, oppure installa prima Git for Windows.",
				"bashmiss.tried": "Posizioni provate in ordine (tutte rifiutate):",
				"bashmiss.download": "Scarica Git for Windows",
				"bashmiss.where": "Puoi anche compilarlo più tardi in «Impostazioni → Plugin → dsh-gitbash-shell → Percorso Git Bash»; il log di avvio dell'host contiene lo stesso elenco.",
				"bashmiss.close": "Chiudi",
				"sub.label": "Subagenti/compagni usano Git Bash",
				"sub.hint": "Attivo (predefinito): subagenti e membri del team — anche annidati — ricevono lo stesso dialetto del prompt, la stessa traduzione dei percorsi negli argomenti, lo stesso eco dei risultati e lo stesso fatto DSH_PATH_DIALECT dell'agente principale. Disattivo: valgono solo per l'agente principale e gli agenti delegati usano le semantiche di shell ufficiali (nessuna riscrittura del prompt, nessuna traduzione dei percorsi). Nota: dsh ha un solo esecutore di shell per processo, quindi il binario Git Bash resta globale; questo interruttore governa gli strati di dialetto e traduzione.",
				"local.label": "Strumenti locali",
				"local.hint": "I percorsi negli argomenti vengono tradotti solo per gli strumenti che girano su QUESTA macchina (gli strumenti ufficiali di file e shell e i bridge ops_ e gb_ sono inclusi). Gli strumenti che passano percorsi a WSL, SSH, container o un'altra macchina li ricevono invariati; aggiungi qui nomi o modelli prefix*, separati da virgole o spazi.",
				"term.label": "Adotta il terminale laterale",
				"term.hint": "Attivo per impostazione predefinita: su Windows la shell del «nuovo terminale» ufficiale viene impostata sul Git Bash rilevato (scritto nella riga ufficiale terminal-controller tramite l'editor di configurazione ufficiale). Senza questo dsh avvia il terminale con la shell predefinita dell'ambiente, e il bash nel PATH è spesso l'avviatore WSL — così il nuovo terminale gira su Ubuntu. La scrittura avviene solo se quella riga NON ha una shell propria; una scelta esplicita non viene mai sovrascritta, solo annotata nel log dell'host. I nuovi terminali la usano subito, quelli già aperti mantengono la loro shell. Nota: disattivare questo interruttore ferma solo le scritture FUTURE — non rimuove un campo shell già scritto nella configurazione del profilo. Per tornare esattamente allo stato iniziale, elimina il campo shell dalla riga terminal-controller nel patch del profilo e riavvia DSH.",
				"eol.label": "fine riga Git (come Linux)",
				"eol.hint": "I comandi git eseguiti dal modello seguono il comportamento Linux: core.autocrlf=input, core.eol=lf. Il tuo terminale e i .gitattributes del repo non vengono toccati.",
				"bash.label": "Percorso Git Bash",
				"bash.hint": "Percorso completo di un bash.exe personalizzato; vuoto = rilevamento automatico.",
				"bash.saveFailed": "Salvataggio non applicato: l’host ha rifiutato la scrittura — verifica che il percorso esista e sia la bash di Git for Windows, oppure leggi il log dell’host",
				"bash.save": "Salva",
				"bash.saved": "Salvato",
				"init.label": "Script di inizializzazione bash",
				"init.hint": "Vuoto = disattivato. Indica un percorso di script e ogni comando bash eseguito da questo plugin lo caricherà prima tramite il meccanismo BASH_ENV nativo di bash — il posto giusto per l'inizializzazione di fnm/nvm (scrivi lì eval \"$(fnm env)\" e node/npm sarà visibile a ogni comando). Qualsiasi output dello script finisce nell'output del comando: non usare echo al suo interno. Ha effetto immediato, senza riavvio.",
				"adopt.label": "Adotta il terminale laterale",
				"adopt.hint": "Attivo (predefinito) imposta Git Bash come shell del terminale di dsh-better-sidebar; disattivo ripristina il valore precedente e non tocca mai una scelta manuale. Lo strumento bash del modello non è interessato — lo fornisce il plugin stesso.",
				"sec.dedupe": "Deduplicazione con la modalità creazione PTC",
				"dedupe.label": "Voce duplicata «modalità creazione · Git Bash»",
				"dedupe.hint": "Quando dsh-ptc-cordis-preset è installato insieme, la sua «modalità creazione PTC» è già la versione Git Bash grazie al collegamento: essa e la «modalità creazione · Git Bash» di questo plugin indicano la stessa cosa. Attivando la deduplicazione questo plugin non registra più la propria voce (una in meno nell'elenco); disattivata per impostazione predefinita, lascia intatte le quattro varianti. Questo interruttore è lo stesso presente sulla scheda impostazioni dell'altra parte — entrambe le parti condividono un unico stato, una modifica su un lato si sincronizza subito sull'altro. Visibile solo quando dsh-ptc-cordis-preset è installato.",
				"sec.diag": "Diagnostica e output temporaneo",
				"diag.unknown": "Sconosciuto",
				"diag.access": "Accesso",
				"diag.tools": "Registrati / visibili alla radice (agenti)",
				"diag.jobs": "Attività (in corso / concluse)",
				"diag.space": "Temporaneo (salvato / riservato / quota)",
				"diag.writers": "Scritture attive / limitazioni",
				"diag.preview": "Anteprima pulizia (protetti / scaduti / recuperabile)",
				"diag.copy": "Copia rapporto anonimizzato",
				"diag.copied": "Copiato",
				"diag.failed": "Copia non riuscita",
				"diag.quota": "Quota (MiB)",
				"diag.hours": "Conservazione (ore)",
				"diag.all": "Salva anche gli output brevi delle attività in primo piano",
				"diag.note": "Anche con questa opzione disattivata, le attività in background, incluse quelle trasferite dopo un timeout, tentano di salvare stdout e stderr entro la quota. Con quota zero non vengono creati nuovi file. Le statistiche riguardano solo questa attivazione. La scadenza è indicativa. I file non vengono eliminati automaticamente.",
				"sec.tools": "Strumenti da terminale",
				"tools.hint": "Installa strumenti da riga di comando comuni dalla fonte winget ufficiale. Ciò che è già presente non viene mai reinstallato, e una toolchain fornita da LLVM, WinLibs o simili non viene mai aggiornata — ne viene solo mostrata l'origine.",
				"tools.refresh": "Aggiorna stato",
				"tools.run": "Installa / aggiorna selezionati",
				"tools.selectMissing": "Seleziona installabili",
				"tools.loading": "Verifica…",
				"tools.nowinget": "winget non trovato: non è possibile installare né aggiornare. È incluso da Windows 10 1809; aggiorna “App Installer” dal Microsoft Store.",
				"tools.state.missing": "Non installato",
				"tools.state.external": "Presente (altra fonte)",
				"tools.state.managed": "Aggiornamento disponibile",
				"tools.state.current": "Aggiornato",
				"tools.adminHint": "Richiede privilegi di amministratore: apparirà una finestra UAC — confermala su questo computer",
				"tools.working": "In corso",
				"tools.cancel": "Annulla",
				"tools.cancelledNote": "Annullato: le voci completate conservano l'esito; le altre sono state saltate.",
				"tools.kind.cancelled": "Annullato",
				"tools.kind.skipped": "Saltato",
				"tools.kind.timeout": "Timeout",
				"tools.kind.network": "Errore di rete",
				"tools.resultOk": "riuscito",
				"tools.resultFail": "non riuscito",
				"tools.installing": "Installazione…",
				"tools.updating": "Aggiornamento…",
			"variant.label": "Le quattro varianti «· Git Bash»",
			"variant.hint": "Disattivo per impostazione predefinita: i quattro preset UFFICIALI ottengono Git Bash tramite la patch inline degli strumenti e l’elenco resta ufficiale. Attivo: registra le quattro varianti e smette di correggere i preset ufficiali — i due si escludono. Una sessione legata a un id di variante va riscelta dopo l’aggiornamento. Vale per le nuove sessioni.",
			"experimental.label": "Esecuzione nativa sperimentale / rifiuto sicuro",
			"experimental.hint": "Attivo per impostazione predefinita: rifiuta Git Bash su Windows con accesso limitato o non determinato e offre gitbash_native / gitbash_to_native_path. Le modifiche valgono per le chiamate successive delle sessioni esistenti. Disattivando si nascondono e disabilitano entrambi gli strumenti e si ripristina Bash esplicitamente UNCONFINED, senza restrizioni di scrittura dei file tramite shell. Per mantenere il rifiuto sicuro, selezionare personalmente danger-full-access nel controllo della modalità di accesso della sessione.",
			"pathTool.label": "Strumento percorsi (gitbash_to_native_path)",
			"pathTool.hint": "Attivo per impostazione predefinita: registra gitbash_to_native_path insieme all’esecuzione nativa sperimentale per convertire i percorsi /c/... in percorsi Windows. Disattivarlo nasconde e disabilita solo questo strumento; gitbash_native e il rifiuto fail-closed restano gestiti dall’interruttore sopra. Le modifiche valgono subito per le chiamate successive; l’elenco degli strumenti si aggiorna dopo il riavvio di DSH.",
			"gptc.label": "SDK PTC globale (richiede riavvio)",
			"gptc.hint": "Disattivato per impostazione predefinita. Scrive nel patch del profilo: native disattivato e ptc attivato, così gli agent senza executor nativo esplicitamente delimitato usano l’SDK run_code con Git Bash e senza pwsh separato. Ha effetto dopo il riavvio di DSH. preset-minimal NON è supportato: la sua persona complete cancella l’SDK; mantieni un override del preset dedicato per minimal. Disattivazione o disinstallazione ritira solo le righe scritte da questo interruttore e rimaste invariate; le righe scritte a mano o modificate dopo, inclusi i commenti, sono conservate.",
			"gptc.manualHint": "Nota: se PTC resta attivo dopo lo spegnimento, le due righe executor nel patch del profilo sono state modificate e conservate; controlla quelle righe o kept-user-choice / lifted-partial nel log dell’host.",
			"pwsh.label": "Strumento pwsh (PowerShell ufficiale)",
			"pwsh.hint": "Disattivo per impostazione predefinita: quando attivo, lo strumento pwsh ufficiale dell'host diventa visibile alle sessioni — VERO PowerShell (il resolver ufficiale preferisce automaticamente PowerShell 7) per lavoro Windows nativo (registro/servizi/WMI). Disattivo (predefinito), resta nascosto e l'host resta bash-first. Nulla da installare in più; il vecchio strumento laterale PowerShell 7 è andato in pensione con la nuova architettura. Instrada comunque i comandi prima tramite lo strumento bash.",
			"fctx.label": "Strumenti file FastCtx (gb_*)",
			"fctx.hint": "Disattivato per impostazione predefinita (deprecato dalla v0.39.4; riattivabile esplicitamente): pubblica gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: letture in batch con budget di token, rilevamento della codifica). AGGIUNTE ai read/grep/glob/edit ufficiali — quelli ufficiali mantengono la sandbox dei file e restano la scelta predefinita. Si ritira automaticamente con dsh-ops installato.",
			},
			/* locale: ja */
			"ja": {
				"title": "Git Bash パス方言",
				"cardDesc": "すべてのツールで /c/ POSIX パス形式に統一(既定ではオン)",
				"state.label": "現在の状態",
				"state.on": "有効",
				"state.off": "無効",
				"switch.on": "有効にする",
				"switch.off": "無効にする",
				"error": "書き込みに失敗しました",
				"hint": "有効にすると、すべてのツール(bash コマンドと workdir、read/write/edit/read_image/glob/grep と present のパス引数)が MSYS ドライブルートの POSIX パス(/c/Users/...)を使います。bash のネイティブな習慣——ホームの ~、/tmp、/dev/null、/usr——も、bash 自身が解決するのとまったく同じようにすべてのツールで動作し、パスフィールドはホストが自動的に変換します。無効にすると dsh 本来の動作(ファイルツールは Windows パス)に戻ります。bash はプラグインがインストールされている限り常に Git Bash で、このスイッチの影響を受けません。",
				"sec.mode": "モード",
				"sec.inline": "インラインツール",
				"sec.executor": "実行エンジン",
				"sec.peer": "プラグイン連携",
				"sec.dialect": "パス方言",
				"sec.terminal": "端末",
				"mnts.label": "仮想パスマウント",
				"mnts.hint": "bash 固有の習慣——~ ホーム、/tmp、/usr——は Git Bash のマウントテーブルで全ツールに解決;オフなら /c/ ドライブルートのみ。",
				"errs.label": "エラーパス翻訳",
				"errs.hint": "ファイルツールと run_code のエラー内の Windows パスを /c/ 形式に書き戻します(プログラムが捕捉したメッセージも含む);オフなら原文維持。",
				"split.label": "glob 絶対パターン分割",
				"split.hint": "絶対 glob パターンを path + 相対パターンに分割;オフならそのまま渡します。",
				"code.label": "run_code プログラム内のパス",
				"code.strict": "厳密（Strict）",
				"code.legacy": "従来（Legacy）",
				"code.hint": "Strict（既定）では TypeScript の文字列をそのまま保持します。⚠ Legacy では MSYS パスに見える文字列を変換するため、ルートや検索語を誤って変更する場合があります。",
				"temp.label": "run_code の一時フォルダー",
				"temp.hint": "未設定の TEMP/TMP だけを補います。個別に設定するまでは以前の codePaths 設定（既定は有効）を引き継ぎます。ソースコードを一切変更しない場合は Strict を選び、この項目を無効にしてください。",
				"bashmiss.title": "Git Bash が見つかりません — コマンドを実行できません",
				"bashmiss.body": "本プラグインは Git for Windows 付属の bash のみを受け付け(WSL・MSYS2・Cygwin の bash は拒否)、PowerShell/cmd へフォールバックしません —— 動くシェルを黙って差し替えるのではなく、失敗として報告します。下に bash.exe のフルパスを入力するか、先に Git for Windows をインストールしてください。",
				"bashmiss.tried": "順に確認した場所(すべて拒否):",
				"bashmiss.download": "Git for Windows をダウンロード",
				"bashmiss.where": "後から「設定 → プラグイン → dsh-gitbash-shell → Git Bash パス」でも入力できます。host の起動ログにも同じ一覧があります。",
				"bashmiss.close": "閉じる",
				"sub.label": "サブエージェント/チームメンバーも Git Bash を使う",
				"sub.hint": "オン(既定):サブエージェントとチームメンバー(ネスト含む)は、メインエージェントと同じプロンプト方言・パス引数の翻訳・結果エコー・DSH_PATH_DIALECT の事実を受け取ります。オフ:これらはメインエージェントのみに適用され、委譲されたエージェントは公式の shell セマンティクスで動作します(プロンプト改写なし、パス翻訳なし)。なお dsh はプロセスごとに shell 実行器を 1 つだけ持つため、Git Bash バイナリ自体は常に全体共通です。このスイッチが制御するのは方言/翻訳の層です。",
				"local.label": "ローカルツール",
				"local.hint": "パス引数の翻訳は、このマシン上で実行されるツールにのみ適用されます(公式のファイル/シェルツールと ops_/gb_ ブリッジは組み込み済み)。WSL、SSH、コンテナなど別のマシンへパスを渡すツールにはそのまま渡されます。ここに名前または prefix* パターンをカンマか空白区切りで追加してください。",
				"term.label": "サイドバー端末を引き継ぐ",
				"term.hint": "既定でオン:Windows では公式の「新しいターミナル」の shell を検出した Git Bash に設定します(公式の設定エディター経由で公式 terminal-controller 行に書き込み)。これがないと dsh は環境既定の shell で端末を起動し、PATH の bash はしばしば WSL ランチャーなので新しい端末は Ubuntu で動きます。書き込むのはその行に独自の shell が**ない**ときだけです。明示的な選択は決して上書きせず、ホストログに記録するだけです。新しい端末には即時反映され、開いている端末はそのままです。 注意:このスイッチを切っても**今後**の自動書き込みが止まるだけで、すでにプロファイル設定に書き込まれた shell フィールドは削除されません。完全に元へ戻すには、プロファイル patch の terminal-controller 行から shell フィールドを削除して DSH を再起動してください。",
				"eol.label": "Git の行末(Linux と同じ)",
				"eol.hint": "モデルが実行する git コマンドは Linux と同じ挙動になります: core.autocrlf=input、core.eol=lf。あなたのターミナルやリポジトリの .gitattributes は影響を受けません。",
				"bash.label": "Git Bash パス",
				"bash.hint": "カスタム bash.exe の完全パス;空欄なら自動検出。",
				"bash.saveFailed": "保存が反映されません:ホストがこの書き込みを拒否しました —— パスが存在し Git for Windows の bash か確認するか、ホストログを見てください",
				"bash.save": "保存",
				"bash.saved": "保存済み",
				"init.label": "bash 初期化スクリプト",
				"init.hint": "空 = 無効。スクリプトのパスを入れると、このプラグインが実行するすべての bash コマンドが bash 標準の BASH_ENV 機構で最初にそれを読み込みます — fnm / nvm の初期化に最適な場所です(そこに eval \"$(fnm env)\" と書けば、どのコマンドでも node/npm が見えるようになります)。スクリプトの出力はコマンドの出力に混ざるので、中で echo しないでください。再起動不要で即時反映されます。",
				"adopt.label": "サイドバーターミナルを引き継ぐ",
				"adopt.hint": "オン(既定)では dsh-better-sidebar のターミナルシェルに Git Bash を書き込みます。オフにすると以前の値へ戻し、手動で選択した設定には決して触れません。モデル側の bash ツールには影響しません——それはプラグイン本体が提供します。",
				"sec.dedupe": "PTC 創造モードとの重複排除",
				"dedupe.label": "「創造モード · Git Bash」の重複項目",
				"dedupe.hint": "dsh-ptc-cordis-preset を併用している場合、連携により相手の「PTC 創造モード」はすでに Git Bash 版であり、本プラグインの「創造モード · Git Bash」と同じものを指します。重複排除を有効にすると本プラグインは自前の項目を登録しなくなります(名簿が 1 件減ります)。既定は無効で、4 つのバリアントは変わりません。このスイッチは相手の設定カードにあるものと同一で、両側が同じ状態を共有し、どちらかで変更すればもう一方へ即座に同期されます。dsh-ptc-cordis-preset がインストールされているときだけ表示されます。",
				"sec.diag": "診断と一時出力",
				"diag.unknown": "不明",
				"diag.access": "権限",
				"diag.tools": "登録数 / ルートでの表示数（エージェント別）",
				"diag.jobs": "ジョブ（実行中 / 終了）",
				"diag.space": "一時出力（保存済み / 予約済み / 上限）",
				"diag.writers": "書き込み中 / 制限回数",
				"diag.preview": "削除プレビュー（保護中 / 期限切れ / 回収可能）",
				"diag.copy": "機密情報を除いたレポートをコピー",
				"diag.copied": "コピーしました",
				"diag.failed": "コピー失敗",
				"diag.quota": "上限（MiB）",
				"diag.hours": "保持期間（時間）",
				"diag.all": "フォアグラウンドの短い出力も保存",
				"diag.note": "オフの場合も、バックグラウンドジョブ（タイムアウト後に移行したものを含む）は上限内で stdout と stderr の保存を試みます。上限が 0 の場合、新しいファイルは作成されません。集計は今回の有効化以降のみです。期限は目安で、ファイルは自動削除されません。",
				"sec.tools": "ターミナルツール",
				"tools.hint": "winget の公式ソースから定番のコマンドラインツールを導入します。すでに入っているものは再インストールせず、LLVM や WinLibs などが提供するツールチェーンは更新しません(入手元を表示するだけです)。",
				"tools.refresh": "状態を更新",
				"tools.run": "選択したものをインストール / 更新",
				"tools.selectMissing": "導入可能なものを選択",
				"tools.loading": "確認中…",
				"tools.nowinget": "winget が見つからないため、インストールも更新もできません。Windows 10 1809 以降に同梱されています。Microsoft Store で「アプリ インストーラー」を更新してください。",
				"tools.state.missing": "未インストール",
				"tools.state.external": "あり(別の入手元)",
				"tools.state.managed": "更新あり",
				"tools.state.current": "最新",
				"tools.adminHint": "管理者権限が必要です。UAC の画面が表示されるので、この PC で承認してください",
				"tools.working": "処理中",
				"tools.cancel": "キャンセル",
				"tools.cancelledNote": "中止しました:完了した項目の結果は保持され、残りはスキップされました。",
				"tools.kind.cancelled": "中止",
				"tools.kind.skipped": "スキップ",
				"tools.kind.timeout": "タイムアウト",
				"tools.kind.network": "ネットワーク失敗",
				"tools.resultOk": "成功",
				"tools.resultFail": "失敗",
				"tools.installing": "インストール中…",
				"tools.updating": "更新中…",
			"variant.label": "4 つの「· Git Bash」バリアント",
			"variant.hint": "既定はオフ:公式 4 プリセットはインラインツールパッチで Git Bash を得られ、一覧は公式のまま。オンにすると 4 バリアントを登録し、公式プリセットへのパッチを停止(両者は排他)。バリアント id に固定されたセッションはアップグレード後に再選択が必要。新規セッションに適用。",
			"experimental.label": "実験的なネイティブ実行 / 安全な拒否",
			"experimental.hint": "既定でオン：Windows の制限付き、または未確定のアクセスモードでは Git Bash を拒否し、gitbash_native / gitbash_to_native_path を提供します。変更は既存セッションの次の呼び出しから適用されます。オフにすると両ツールを非表示・無効化し、UNCONFINED と明示された従来の Bash に戻ります。シェルによるファイル書き込み制限は適用されません。安全な拒否を維持する場合は、ユーザー自身がセッションのアクセスモード設定で danger-full-access を選択してください。",
			"pathTool.label": "パスツール（gitbash_to_native_path）",
			"pathTool.hint": "既定で有効：「実験的なネイティブ実行」とともに gitbash_to_native_path を登録し、/c/... 形式のパスを Windows パスへ変換します。オフにするとこのツールだけを非表示・無効化し、gitbash_native と fail-closed の拒否は上のスイッチのままです。変更は次の呼び出しから即時反映され、ツール一覧は DSH の再起動後に更新されます。",
			"gptc.label": "グローバル PTC SDK（再起動後に適用）",
			"gptc.hint": "デフォルトはオフ。profile patch に native 無効・ptc 有効を書き込み、明示的にスコープされた native executor を持たない agent が run_code SDK 経由でツールを呼び出すようにします。SDK には Git Bash が含まれ、独立した pwsh はありません。DSH の再起動後に有効になります。preset-minimal はサポート外です。complete persona が SDK を消去するため、minimal 用の preset オーバーライドは自分で維持してください。オフ・無効化・アンインストール時には、このスイッチが書き込み、その後変更されていない行だけを撤回します。手書きまたは後で編集された行（コメントを含む）は保持されます。",
			"gptc.manualHint": "注意:オフにしても PTC が有効なままなら、profile patch の 2 つの executor 行が編集されて残っています。その行、またはホストログの kept-user-choice / lifted-partial を確認してください。",
			"pwsh.label": "pwsh ツール(公式 PowerShell)",
			"pwsh.hint": "既定はオフ:オンにすると、ホスト公式の pwsh ツールがセッションから見えるようになります — 本物の PowerShell です(公式リゾルバが自動で PowerShell 7 を優先)。レジストリ/サービス/WMI など Windows ネイティブ作業にそのまま使えます。オフ(既定)では非表示のまま、ホストは bash 優先を保ちます。追加インストールは一切不要。旧 PowerShell 7 バイパスツールは新アーキテクチャで退役しました。コマンドは引き続き bash ツールを優先してください。",
			"fctx.label": "FastCtx ファイルツール(gb_*)",
			"fctx.hint": "既定はオフ(v0.39.4 で非推奨;明示的に有効化可):gb_inspect_local_file / gb_grep / gb_glob / gb_replace を公開(Rust:トークン予算付き一括読み取り、エンコーディング検出)。公式 read/grep/glob/edit への追加であり、公式ツールはファイルサンドボックスを保ち既定の推奨のまま。dsh-ops が入ると自動で退きます。",
			},
			/* locale: ko */
			"ko": {
				"title": "Git Bash 경로 방언",
				"cardDesc": "모든 도구에 하나의 /c/ POSIX 경로 형식 사용(기본값 켜짐)",
				"state.label": "현재 상태",
				"state.on": "사용",
				"state.off": "사용 안 함",
				"switch.on": "사용",
				"switch.off": "사용 안 함",
				"error": "쓰기 실패",
				"hint": "켜면 모든 도구(bash 명령과 workdir, read/write/edit/read_image/glob/grep 및 present의 경로 인수)가 MSYS 드라이브 루트 POSIX 경로(/c/Users/...)를 사용합니다. bash 고유 습관——홈의 ~, /tmp, /dev/null, /usr——도 bash 자신이 해석하는 그대로 모든 도구에서 작동하며 호스트가 경로 필드를 자동 변환합니다. 끄면 dsh 기본 동작(파일 도구에 Windows 경로 사용)으로 돌아갑니다. 플러그인이 설치되어 있는 동안 bash는 항상 Git Bash이며 이 스위치의 영향을 받지 않습니다.",
				"sec.mode": "모드",
				"sec.inline": "인라인 도구",
				"sec.executor": "실행기",
				"sec.peer": "플러그인 연동",
				"sec.dialect": "경로 방언",
				"sec.terminal": "터미널",
				"mnts.label": "가상 경로 마운트",
				"mnts.hint": "bash 고유 습관——~ 홈, /tmp, /usr——은 Git Bash 마운트 테이블로 모든 도구에서 해석; 끄면 /c/ 드라이브 루트만.",
				"errs.label": "오류 경로 번역",
				"errs.hint": "파일 도구와 run_code 오류의 Windows 경로를 /c/ 형식으로 되돌립니다(프로그램이 잡은 메시지 포함); 끄면 원문 유지.",
				"split.label": "glob 절대 패턴 분할",
				"split.hint": "절대 glob 패턴을 path + 상대 패턴으로 분할; 끄면 그대로 전달.",
				"code.label": "run_code 프로그램 경로",
				"code.strict": "엄격 모드(Strict)",
				"code.legacy": "이전 방식(Legacy)",
				"code.hint": "Strict(기본값)는 TypeScript 문자열을 그대로 유지합니다. ⚠ Legacy는 MSYS 경로처럼 보이는 문자열을 변환하므로 라우트나 검색어를 잘못 바꿀 수 있습니다.",
				"temp.label": "run_code 임시 폴더",
				"temp.hint": "설정되지 않은 TEMP/TMP 값만 채웁니다. 직접 선택하기 전에는 기존 codePaths 설정(기본값은 켜짐)을 따릅니다. 소스 코드를 그대로 유지하려면 Strict를 선택하고 이 옵션을 끄세요.",
				"bashmiss.title": "Git Bash를 찾을 수 없음 — 명령을 실행할 수 없습니다",
				"bashmiss.body": "이 플러그인은 Git for Windows에 포함된 bash만 허용하며(WSL·MSYS2·Cygwin bash는 거부), PowerShell/cmd로 되돌아가지 않습니다 — 실행 가능한 셸을 조용히 바꿔치기하지 않고 실패를 그대로 알립니다. 아래에 bash.exe 전체 경로를 입력하거나 먼저 Git for Windows를 설치하세요.",
				"bashmiss.tried": "순서대로 확인한 위치(모두 거부):",
				"bashmiss.download": "Git for Windows 다운로드",
				"bashmiss.where": "나중에 «설정 → 플러그인 → dsh-gitbash-shell → Git Bash 경로»에서도 입력할 수 있습니다. host 시작 로그에도 같은 목록이 있습니다.",
				"bashmiss.close": "닫기",
				"sub.label": "서브에이전트/팀원도 Git Bash 사용",
				"sub.hint": "켬(기본): 서브에이전트와 팀원(중첩 포함)은 메인 에이전트와 동일한 프롬프트 방언, 경로 인자 번역, 결과 에코, DSH_PATH_DIALECT 사실을 받습니다. 끔: 이것들은 메인 에이전트에만 적용되고 위임된 에이전트는 공식 shell 의미로 동작합니다(프롬프트 재작성 없음, 경로 번역 없음). 참고로 dsh는 프로세스당 shell 실행기가 하나뿐이라 Git Bash 바이너리 자체는 항상 전역입니다. 이 스위치는 방언/번역 계층을 제어합니다.",
				"local.label": "로컬 도구",
				"local.hint": "경로 인자는 이 머신에서 실행되는 도구에만 번역됩니다(공식 파일/셸 도구와 ops_/gb_ 브리지는 기본 포함). WSL, SSH, 컨테이너 또는 다른 머신으로 경로를 넘기는 도구는 경로를 그대로 받습니다. 여기에 이름이나 prefix* 패턴을 쉼표 또는 공백으로 구분해 추가하세요.",
				"term.label": "사이드바 터미널 자동 인수",
				"term.hint": "기본 켜짐: Windows에서 공식 «새 터미널»의 shell을 감지된 Git Bash로 설정합니다(공식 구성 편집기를 통해 공식 terminal-controller 행에 기록). 이것이 없으면 dsh는 환경 기본 shell로 터미널을 시작하고, PATH의 bash는 흔히 WSL 런처라서 새 터미널이 Ubuntu로 실행됩니다. 해당 행에 자체 shell이 **없을 때만** 기록하며, 명시적 선택은 절대 덮어쓰지 않고 호스트 로그에만 남깁니다. 새 터미널에는 즉시 적용되고 이미 열린 터미널은 그대로입니다. 참고: 이 스위치를 꺼도 앞으로의 자동 쓰기만 멈출 뿐, 이미 프로필 설정에 기록된 shell 필드는 삭제되지 않습니다. 완전히 원래대로 되돌리려면 프로필 patch의 terminal-controller 행에서 shell 필드를 지우고 DSH를 다시 시작하세요.",
				"eol.label": "Git 줄바꿈(Linux와 동일)",
				"eol.hint": "모델이 실행하는 git 명령은 Linux 동작을 따릅니다: core.autocrlf=input, core.eol=lf. 사용자의 터미널과 저장소의 .gitattributes는 영향을 받지 않습니다.",
				"bash.label": "Git Bash 경로",
				"bash.hint": "사용자 bash.exe 전체 경로; 비우면 자동 감지.",
				"bash.saveFailed": "저장이 반영되지 않았습니다: 호스트가 이 쓰기를 거부했습니다 — 경로가 존재하고 Git for Windows의 bash인지 확인하거나 호스트 로그를 보세요",
				"bash.save": "저장",
				"bash.saved": "저장됨",
				"init.label": "bash 초기화 스크립트",
				"init.hint": "비우면 꺼짐. 스크립트 경로를 넣으면 이 플러그인이 실행하는 모든 bash 명령이 bash 고유의 BASH_ENV 메커니즘으로 먼저 이 파일을 source 합니다 — fnm/nvm 초기화에 맞는 자리입니다(거기에 eval \"$(fnm env)\"를 적으면 모든 명령에서 node/npm이 보입니다). 스크립트가 출력하는 내용은 명령 출력에 섞이므로 echo를 넣지 마세요. 재시작 없이 즉시 적용됩니다.",
				"adopt.label": "사이드바 터미널 인수",
				"adopt.hint": "켜짐(기본)이면 dsh-better-sidebar 터미널 셸에 Git Bash를 기록하고, 끄면 이전 값을 복원하며 수동으로 고른 설정은 절대 건드리지 않습니다. 모델 측 bash 도구에는 영향이 없습니다 — 플러그인이 직접 제공합니다.",
				"sec.dedupe": "PTC 창조 모드와 중복 제거",
				"dedupe.label": "«창조 모드 · Git Bash» 중복 항목",
				"dedupe.hint": "dsh-ptc-cordis-preset을 함께 설치하면 연동으로 인해 상대의 «PTC 창조 모드»가 이미 Git Bash 버전이므로, 그것과 이 플러그인의 «창조 모드 · Git Bash»는 같은 것을 가리킵니다. 중복 제거를 켜면 이 플러그인은 자기 항목을 더 이상 등록하지 않습니다(명부에서 하나 줄어듦). 기본값은 꺼짐이며 네 가지 변형은 그대로 유지됩니다. 이 스위치는 상대 설정 카드에 있는 바로 그 스위치입니다 — 양쪽이 같은 상태를 공유하므로 어느 쪽에서 바꾸든 다른 쪽에 즉시 동기화됩니다. dsh-ptc-cordis-preset이 설치되어 있을 때만 표시됩니다.",
				"sec.diag": "진단 및 임시 출력",
				"diag.unknown": "알 수 없음",
				"diag.access": "권한",
				"diag.tools": "등록 / 루트에서 표시 (에이전트 수)",
				"diag.jobs": "작업 (실행 중 / 종료)",
				"diag.space": "임시 출력 (저장 / 예약 / 한도)",
				"diag.writers": "쓰기 작업 / 제한 횟수",
				"diag.preview": "정리 미리 보기 (보호 / 만료 / 회수 가능)",
				"diag.copy": "민감 정보가 제거된 보고서 복사",
				"diag.copied": "복사됨",
				"diag.failed": "복사 실패",
				"diag.quota": "한도 (MiB)",
				"diag.hours": "보관 기간 (시간)",
				"diag.all": "포그라운드 작업의 짧은 출력도 저장",
				"diag.note": "이 옵션을 꺼도 시간 초과로 전환된 작업을 포함한 백그라운드 작업은 한도 내에서 stdout과 stderr 저장을 시도합니다. 한도가 0이면 새 파일을 만들지 않습니다. 이번 활성화 이후의 통계만 표시합니다. 만료는 안내용이며 파일은 자동으로 삭제되지 않습니다.",
				"sec.tools": "터미널 도구",
				"tools.hint": "공식 winget 소스에서 자주 쓰는 명령줄 도구를 설치합니다. 이미 있는 것은 다시 설치하지 않고, LLVM·WinLibs 등이 제공하는 툴체인은 업그레이드하지 않습니다(출처만 표시합니다).",
				"tools.refresh": "상태 새로 고침",
				"tools.run": "선택 항목 설치 / 업그레이드",
				"tools.selectMissing": "설치 가능 항목 선택",
				"tools.loading": "확인 중…",
				"tools.nowinget": "winget을 찾을 수 없어 설치하거나 업그레이드할 수 없습니다. Windows 10 1809부터 기본 포함되며, Microsoft Store에서 “앱 설치 관리자”를 업데이트하세요.",
				"tools.state.missing": "설치되지 않음",
				"tools.state.external": "있음(다른 출처)",
				"tools.state.managed": "업그레이드 가능",
				"tools.state.current": "최신",
				"tools.adminHint": "관리자 권한이 필요합니다. UAC 창이 뜨면 이 PC에서 승인하세요",
				"tools.working": "처리 중",
				"tools.cancel": "취소",
				"tools.cancelledNote": "취소됨: 완료된 항목의 결과는 유지되고 나머지는 건너뛰었습니다.",
				"tools.kind.cancelled": "취소됨",
				"tools.kind.skipped": "건너뜀",
				"tools.kind.timeout": "시간 초과",
				"tools.kind.network": "네트워크 실패",
				"tools.resultOk": "성공",
				"tools.resultFail": "실패",
				"tools.installing": "설치 중…",
				"tools.updating": "업데이트 중…",
			"variant.label": "네 개의 «· Git Bash» 변형 프리셋",
			"variant.hint": "기본 꺼짐: 공식 4개 프리셋이 인라인 도구 패치로 Git Bash를 얻으며 목록은 공식 그대로입니다. 켜면 4개 변형을 등록하고 공식 프리셋 패칭을 중단합니다(상호 배타). 변형 id 에 고정된 세션은 업그레이드 후 다시 선택해야 합니다. 새 세션에 적용.",
			"experimental.label": "실험적 네이티브 실행 / 안전한 거부",
			"experimental.hint": "기본값은 켜짐입니다. 제한되거나 확인되지 않은 접근 모드에서 Windows Git Bash를 거부하고 gitbash_native / gitbash_to_native_path를 제공합니다. 변경은 기존 세션의 다음 호출부터 적용됩니다. 끄면 두 도구를 숨기고 비활성화하며, UNCONFINED로 명시된 기존 Bash 동작을 복원합니다. 이때 셸의 파일 쓰기 제한은 적용되지 않습니다. 안전한 거부를 유지하려면 사용자가 세션 접근 모드 설정에서 직접 danger-full-access를 선택하세요.",
			"pathTool.label": "경로 도구(gitbash_to_native_path)",
			"pathTool.hint": "기본적으로 켜짐: 실험적 네이티브 실행과 함께 gitbash_to_native_path를 등록하여 /c/... 경로를 Windows 경로로 변환합니다. 끄면 이 도구만 숨기고 비활성화하며, gitbash_native와 fail-closed 거부는 위 스위치가 계속 관리합니다. 변경은 다음 호출부터 즉시 적용되고 도구 목록은 DSH를 다시 시작한 뒤 갱신됩니다.",
			"gptc.label": "전역 PTC SDK(재시작 후 적용)",
			"gptc.hint": "기본값은 꺼짐입니다. profile patch에 native 끄기 및 ptc 켜기를 기록하여 명시적으로 범위가 지정된 native executor가 없는 agent가 run_code SDK를 통해 도구를 호출하게 합니다. SDK에는 Git Bash가 포함되고 별도의 pwsh는 없습니다. DSH를 재시작하면 적용됩니다. preset-minimal은 지원하지 않습니다. complete persona가 SDK를 지우므로 minimal용 preset 재정의는 직접 유지해야 합니다. 끄기, 비활성화 또는 제거 시 이 스위치가 쓰고 이후 변경되지 않은 행만 철회합니다. 손으로 썼거나 나중에 수정한 행(주석 포함)은 유지됩니다.",
			"gptc.manualHint": "주의: 끈 뒤에도 PTC가 계속 활성화되어 있다면 profile patch의 executor 행 두 개가 수정되어 남아 있는 것입니다. 해당 행이나 호스트 로그의 kept-user-choice / lifted-partial을 확인하세요.",
			"pwsh.label": "pwsh 도구(공식 PowerShell)",
			"pwsh.hint": "기본적으로 꺼짐: 켜면 호스트의 공식 pwsh 도구가 세션에 표시됩니다 — 진짜 PowerShell이며(공식 리졸버가 자동으로 PowerShell 7을 우선), 레지스트리/서비스/WMI 등 Windows 네이티브 작업에 바로 쓸 수 있습니다. 꺼짐(기본값)이면 숨겨진 채로 호스트는 bash 우선을 유지합니다. 추가 설치가 전혀 필요 없습니다. 이전 PowerShell 7 우회 도구는 새 아키텍처와 함께 은퇴했습니다. 명령은 여전히 bash 도구를 먼저 사용하세요.",
			"fctx.label": "FastCtx 파일 도구(gb_*)",
			"fctx.hint": "기본 꺼짐(v0.39.4부터 사용 중단;명시적으로 켤 수 있음): gb_inspect_local_file / gb_grep / gb_glob / gb_replace 를 공개합니다(Rust: 토큰 예산 기반 일괄 읽기, 인코딩 감지). 공식 read/grep/glob/edit 의 추가이며 공식 도구는 파일 샌드박스를 유지하고 기본 권장입니다. dsh-ops 가 설치되면 자동으로 물러납니다.",
			},
			/* locale: nl */
			"nl": {
				"title": "Git Bash-paddialect",
				"cardDesc": "Eén /c/ POSIX-padvorm voor alle tools (standaard aan)",
				"state.label": "Huidige status",
				"state.on": "Ingeschakeld",
				"state.off": "Uitgeschakeld",
				"switch.on": "Inschakelen",
				"switch.off": "Uitschakelen",
				"error": "schrijven mislukt",
				"hint": "Ingeschakeld: alle tools (bash-opdrachten en workdir, padargumenten van read/write/edit/read_image/glob/grep en present) gebruiken POSIX-paden vanaf de MSYS-schijfwortel (/c/Users/...); bash-eigen gewoonten — ~ voor de home-map, /tmp, /dev/null, /usr — werken in elke tool precies zoals bash ze zelf oplost, en de host vertaalt de padvelden automatisch. Uitgeschakeld herstelt het oorspronkelijke dsh-gedrag (Windows-paden voor bestandstools). Bash is altijd Git Bash zolang de plugin is geïnstalleerd; deze schakelaar bepaalt alleen het paddialect tussen de tools.",
				"sec.mode": "Modus",
				"sec.inline": "Inline tools",
				"sec.executor": "Executor",
				"sec.peer": "Plug-in-integraties",
				"sec.dialect": "Paddialect",
				"sec.terminal": "Terminal",
				"mnts.label": "Virtuele pad-mounts",
				"mnts.hint": "Bash-eigen gewoonten — ~ home, /tmp, /usr — lossen op via de Git Bash-mount tabel in elke tool; uit = alleen /c/-schijfwortels.",
				"errs.label": "Foutpad-vertaling",
				"errs.hint": "Windows-paden in fouten van bestandstools en run_code keren terug als /c/ — ook het bericht dat een programma opvangt; uit behoudt de brontekst.",
				"split.label": "Glob absoluut-patroon-splitsing",
				"split.hint": "Een absoluut glob-patroon splitst in pad + relatief patroon; uit geeft het ongewijzigd door.",
				"code.label": "paden in run_code-programma's",
				"code.strict": "Strikt (Strict)",
				"code.legacy": "Oude modus (Legacy)",
				"code.hint": "Strict (standaard) laat TypeScript-teksten intact. ⚠ Legacy zet teksten om die op MSYS-paden lijken en kan zo per ongeluk routes of zoektermen wijzigen.",
				"temp.label": "Tijdelijke map voor run_code",
				"temp.hint": "Vult alleen ontbrekende TEMP/TMP-waarden in. Tot je zelf kiest, geldt de oude instelling codePaths (standaard aan). Kies Strict en schakel deze optie uit om de broncode intact te laten.",
				"bashmiss.title": "Git Bash niet gevonden — opdrachten kunnen niet lopen",
				"bashmiss.body": "Deze plugin accepteert alleen de bash van Git for Windows (bash van WSL, MSYS2 en Cygwin wordt geweigerd) en valt nooit terug op PowerShell/cmd — hij meldt de storing in plaats van stil iets werkends in te zetten. Vul hieronder het volledige pad naar bash.exe in, of installeer eerst Git for Windows.",
				"bashmiss.tried": "In volgorde geprobeerd (alle geweigerd):",
				"bashmiss.download": "Git for Windows downloaden",
				"bashmiss.where": "Je kunt dit later ook invullen onder ‘Instellingen → Plugins → dsh-gitbash-shell → Git Bash-pad’; het opstartlogboek van de host bevat dezelfde lijst.",
				"bashmiss.close": "Sluiten",
				"sub.label": "Subagenten/teammaten gebruiken Git Bash",
				"sub.hint": "Aan (standaard): subagenten en teamleden — ook geneste — krijgen hetzelfde promptdialect, dezelfde padargument-vertaling, dezelfde resultaat-echo en hetzelfde DSH_PATH_DIALECT-feit als de hoofdagent. Uit: die gelden alleen voor de hoofdagent en gedelegeerde agenten draaien met de officiële shell-semantiek (geen promptherschrijving, geen padvertaling). Let op: dsh heeft één shell-uitvoerder per proces, dus het Git Bash-binary blijft globaal; deze schakelaar beheert de dialect-/vertaallagen.",
				"local.label": "Lokale tools",
				"local.hint": "Padargumenten worden alleen vertaald voor tools die op DEZE machine draaien (officiële bestands- en shell-tools plus de ops_- en gb_-bruggen zijn ingebouwd). Tools die paden doorgeven aan WSL, SSH, containers of een andere machine ontvangen ze ongewijzigd; voeg hier namen of prefix*-patronen toe, gescheiden door komma's of spaties.",
				"term.label": "Zijbalkterminal overnemen",
				"term.hint": "Standaard aan: op Windows wordt de shell van de officiële ‘nieuwe terminal’ gezet op de gevonden Git Bash (geschreven in de officiële terminal-controller-regel via de officiële configuratie-editor). Zonder dit start dsh de terminal met de omgevings-standaardshell, en de bash in PATH is vaak de WSL-starter — dan draait de nieuwe terminal Ubuntu. Er wordt alleen geschreven als die regel GEEN eigen shell heeft; een expliciete keuze wordt nooit overschreven, alleen in het hostlogboek vermeld. Nieuwe terminals gebruiken het direct, al geopende behouden hun shell. Let op: deze schakelaar uitzetten stopt alleen TOEKOMSTIGE schrijfacties — een al in de profielconfiguratie geschreven shell-veld wordt niet verwijderd. Voor exact de oorspronkelijke staat: verwijder het shell-veld uit de terminal-controller-regel in de profielpatch en herstart DSH.",
				"eol.label": "Git regeleinden (zoals Linux)",
				"eol.hint": "Git-opdrachten die het model uitvoert volgen Linux-gedrag: core.autocrlf=input, core.eol=lf. Je eigen terminal en de .gitattributes van een repo blijven onaangetast.",
				"bash.label": "Git Bash-pad",
				"bash.hint": "Volledig pad van een aangepaste bash.exe; leeg = automatisch detecteren.",
				"bash.saveFailed": "Opslaan had geen effect: de host weigerde deze schrijfactie — controleer of het pad bestaat en naar Git for Windows’ bash wijst, of lees het hostlogboek",
				"bash.save": "Opslaan",
				"bash.saved": "Opgeslagen",
				"init.label": "bash-initialisatiescript",
				"init.hint": "Leeg = uit. Vul een scriptpad in en elke bash-opdracht die deze plug-in uitvoert, laadt het eerst via het eigen BASH_ENV-mechanisme van bash — de juiste plek voor fnm/nvm-initialisatie (zet daar eval \"$(fnm env)\" en node/npm is bij elke opdracht zichtbaar). Wat het script print komt in de uitvoer van de opdracht terecht, dus geen echo erin. Geldt direct, zonder herstart.",
				"adopt.label": "Zijbalkterminal overnemen",
				"adopt.hint": "Aan (standaard) schrijft Git Bash als shell van de dsh-better-sidebar-terminal; uit herstelt de vorige waarde en raakt nooit een handmatige keuze aan. De bash-tool van het model blijft buiten beschouwing — die levert de plugin zelf.",
				"sec.dedupe": "Deduplicatie met de PTC-creatiemodus",
				"dedupe.label": "Dubbele vermelding ‘creatiemodus · Git Bash’",
				"dedupe.hint": "Als dsh-ptc-cordis-preset meegaat, is zijn ‘PTC-creatiemodus’ door de koppeling al de Git Bash-variant, dus die en de ‘creatiemodus · Git Bash’ van deze plugin wijzen op hetzelfde. Met deduplicatie aan registreert deze plugin die eigen vermelding niet meer (één minder in de lijst); standaard uit, waardoor de vier varianten ongewijzigd blijven. Deze schakelaar is dezelfde als op de instellingenkaart van de andere kant — beide kanten delen één status, een wijziging aan één kant synct direct naar de andere. Alleen zichtbaar zolang dsh-ptc-cordis-preset is geïnstalleerd.",
				"sec.diag": "Diagnose en tijdelijke uitvoer",
				"diag.unknown": "Onbekend",
				"diag.access": "Toegang",
				"diag.tools": "Geregistreerd / zichtbaar op hoofdniveau (agenten)",
				"diag.jobs": "Taken (actief / afgerond)",
				"diag.space": "Tijdelijk (opgeslagen / gereserveerd / limiet)",
				"diag.writers": "Actieve schrijvers / beperkingen",
				"diag.preview": "Opschoningsvoorbeeld (beschermd / verlopen / vrij te maken)",
				"diag.copy": "Geanonimiseerd rapport kopiëren",
				"diag.copied": "Gekopieerd",
				"diag.failed": "Kopiëren mislukt",
				"diag.quota": "Limiet (MiB)",
				"diag.hours": "Bewaartermijn (uren)",
				"diag.all": "Ook korte uitvoer van voorgrondtaken opslaan",
				"diag.note": "Ook als deze optie uitstaat, proberen achtergrondtaken stdout en stderr binnen de limiet op te slaan. Dit geldt ook voor taken die na een time-out op de achtergrond doorgaan. Bij een limiet van nul worden geen nieuwe bestanden gemaakt. Statistieken gelden alleen voor deze activering. De vervaldatum is indicatief. Bestanden worden niet automatisch verwijderd.",
				"sec.tools": "Terminalhulpmiddelen",
				"tools.hint": "Installeert gangbare opdrachtregelprogramma’s uit de officiële winget-bron. Wat al aanwezig is wordt nooit opnieuw geïnstalleerd, en een toolchain van LLVM, WinLibs en dergelijke wordt nooit bijgewerkt — de herkomst wordt alleen getoond.",
				"tools.refresh": "Status vernieuwen",
				"tools.run": "Geselecteerde installeren / bijwerken",
				"tools.selectMissing": "Installeerbare selecteren",
				"tools.loading": "Controleren…",
				"tools.nowinget": "winget is niet gevonden, dus er kan niets worden geïnstalleerd of bijgewerkt. Het zit sinds Windows 10 1809 in het systeem; werk “App Installer” bij in de Microsoft Store.",
				"tools.state.missing": "Niet geïnstalleerd",
				"tools.state.external": "Aanwezig (andere bron)",
				"tools.state.managed": "Update beschikbaar",
				"tools.state.current": "Bijgewerkt",
				"tools.adminHint": "Vereist beheerdersrechten: er verschijnt een UAC-venster — bevestig dat op deze computer",
				"tools.working": "Bezig",
				"tools.cancel": "Annuleren",
				"tools.cancelledNote": "Geannuleerd: voltooide items behouden hun resultaat; de rest is overgeslagen.",
				"tools.kind.cancelled": "Geannuleerd",
				"tools.kind.skipped": "Overgeslagen",
				"tools.kind.timeout": "Time-out",
				"tools.kind.network": "Netwerkfout",
				"tools.resultOk": "geslaagd",
				"tools.resultFail": "mislukt",
				"tools.installing": "Installeren…",
				"tools.updating": "Bijwerken…",
			"variant.label": "De vier «· Git Bash»-varianten",
			"variant.hint": "Standaard uit: de vier OFFICIËLE presets krijgen Git Bash via de inline-toolpatch en de lijst blijft officieel. Aan: registreert de vier varianten en stopt het patchen van de officiële presets — sluit elkaar uit. Een sessie die aan een variant-id vastzit moet na een upgrade opnieuw kiezen. Geldt voor nieuwe sessies.",
			"experimental.label": "Experimentele native uitvoering / veilige weigering",
			"experimental.hint": "Standaard AAN: weigert Windows Git Bash bij beperkte of onbepaalde toegang en biedt gitbash_native / gitbash_to_native_path aan. Wijzigingen gelden voor volgende aanroepen in bestaande sessies. UIT verbergt en deactiveert beide tools en herstelt het expliciet UNCONFINED gemarkeerde Bash-gedrag, zonder beperkingen op schrijven via de shell. Om veilige weigering te behouden, kiest u zelf danger-full-access in de toegangsmodus van de sessie.",
			"pathTool.label": "Padgereedschap (gitbash_to_native_path)",
			"pathTool.hint": "Standaard aan: registreert gitbash_to_native_path samen met Experimentele native uitvoering om /c/...-paden naar Windows-paden om te zetten. Uitschakelen verbergt en schakelt alleen dit gereedschap uit; gitbash_native en de fail-closed-weigering blijven onder de schakelaar hierboven vallen. Wijzigingen gelden direct voor volgende aanroepen; de gereedschapslijst wordt bijgewerkt na het herstarten van DSH.",
			"gptc.label": "Globale PTC SDK (van kracht na herstart)",
			"gptc.hint": "Standaard uit. Schrijft in de profile patch: native uit en ptc aan, zodat agents zonder expliciet begrensde native executor tools via de run_code SDK aanroepen, met Git Bash en zonder afzonderlijke pwsh. Wordt actief na een DSH-herstart. preset-minimal wordt NIET ondersteund: de complete persona wist de SDK; onderhoud zelf een preset-override voor minimal. Uitschakelen of verwijderen trekt alleen ongewijzigde rijen van deze schakelaar terug; handgeschreven of later bewerkte rijen, inclusief opmerkingen, blijven behouden.",
			"gptc.manualHint": "Let op: als PTC na uitschakelen actief blijft, zijn de twee executor-regels in de profile patch bewerkt en behouden; controleer die regels of kept-user-choice / lifted-partial in het hostlog.",
			"pwsh.label": "pwsh-hulpmiddel (officiële PowerShell)",
			"pwsh.hint": "Standaard uit: ingeschakeld wordt het officiële pwsh-hulpmiddel van de host zichtbaar voor sessies — ECHTE PowerShell (de officiële resolver geeft automatisch de voorkeur aan PowerShell 7) voor Windows-natief werk (register/services/WMI). Uit (de standaard) blijft het verborgen en blijft de host bash-first. Niets extra te installeren; het oude PowerShell-7-sidechannel-hulpmiddel is met de nieuwe architectuur met pensioen. Voer opdrachten nog steeds bij voorkeur uit via het bash-hulpmiddel.",
			"fctx.label": "FastCtx-bestandshulpmiddelen (gb_*)",
			"fctx.hint": "Standaard uit (verouderd sinds v0.39.4; expliciet inschakelen): publiceert gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: gelezen in batches met tokenbudget, coderingsdetectie). AANVULLINGEN op read/grep/glob/edit — de officiële hulpmiddelen houden de bestandssandbox en blijven de standaard. Trekt zich automatisch terug wanneer dsh-ops is geïnstalleerd.",
			},
			/* locale: pl */
			"pl": {
				"title": "Dialekt ścieżek Git Bash",
				"cardDesc": "Jedna postać ścieżki POSIX /c/ dla wszystkich narzędzi (domyślnie włączone)",
				"state.label": "Bieżący stan",
				"state.on": "Włączone",
				"state.off": "Wyłączone",
				"switch.on": "Włącz",
				"switch.off": "Wyłącz",
				"error": "zapis nie powiódł się",
				"hint": "Po włączeniu: wszystkie narzędzia (polecenia bash i workdir, argumenty ścieżek w read/write/edit/read_image/glob/grep i w present) używają ścieżek POSIX od korzenia dysku MSYS (/c/Users/...); natywne nawyki basha — ~ dla katalogu domowego, /tmp, /dev/null, /usr — działają w każdym narzędziu dokładnie tak, jak rozwiązuje je sam bash, a host automatycznie tłumaczy pola ścieżek. Wyłączenie przywraca natywne zachowanie dsh (ścieżki Windows dla narzędzi plikowych). Bash jest zawsze Git Bash, dopóki wtyczka jest zainstalowana; ten przełącznik reguluje wyłącznie dialekt ścieżek między narzędziami.",
				"sec.mode": "Tryb",
				"sec.inline": "Narzędzia wbudowane",
				"sec.executor": "Egzekutor",
				"sec.peer": "Integracje wtyczek",
				"sec.dialect": "Dialekt ścieżek",
				"sec.terminal": "Terminal",
				"mnts.label": "Wirtualne montowanie ścieżek",
				"mnts.hint": "Natywne nawyki basha — ~ home, /tmp, /usr — rozwiązują się przez tablicę montowań Git Bash w każdym narzędziu; wył. = tylko korzenie /c/.",
				"errs.label": "Tłumaczenie ścieżek błędów",
				"errs.hint": "Ścieżki Windows w błędach narzędzi plikowych i run_code wracają jako /c/ — także komunikat przechwycony przez program; wył. zachowuje oryginalny tekst.",
				"split.label": "Podział wzorców glob absolutnych",
				"split.hint": "Absolutny wzorzec glob dzieli się na ścieżkę + wzorzec względny; wył. przekazuje bez zmian.",
				"code.label": "ścieżki w programach run_code",
				"code.strict": "Ścisły (Strict)",
				"code.legacy": "Poprzedni (Legacy)",
				"code.hint": "Tryb Strict (domyślny) zachowuje ciągi znaków w TypeScript. ⚠ Tryb Legacy konwertuje ciągi przypominające ścieżki MSYS i może omyłkowo zmienić trasy lub wyszukiwane frazy.",
				"temp.label": "Katalog tymczasowy run_code",
				"temp.hint": "Uzupełnia tylko brakujące wartości TEMP/TMP. Do czasu dokonania wyboru obowiązuje stare ustawienie codePaths (domyślnie włączone). Aby zachować kod źródłowy bez zmian, wybierz Strict i wyłącz tę opcję.",
				"bashmiss.title": "Nie znaleziono Git Bash — polecenia nie mogą działać",
				"bashmiss.body": "Ta wtyczka akceptuje wyłącznie bash dołączony do Git for Windows (bash z WSL, MSYS2 i Cygwin jest odrzucany) i nigdy nie cofa się do PowerShell/cmd — zgłasza awarię zamiast po cichu podstawić działającą powłokę. Wpisz poniżej pełną ścieżkę do bash.exe albo najpierw zainstaluj Git for Windows.",
				"bashmiss.tried": "Sprawdzone po kolei (wszystkie odrzucone):",
				"bashmiss.download": "Pobierz Git for Windows",
				"bashmiss.where": "Możesz to też wpisać później w „Ustawienia → Wtyczki → dsh-gitbash-shell → Ścieżka Git Bash”; log startowy hosta zawiera tę samą listę.",
				"bashmiss.close": "Zamknij",
				"sub.label": "Subagenci/członkowie zespołu używają Git Bash",
				"sub.hint": "Wł. (domyślnie): subagenci i członkowie zespołu — także zagnieżdżeni — otrzymują ten sam dialekt podpowiedzi, tłumaczenie argumentów ścieżek, echo wyników i fakt DSH_PATH_DIALECT co agent główny. Wył.: dotyczy to tylko agenta głównego, a agenci delegowani działają według oficjalnej semantyki powłoki (bez przepisywania podpowiedzi i tłumaczenia ścieżek). Uwaga: dsh ma jeden executor powłoki na proces, więc binarka Git Bash pozostaje globalna; ten przełącznik steruje warstwami dialektu i tłumaczenia.",
				"local.label": "Narzędzia lokalne",
				"local.hint": "Argumenty ścieżek są tłumaczone tylko dla narzędzi działających na TYM komputerze (oficjalne narzędzia plikowe i powłoki oraz mostki ops_ i gb_ są wbudowane). Narzędzia przekazujące ścieżki do WSL, SSH, kontenera lub innej maszyny otrzymują je bez zmian; dodaj tutaj nazwy lub wzorce prefix*, oddzielone przecinkami lub spacjami.",
				"term.label": "Przejmij terminal boczny",
				"term.hint": "Domyślnie włączone: w Windows shell oficjalnego „nowego terminala“ jest ustawiany na wykryty Git Bash (zapis do oficjalnego wiersza terminal-controller przez oficjalny edytor konfiguracji). Bez tego dsh uruchamia terminal z domyślnym shellem środowiska, a bash w PATH to często launcher WSL — nowy terminal działa wtedy w Ubuntu. Zapis następuje tylko wtedy, gdy ten wiersz NIE ma własnego shella; wyraźny wybór nigdy nie jest nadpisywany, trafia jedynie do logu hosta. Nowe terminale korzystają od razu, otwarte zachowują swój shell. Uwaga: wyłączenie tego przełącznika wstrzymuje tylko PRZYSZŁE zapisy — nie usuwa pola shell już zapisanego w konfiguracji profilu. Aby wrócić dokładnie do stanu pierwotnego, usuń pole shell z wiersza terminal-controller w patchu profilu i uruchom DSH ponownie.",
				"eol.label": "końce linii Git (jak w Linuksie)",
				"eol.hint": "Polecenia git uruchamiane przez model działają jak w Linuksie: core.autocrlf=input, core.eol=lf. Twój terminal i .gitattributes repozytorium pozostają nietknięte.",
				"bash.label": "Ścieżka Git Bash",
				"bash.hint": "Pełna ścieżka własnego bash.exe; puste = autodetekcja.",
				"bash.saveFailed": "Zapis nie został zastosowany: host odrzucił ten zapis — sprawdź, czy ścieżka istnieje i wskazuje bash Git for Windows, albo przeczytaj log hosta",
				"bash.save": "Zapisz",
				"bash.saved": "Zapisano",
				"init.label": "Skrypt inicjalizacyjny bash",
				"init.hint": "Puste = wyłączone. Wskaż ścieżkę skryptu, a każde polecenie bash uruchamiane przez tę wtyczkę najpierw go wczyta przez natywny mechanizm BASH_ENV basha — właściwe miejsce na inicjalizację fnm/nvm (wpisz tam eval \"$(fnm env)\", a node/npm będzie widoczny w każdym poleceniu). Cokolwiek skrypt wypisze, trafi do wyjścia polecenia, więc nie używaj w nim echo. Działa od razu, bez restartu.",
				"adopt.label": "Przejmij terminal boczny",
				"adopt.hint": "Włączony (domyślnie) zapisuje Git Bash jako shell terminala dsh-better-sidebar; wyłączony przywraca poprzednią wartość i nigdy nie narusza ręcznie wybranego ustawienia. Narzędzie bash po stronie modelu jest nietknięte — zapewnia je sama wtyczka.",
				"sec.dedupe": "Deduplikacja z trybem tworzenia PTC",
				"dedupe.label": "Zduplikowany wpis „tryb tworzenia · Git Bash”",
				"dedupe.hint": "Gdy dsh-ptc-cordis-preset jest zainstalowany razem, jego „tryb tworzenia PTC” jest już dzięki powiązaniu wersją Git Bash, więc on i „tryb tworzenia · Git Bash” tej wtyczki oznaczają to samo. Po włączeniu deduplikacji ta wtyczka nie rejestruje już własnego wpisu (o jeden mniej w wykazie); domyślnie wyłączona, dzięki czemu cztery warianty pozostają bez zmian. Ten przełącznik to ten sam przełącznik na karcie ustawień drugiej strony — obie strony dzielą jeden stan, zmiana po jednej stronie natychmiast synchronizuje się z drugą. Widoczny tylko, gdy dsh-ptc-cordis-preset jest zainstalowany.",
				"sec.diag": "Diagnostyka i dane tymczasowe",
				"diag.unknown": "Nieznane",
				"diag.access": "Uprawnienia",
				"diag.tools": "Zarejestrowane / widoczne na poziomie głównym (liczba agentów)",
				"diag.jobs": "Zadania (aktywne / zakończone)",
				"diag.space": "Dane tymczasowe (zapisane / zarezerwowane / limit)",
				"diag.writers": "Aktywne zapisy / ograniczenia",
				"diag.preview": "Podgląd czyszczenia (chronione / wygasłe / do odzyskania)",
				"diag.copy": "Kopiuj zanonimizowany raport",
				"diag.copied": "Skopiowano",
				"diag.failed": "Kopiowanie nie powiodło się",
				"diag.quota": "Limit (MiB)",
				"diag.hours": "Okres przechowywania (godziny)",
				"diag.all": "Zapisuj też krótkie wyniki zadań na pierwszym planie",
				"diag.note": "Nawet po wyłączeniu tej opcji zadania w tle, także te przeniesione do tła po upływie limitu czasu, próbują zapisać stdout i stderr w ramach limitu miejsca. Przy limicie 0 nowe pliki nie powstają. Statystyki dotyczą tylko bieżącej aktywacji. Termin wygaśnięcia jest orientacyjny. Pliki nie są usuwane automatycznie.",
				"sec.tools": "Narzędzia terminala",
				"tools.hint": "Instaluje popularne narzędzia wiersza poleceń z oficjalnego źródła winget. To, co już jest, nie jest instalowane ponownie, a łańcuch narzędzi dostarczany przez LLVM, WinLibs itp. nie jest aktualizowany — pokazujemy tylko jego pochodzenie.",
				"tools.refresh": "Odśwież stan",
				"tools.run": "Zainstaluj / zaktualizuj wybrane",
				"tools.selectMissing": "Wybierz instalowalne",
				"tools.loading": "Sprawdzanie…",
				"tools.nowinget": "Nie znaleziono winget, więc nie można niczego zainstalować ani zaktualizować. Jest dołączony od Windows 10 1809; zaktualizuj „App Installer” w Microsoft Store.",
				"tools.state.missing": "Nie zainstalowano",
				"tools.state.external": "Obecne (inne źródło)",
				"tools.state.managed": "Dostępna aktualizacja",
				"tools.state.current": "Aktualne",
				"tools.adminHint": "Wymaga uprawnień administratora: pojawi się okno UAC — potwierdź je na tym komputerze",
				"tools.working": "Przetwarzanie",
				"tools.cancel": "Anuluj",
				"tools.cancelledNote": "Anulowano: ukończone pozycje zachowują wynik, pozostałe pominięto.",
				"tools.kind.cancelled": "Anulowano",
				"tools.kind.skipped": "Pominięto",
				"tools.kind.timeout": "Przekroczono czas",
				"tools.kind.network": "Błąd sieci",
				"tools.resultOk": "sukces",
				"tools.resultFail": "niepowodzenie",
				"tools.installing": "Instalowanie…",
				"tools.updating": "Aktualizowanie…",
			"variant.label": "Cztery warianty «· Git Bash»",
			"variant.hint": "Domyślnie wyłączone: cztery OFICJALNE presety dostają Git Bash przez inline-owy patch narzędzi, a lista pozostaje oficjalna. Włączenie rejestruje cztery warianty i zatrzymuje patchowanie oficjalnych presetów — opcje wykluczają się. Sesja przypięta do id wariantu musi zostać wybrana ponownie po aktualizacji. Dotyczy nowych sesji.",
			"experimental.label": "Eksperymentalne wykonanie natywne / bezpieczna odmowa",
			"experimental.hint": "Domyślnie WŁĄCZONE: odmawia uruchomienia Git Bash w Windows przy ograniczonym lub nieustalonym dostępie i udostępnia gitbash_native / gitbash_to_native_path. Zmiany dotyczą kolejnych wywołań w istniejących sesjach. Wyłączenie ukrywa i dezaktywuje oba narzędzia oraz przywraca Bash jawnie oznaczony jako UNCONFINED, bez ograniczeń zapisu plików przez powłokę. Aby zachować bezpieczną odmowę, wybierz samodzielnie danger-full-access w ustawieniu trybu dostępu sesji.",
			"pathTool.label": "Narzędzie ścieżek (gitbash_to_native_path)",
			"pathTool.hint": "Domyślnie włączone: rejestruje gitbash_to_native_path razem z eksperymentalnym wykonaniem natywnym, aby zamieniać ścieżki /c/... na ścieżki Windows. Wyłączenie ukrywa i wyłącza tylko to narzędzie; gitbash_native i odmowa fail-closed nadal zależą od przełącznika powyżej. Zmiany działają natychmiast dla kolejnych wywołań; lista narzędzi odświeża się po ponownym uruchomieniu DSH.",
			"gptc.label": "Globalny PTC SDK (wymaga restartu)",
			"gptc.hint": "Domyślnie wyłączone. Zapisuje w profile patch: native wyłączone i ptc włączone, dzięki czemu agenci bez jawnie ograniczonego native executor wywołują narzędzia przez run_code SDK z Git Bash i bez osobnego pwsh. Działa po restarcie DSH. preset-minimal NIE jest obsługiwany: jego complete persona usuwa SDK; utrzymuj własne nadpisanie presetu dla minimal. Wyłączenie lub odinstalowanie usuwa tylko niezmienione wiersze tego przełącznika; ręcznie napisane lub później zmienione wiersze, w tym komentarze, są zachowywane.",
			"gptc.manualHint": "Uwaga: jeśli po wyłączeniu PTC nadal działa, dwa wiersze executor w profile patch zostały zmienione i zachowane; sprawdź te wiersze lub kept-user-choice / lifted-partial w logu hosta.",
			"pwsh.label": "Narzędzie pwsh (oficjalny PowerShell)",
			"pwsh.hint": "Domyślnie wyłączone: po włączeniu oficjalne narzędzie pwsh hosta staje się widoczne dla sesji — PRAWDZIWY PowerShell (oficjalny resolver automatycznie preferuje PowerShell 7) do natywnej pracy w Windows (rejestr/usługi/WMI). Wyłączone (domyślnie) pozostaje ukryte, a host pozostaje bash-first. Niczego nie trzeba dodatkowo instalować; stare narzędzie poboczne PowerShell 7 przeszło na emeryturę wraz z nową architekturą. Polecenia nadal wykonuj najpierw przez narzędzie bash.",
			"fctx.label": "Narzędzia plików FastCtx (gb_*)",
			"fctx.hint": "Domyślnie wyłączone (przestarzałe od v0.39.4; można włączyć ręcznie): publikuje gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: odczyty wsadowe z budżetem tokenów, wykrywanie kodowania). DODATKI do oficjalnych read/grep/glob/edit — oficjalne narzędzia zachowują sandbox plików i pozostają domyślne. Wycofuje się automatycznie, gdy zainstalowano dsh-ops.",
			},
			/* locale: pt */
			"pt": {
				"title": "Dialeto de caminhos do Git Bash",
				"cardDesc": "Uma única forma de caminho POSIX /c/ para todas as ferramentas (ativada por padrão)",
				"state.label": "Estado atual",
				"state.on": "Ativada",
				"state.off": "Desativada",
				"switch.on": "Ativar",
				"switch.off": "Desativar",
				"error": "falha ao gravar",
				"hint": "Ativada: todas as ferramentas (comandos bash e workdir, argumentos de caminho de read/write/edit/read_image/glob/grep e de present) usam caminhos POSIX a partir da raiz da unidade MSYS (/c/Users/...); os hábitos nativos do bash — ~ para a pasta pessoal, /tmp, /dev/null, /usr — funcionam em cada ferramenta exatamente como o próprio bash os resolve, e o host traduz os campos de caminho automaticamente. Desativada restaura o comportamento nativo do dsh (caminhos Windows para as ferramentas de arquivo). O bash é sempre Git Bash enquanto o plugin estiver instalado; este interruptor rege apenas o dialeto de caminhos entre ferramentas.",
				"sec.mode": "Modo",
				"sec.inline": "Ferramentas inline",
				"sec.executor": "Executor",
				"sec.peer": "Integrações de plugins",
				"sec.dialect": "Dialeto de caminhos",
				"sec.terminal": "Terminal",
				"mnts.label": "Montagens de caminhos virtuais",
				"mnts.hint": "Hábitos nativos do bash — ~ home, /tmp, /usr — resolvem pela tabela de montagens do Git Bash em cada ferramenta; desligado = só raízes /c/.",
				"errs.label": "Tradução de caminhos de erro",
				"errs.hint": "Caminhos Windows nos erros das ferramentas e do run_code voltam como /c/ — incluindo a mensagem capturada pelo programa; desligado mantém o texto original.",
				"split.label": "Divisão de padrão glob absoluto",
				"split.hint": "Um padrão glob absoluto divide em caminho + padrão relativo; desligado passa-o inalterado.",
				"code.label": "caminhos em programas run_code",
				"code.strict": "Rigoroso (Strict)",
				"code.legacy": "Anterior (Legacy)",
				"code.hint": "Strict (predefinido) mantém as cadeias de texto em TypeScript. ⚠ Legacy converte textos que parecem caminhos MSYS e pode alterar rotas ou termos de pesquisa por engano.",
				"temp.label": "Pasta temporária de run_code",
				"temp.hint": "Preenche apenas os valores de TEMP/TMP em falta. Até escolher, aplica-se a definição anterior de codePaths (ativa por predefinição). Para manter o código-fonte intacto, escolha Strict e desative esta opção.",
				"bashmiss.title": "Git Bash não encontrado — os comandos não podem correr",
				"bashmiss.body": "Este plugin só aceita o bash incluído no Git for Windows (bash do WSL, MSYS2 e Cygwin são recusados) e nunca recorre ao PowerShell/cmd — reporta a falha em vez de substituir silenciosamente por algo executável. Introduza abaixo o caminho completo do bash.exe, ou instale primeiro o Git for Windows.",
				"bashmiss.tried": "Locais testados por ordem (todos recusados):",
				"bashmiss.download": "Transferir o Git for Windows",
				"bashmiss.where": "Também pode preencher mais tarde em «Definições → Plugins → dsh-gitbash-shell → Caminho do Git Bash»; o registo de arranque do host tem a mesma lista.",
				"bashmiss.close": "Fechar",
				"sub.label": "Subagentes/membros da equipa usam Git Bash",
				"sub.hint": "Ligado (padrão): subagentes e membros da equipa — incluindo aninhados — recebem o mesmo dialeto de prompt, tradução de caminhos nos argumentos, eco de resultados e o mesmo facto DSH_PATH_DIALECT que o agente principal. Desligado: isso aplica-se apenas ao agente principal e os agentes delegados correm com a semântica oficial da shell (sem reescrita do prompt nem tradução de caminhos). Nota: o dsh tem um único executor de shell por processo, pelo que o binário Git Bash continua global; este interruptor governa as camadas de dialeto e tradução.",
				"local.label": "Ferramentas locais",
				"local.hint": "Os caminhos nos argumentos só são traduzidos para ferramentas que rodam NESTA máquina (as ferramentas oficiais de arquivo e shell e as pontes ops_ e gb_ já estão incluídas). Ferramentas que repassam caminhos para WSL, SSH, contêineres ou outra máquina os recebem sem alteração; adicione aqui nomes ou padrões prefix*, separados por vírgulas ou espaços.",
				"term.label": "Adotar o terminal lateral",
				"term.hint": "Ativado por predefinição: no Windows, o shell do «novo terminal» oficial é definido para o Git Bash detetado (escrito na linha oficial terminal-controller através do editor de configuração oficial). Sem isto, o dsh inicia o terminal com o shell predefinido do ambiente, e o bash no PATH é muitas vezes o lançador WSL — o novo terminal corre então em Ubuntu. Só escreve quando essa linha NÃO tem shell próprio; uma escolha explícita nunca é substituída, apenas registada no log do anfitrião. Os novos terminais usam-no de imediato, os já abertos mantêm o seu shell. Nota: desligar este interruptor só impede escritas FUTURAS — não remove um campo shell já escrito na configuração do perfil. Para voltar exatamente ao original, apague o campo shell da linha terminal-controller no patch do perfil e reinicie o dsh.",
				"eol.label": "fins de linha do Git (como no Linux)",
				"eol.hint": "Os comandos git executados pelo modelo seguem o comportamento do Linux: core.autocrlf=input, core.eol=lf. O seu terminal e os .gitattributes do repositório não são afetados.",
				"bash.label": "Caminho do Git Bash",
				"bash.hint": "Caminho completo de um bash.exe personalizado; vazio = detecção automática.",
				"bash.saveFailed": "A gravação não teve efeito: o anfitrião recusou esta escrita — confirme que o caminho existe e é o bash do Git for Windows, ou veja o registo do anfitrião",
				"bash.save": "Salvar",
				"bash.saved": "Salvo",
				"init.label": "Script de inicialização do bash",
				"init.hint": "Vazio = desligado. Informe um caminho de script e todo comando bash executado por este plugin o carregará primeiro pelo mecanismo BASH_ENV nativo do bash — o lugar certo para inicialização de fnm/nvm (escreva eval \"$(fnm env)\" nele e node/npm fica visível em todo comando). Qualquer saída do script vai para a saída do comando, então não use echo nele. Vale na hora, sem reiniciar.",
				"adopt.label": "Adotar o terminal lateral",
				"adopt.hint": "Ligado (padrão) grava o Git Bash como shell do terminal do dsh-better-sidebar; desligado restaura o valor anterior e nunca altera uma escolha manual. A ferramenta bash do modelo não é afetada — o próprio plug-in a fornece.",
				"sec.dedupe": "Desduplicação com o modo de criação PTC",
				"dedupe.label": "Entrada duplicada «modo de criação · Git Bash»",
				"dedupe.hint": "Quando o dsh-ptc-cordis-preset está instalado em conjunto, o «modo de criação PTC» dele já é a versão Git Bash graças à integração, então ele e o «modo de criação · Git Bash» deste plugin apontam para a mesma coisa. Com a desduplicação ligada, este plugin deixa de registar a sua própria entrada (uma a menos na lista); desligada por padrão, mantendo as quatro variantes inalteradas. Este interruptor é o mesmo do cartão de definições do outro lado — os dois lados partilham um único estado, e uma alteração de um lado sincroniza imediatamente com o outro. Só aparece quando o dsh-ptc-cordis-preset está instalado.",
				"sec.diag": "Diagnóstico e saída temporária",
				"diag.unknown": "Desconhecido",
				"diag.access": "Permissão",
				"diag.tools": "Registrados / visíveis na raiz (agentes)",
				"diag.jobs": "Tarefas (em execução / concluídas)",
				"diag.space": "Temporário (gravado / reservado / cota)",
				"diag.writers": "Gravações ativas / limitações",
				"diag.preview": "Prévia da limpeza (protegidos / expirados / recuperável)",
				"diag.copy": "Copiar relatório sem dados sensíveis",
				"diag.copied": "Copiado",
				"diag.failed": "Falha ao copiar",
				"diag.quota": "Cota (MiB)",
				"diag.hours": "Retenção (horas)",
				"diag.all": "Salvar também saídas curtas de tarefas em primeiro plano",
				"diag.note": "Mesmo com a opção desativada, as tarefas em segundo plano, inclusive as transferidas após o tempo limite, tentam salvar stdout e stderr dentro da cota. Com cota zero, nenhum arquivo novo é criado. As estatísticas abrangem apenas esta ativação. A expiração é apenas um aviso. Os arquivos não são excluídos automaticamente.",
				"sec.tools": "Ferramentas de terminal",
				"tools.hint": "Instala ferramentas de linha de comando comuns a partir da fonte oficial winget. O que já existe nunca é reinstalado, e uma toolchain fornecida por LLVM, WinLibs ou similar nunca é atualizada — apenas mostramos a origem.",
				"tools.refresh": "Atualizar estado",
				"tools.run": "Instalar / atualizar selecionados",
				"tools.selectMissing": "Selecionar instaláveis",
				"tools.loading": "A verificar…",
				"tools.nowinget": "winget não foi encontrado, por isso nada pode ser instalado ou atualizado. Vem com o Windows 10 1809 ou superior; atualize o “App Installer” na Microsoft Store.",
				"tools.state.missing": "Não instalado",
				"tools.state.external": "Presente (outra origem)",
				"tools.state.managed": "Atualização disponível",
				"tools.state.current": "Atualizado",
				"tools.adminHint": "Requer administrador: aparecerá uma janela UAC — confirme-a neste computador",
				"tools.working": "A processar",
				"tools.cancel": "Cancelar",
				"tools.cancelledNote": "Cancelado: as entradas concluídas mantêm o resultado; as restantes foram ignoradas.",
				"tools.kind.cancelled": "Cancelado",
				"tools.kind.skipped": "Ignorado",
				"tools.kind.timeout": "Tempo esgotado",
				"tools.kind.network": "Falha de rede",
				"tools.resultOk": "com êxito",
				"tools.resultFail": "falhou",
				"tools.installing": "A instalar…",
				"tools.updating": "A atualizar…",
			"variant.label": "As quatro variantes «· Git Bash»",
			"variant.hint": "Desativado por padrão: os quatro presets OFICIAIS recebem Git Bash pelo patch de ferramentas em linha e a lista permanece oficial. Ativado: registra as quatro variantes e deixa de corrigir os presets oficiais — mutuamente exclusivos. Uma sessão presa a um id de variante precisa ser reescolhida após a atualização. Vale para novas sessões.",
			"experimental.label": "Execução nativa experimental / recusa segura",
			"experimental.hint": "Ativado por padrão: recusa Git Bash no Windows em modos de acesso restritos ou indeterminados e oferece gitbash_native / gitbash_to_native_path. As alterações valem para chamadas seguintes nas sessões existentes. Desativar oculta e desativa ambas as ferramentas e restaura o Bash explicitamente UNCONFINED, sem restrições de escrita de arquivos pelo shell. Para manter a recusa segura, selecione você mesmo danger-full-access no controle do modo de acesso da sessão.",
			"pathTool.label": "Ferramenta de caminho (gitbash_to_native_path)",
			"pathTool.hint": "Ativada por padrão: registra gitbash_to_native_path junto com a Execução nativa experimental para converter caminhos /c/... em caminhos do Windows. Desativá-la oculta e desabilita apenas esta ferramenta; gitbash_native e a recusa fail-closed continuam sob o interruptor acima. As mudanças valem imediatamente para as próximas chamadas; a lista de ferramentas é atualizada após reiniciar o DSH.",
			"gptc.label": "SDK PTC global (aplicar após reiniciar)",
			"gptc.hint": "Desativado por padrão. Escreve no profile patch: native desativado e ptc ativado, para que agentes sem executor nativo explicitamente delimitado usem o run_code SDK com Git Bash e sem pwsh separado. Entra em vigor após reiniciar o DSH. preset-minimal NÃO é suportado: a persona complete apaga o SDK; mantenha sua própria substituição de preset para minimal. Desativar ou desinstalar remove apenas linhas escritas por este interruptor e não alteradas depois; linhas manuscritas ou editadas posteriormente, incluindo comentários, são preservadas.",
			"gptc.manualHint": "Nota: se o PTC continuar ativo após desligar, as duas linhas executor no profile patch foram editadas e mantidas; verifique essas linhas ou kept-user-choice / lifted-partial no log do host.",
			"pwsh.label": "Ferramenta pwsh (PowerShell oficial)",
			"pwsh.hint": "Desativado por padrão: ao ativar, a ferramenta pwsh oficial do host fica visível para as sessões — PowerShell REAL (o resolvedor oficial prefere automaticamente o PowerShell 7) para trabalho nativo do Windows (registro/serviços/WMI). Desativado (o padrão), ela permanece oculta e o host continua bash-first. Nada extra para instalar; a antiga ferramenta paralela PowerShell 7 foi aposentada com a nova arquitetura. Encaminhe os comandos ainda pela ferramenta bash primeiro.",
			"fctx.label": "Ferramentas de arquivos FastCtx (gb_*)",
			"fctx.hint": "Desativado por padrão (preterido desde a v0.39.4; reative explicitamente): publica gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: leituras em lote com orçamento de tokens, detecção de codificação). ADIÇÕES aos read/grep/glob/edit oficiais — os oficiais mantêm o sandbox de arquivos e continuam o padrão. Recua automaticamente quando o dsh-ops está instalado.",
			},
			/* locale: ru */
			"ru": {
				"title": "Диалект путей Git Bash",
				"cardDesc": "Единый POSIX-формат путей /c/ для всех инструментов (по умолчанию включено)",
				"state.label": "Текущее состояние",
				"state.on": "Включено",
				"state.off": "Выключено",
				"switch.on": "Включить",
				"switch.off": "Выключить",
				"error": "не удалось записать",
				"hint": "Включено: все инструменты (команды bash и workdir, аргументы путей read/write/edit/read_image/glob/grep и present) используют POSIX-пути от корня диска MSYS (/c/Users/...); собственные привычки bash — ~ для домашнего каталога, /tmp, /dev/null, /usr — работают в каждом инструменте ровно так, как их разрешает сам bash, а хост автоматически преобразует поля путей. Выключение возвращает исходное поведение dsh (пути Windows для файловых инструментов). Пока плагин установлен, bash всегда остаётся Git Bash; этот переключатель управляет только диалектом путей между инструментами.",
				"sec.mode": "Режим",
				"sec.inline": "Встроенные инструменты",
				"sec.executor": "Исполнитель",
				"sec.peer": "Интеграции плагинов",
				"sec.dialect": "Диалект путей",
				"sec.terminal": "Терминал",
				"mnts.label": "Виртуальные монтирования путей",
				"mnts.hint": "Собственные привычки bash — ~ домашний, /tmp, /usr — разрешаются через таблицу монтирований Git Bash в каждом инструменте; выкл = только корни /c/.",
				"errs.label": "Перевод путей в ошибках",
				"errs.hint": "Пути Windows в ошибках файловых инструментов и run_code возвращаются как /c/ — включая сообщение, перехваченное программой; выкл сохраняет исходный текст.",
				"split.label": "Разбор абсолютного glob-шаблона",
				"split.hint": "Абсолютный glob-шаблон разбивается на path + относительный шаблон; выкл передаёт как есть.",
				"code.label": "пути в программах run_code",
				"code.strict": "Строгий (Strict)",
				"code.legacy": "Прежний (Legacy)",
				"code.hint": "Режим Strict (по умолчанию) сохраняет строки TypeScript без изменений. ⚠ Legacy преобразует строки, похожие на пути MSYS, и может по ошибке изменить маршруты или поисковые запросы.",
				"temp.label": "Временная папка run_code",
				"temp.hint": "Задаёт только недостающие значения TEMP/TMP. До вашего выбора действует прежняя настройка codePaths (по умолчанию включена). Чтобы сохранить исходный код без изменений, выберите Strict и отключите эту опцию.",
				"bashmiss.title": "Git Bash не найден — команды не выполняются",
				"bashmiss.body": "Плагин принимает только bash из состава Git for Windows (bash из WSL, MSYS2 и Cygwin отклоняется) и никогда не откатывается к PowerShell/cmd — он сообщает об ошибке, а не подменяет оболочку молча. Укажите ниже полный путь к bash.exe или сначала установите Git for Windows.",
				"bashmiss.tried": "Проверены по порядку (все отклонены):",
				"bashmiss.download": "Скачать Git for Windows",
				"bashmiss.where": "Это же можно заполнить позже в «Настройки → Плагины → dsh-gitbash-shell → Путь Git Bash»; тот же список есть в журнале запуска хоста.",
				"bashmiss.close": "Закрыть",
				"sub.label": "Субагенты и участники команды используют Git Bash",
				"sub.hint": "Вкл. (по умолчанию): субагенты и участники команды — включая вложенных — получают тот же диалект подсказки, перевод путей в аргументах, эхо результатов и факт DSH_PATH_DIALECT, что и главный агент. Выкл.: это применяется только к главному агенту, а делегированные агенты работают с официальной семантикой оболочки (без перезаписи подсказки и перевода путей). Учтите: в dsh один исполнитель оболочки на процесс, поэтому сам бинарник Git Bash остаётся общим; этот переключатель управляет слоями диалекта и перевода.",
				"local.label": "Локальные инструменты",
				"local.hint": "Пути в аргументах переводятся только для инструментов, работающих на ЭТОЙ машине (официальные файловые и shell-инструменты, а также мосты ops_ и gb_ уже включены). Инструменты, передающие пути в WSL, SSH, контейнер или другую машину, получают их без изменений; добавьте здесь имена или шаблоны prefix*, разделяя запятыми или пробелами.",
				"term.label": "Перенимать боковой терминал",
				"term.hint": "Включено по умолчанию: в Windows shell официального «нового терминала» выставляется в найденный Git Bash (запись в официальную строку terminal-controller через официальный редактор конфигурации). Без этого dsh запускает терминал с shell по умолчанию из окружения, а bash в PATH часто оказывается лаунчером WSL — тогда новый терминал работает в Ubuntu. Запись происходит только если у этой строки НЕТ собственного shell; явный выбор никогда не перезаписывается, о нём лишь сообщается в журнале хоста. Новые терминалы подхватывают сразу, уже открытые сохраняют свой shell. Примечание: выключение этого переключателя останавливает только БУДУЩИЕ записи — уже записанное в конфигурацию профиля поле shell не удаляется. Чтобы вернуть всё точно как было, удалите поле shell из строки terminal-controller в патче профиля и перезапустите dsh.",
				"eol.label": "переводы строк Git (как в Linux)",
				"eol.hint": "Команды git, запускаемые моделью, ведут себя как в Linux: core.autocrlf=input, core.eol=lf. Ваш терминал и .gitattributes репозитория не затрагиваются.",
				"bash.label": "Путь Git Bash",
				"bash.hint": "Полный путь кастомного bash.exe; пусто = автоопределение.",
				"bash.saveFailed": "Сохранение не применилось: хост отклонил эту запись — проверьте, что путь существует и указывает на bash из Git for Windows, или посмотрите журнал хоста",
				"bash.save": "Сохранить",
				"bash.saved": "Сохранено",
				"init.label": "Скрипт инициализации bash",
				"init.hint": "Пусто = выключено. Укажите путь к скрипту — и каждая команда bash, запускаемая этим плагином, сначала загрузит его через штатный механизм BASH_ENV bash — подходящее место для инициализации fnm/nvm (впишите туда eval \"$(fnm env)\", и node/npm будет виден в каждой команде). Всё, что скрипт печатает, попадает в вывод команды, поэтому не используйте в нём echo. Действует сразу, без перезапуска.",
				"adopt.label": "Перехватывать терминал боковой панели",
				"adopt.hint": "Включено (по умолчанию): Git Bash записывается как shell терминала dsh-better-sidebar; выключено — восстанавливается прежнее значение, вручную выбранные настройки не трогаются. Инструмент bash у модели не затронут — его предоставляет сам плагин.",
				"sec.dedupe": "Удаление дубликата с творческим режимом PTC",
				"dedupe.label": "Дублирующая запись «творческий режим · Git Bash»",
				"dedupe.hint": "Если dsh-ptc-cordis-preset установлен вместе, его «творческий режим PTC» благодаря связке уже является версией Git Bash, поэтому он и «творческий режим · Git Bash» этого плагина указывают на одно и то же. При включённом удалении дубликатов плагин больше не регистрирует свою запись (в списке на одну меньше); по умолчанию выключено, четыре варианта остаются без изменений. Этот переключатель — тот же самый на карточке настроек у второй стороны: обе стороны делят одно состояние, изменение с любой стороны сразу синхронизируется с другой. Показывается только когда установлен dsh-ptc-cordis-preset.",
				"sec.diag": "Диагностика и временный вывод",
				"diag.unknown": "Неизвестно",
				"diag.access": "Доступ",
				"diag.tools": "Зарегистрировано / видно на корневом уровне (агенты)",
				"diag.jobs": "Задачи (выполняются / завершены)",
				"diag.space": "Временные данные (записано / зарезервировано / квота)",
				"diag.writers": "Активные записи / ограничения",
				"diag.preview": "Предпросмотр очистки (защищено / истекло / можно освободить)",
				"diag.copy": "Копировать обезличенный отчёт",
				"diag.copied": "Скопировано",
				"diag.failed": "Ошибка копирования",
				"diag.quota": "Квота (МиБ)",
				"diag.hours": "Срок хранения (часы)",
				"diag.all": "Сохранять и короткий вывод задач переднего плана",
				"diag.note": "Даже если опция отключена, фоновые задачи, включая переведённые в фон по тайм-ауту, пытаются сохранить stdout и stderr в пределах квоты. При нулевой квоте новые файлы не создаются. Статистика только за текущее подключение. Срок указан для справки. Файлы не удаляются автоматически.",
				"sec.tools": "Терминальные инструменты",
				"tools.hint": "Устанавливает распространённые консольные утилиты из официального источника winget. Уже имеющееся никогда не переустанавливается, а инструментарий от LLVM, WinLibs и подобных никогда не обновляется — показывается только его источник.",
				"tools.refresh": "Обновить состояние",
				"tools.run": "Установить / обновить выбранное",
				"tools.selectMissing": "Выбрать доступные для установки",
				"tools.loading": "Проверка…",
				"tools.nowinget": "winget не найден, поэтому ничего нельзя установить или обновить. Он входит в Windows 10 1809 и новее; обновите «App Installer» в Microsoft Store.",
				"tools.state.missing": "Не установлено",
				"tools.state.external": "Есть (другой источник)",
				"tools.state.managed": "Доступно обновление",
				"tools.state.current": "Актуально",
				"tools.adminHint": "Нужны права администратора: появится окно UAC — подтвердите его на этом компьютере",
				"tools.working": "Выполняется",
				"tools.cancel": "Отмена",
				"tools.cancelledNote": "Отменено: завершённые пункты сохраняют результат, остальные пропущены.",
				"tools.kind.cancelled": "Отменено",
				"tools.kind.skipped": "Пропущено",
				"tools.kind.timeout": "Превышено время",
				"tools.kind.network": "Сбой сети",
				"tools.resultOk": "успешно",
				"tools.resultFail": "ошибка",
				"tools.installing": "Установка…",
				"tools.updating": "Обновление…",
			"variant.label": "Четыре варианта «· Git Bash»",
			"variant.hint": "По умолчанию выключено: четыре ОФИЦИАЛЬНЫХ пресета получают Git Bash через встроенный патч инструментов, список остаётся официальным. Включено — регистрирует четыре варианта и прекращает патчить официальные пресеты (взаимоисключающе). Сессия, привязанная к id варианта, после обновления должна выбрать пресет заново. Действует для новых сессий.",
			"experimental.label": "Экспериментальное нативное выполнение / безопасный отказ",
			"experimental.hint": "По умолчанию включено: запрещает Git Bash в Windows при ограниченном или неопределённом режиме доступа и предоставляет gitbash_native / gitbash_to_native_path. Изменения действуют для следующих вызовов в текущих сеансах. Выключение скрывает и отключает оба инструмента и возвращает Bash с явной пометкой UNCONFINED: ограничения записи файлов через оболочку не применяются. Чтобы сохранить безопасный отказ, самостоятельно выберите danger-full-access в настройке режима доступа сеанса.",
			"pathTool.label": "Инструмент путей (gitbash_to_native_path)",
			"pathTool.hint": "Включён по умолчанию: регистрирует gitbash_to_native_path вместе с экспериментальным нативным выполнением и преобразует пути /c/... в пути Windows. Отключение скрывает и отключает только этот инструмент; gitbash_native и отказ fail-closed по-прежнему управляются переключателем выше. Изменения сразу действуют на последующие вызовы; список инструментов обновится после перезапуска DSH.",
			"gptc.label": "Глобальный PTC SDK (после перезапуска)",
			"gptc.hint": "По умолчанию выключено. Записывает в profile patch: native выключен, ptc включён, поэтому агенты без явно ограниченного native executor вызывают инструменты через run_code SDK с Git Bash и без отдельного pwsh. Действует после перезапуска DSH. preset-minimal НЕ поддерживается: его complete persona стирает SDK; поддерживайте собственное переопределение preset для minimal. При выключении, отключении или удалении убираются только неизменённые строки этого переключателя; написанные вручную или изменённые строки, включая комментарии, сохраняются.",
			"gptc.manualHint": "Примечание: если после выключения PTC продолжает работать, значит две строки executor в profile patch были изменены и сохранены; проверьте эти строки или kept-user-choice / lifted-partial в журнале хоста.",
			"pwsh.label": "Инструмент pwsh (официальный PowerShell)",
			"pwsh.hint": "По умолчанию выключено: при включении штатный pwsh-инструмент хоста становится видимым для сессий — НАСТОЯЩИЙ PowerShell (официальный резолвер автоматически предпочитает PowerShell 7) для нативной работы Windows (реестр/службы/WMI). В выключенном состоянии (по умолчанию) он скрыт, и хост остаётся bash-приоритетным. Ничего дополнительно устанавливать не нужно; старый обходной инструмент PowerShell 7 ушёл в отставку вместе с новой архитектурой. Команды по-прежнему выполняйте сначала через инструмент bash.",
			"fctx.label": "Файловые инструменты FastCtx (gb_*)",
			"fctx.hint": "По умолчанию отключено (устарело с v0.39.4; включите явно): публикует gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: пакетные чтения с бюджетом токенов, определение кодировки). ДОПОЛНЕНИЯ к официальным read/grep/glob/edit — официальные сохраняют файловую песочницу и остаются выбором по умолчанию. Автоматически отступает при установленном dsh-ops.",
			},
			/* locale: sv */
			"sv": {
				"title": "Git Bash-sökvägsdialekt",
				"cardDesc": "En /c/ POSIX-sökvägsform för alla verktyg (på som standard)",
				"state.label": "Aktuell status",
				"state.on": "Aktiverad",
				"state.off": "Inaktiverad",
				"switch.on": "Aktivera",
				"switch.off": "Inaktivera",
				"error": "skrivning misslyckades",
				"hint": "Aktiverad: alla verktyg (bash-kommandon och workdir, sökvägsargument för read/write/edit/read_image/glob/grep och present) använder POSIX-sökvägar från MSYS-enhetsroten (/c/Users/...); bash egna vanor — ~ för hemkatalogen, /tmp, /dev/null, /usr — fungerar i varje verktyg exakt som bash själv löser dem, och värden översätter sökvägsfälten automatiskt. Inaktiverad återställer dsh:s ursprungliga beteende (Windows-sökvägar för filverktygen). Bash är alltid Git Bash så länge insticksprogrammet är installerat; den här växeln styr bara sökvägsdialekten mellan verktygen.",
				"sec.mode": "Läge",
				"sec.inline": "Inline-verktyg",
				"sec.executor": "Exekutor",
				"sec.peer": "Plugin-integrationer",
				"sec.dialect": "Sökvägsdialekt",
				"sec.terminal": "Terminal",
				"mnts.label": "Virtuella sökvägsmonteringar",
				"mnts.hint": "Bash egna vanor — ~ hem, /tmp, /usr — löses via Git Bash monteringstabell i varje verktyg; av = endast /c/-enhetsrötter.",
				"errs.label": "Felsökvägsöversättning",
				"errs.hint": "Windows-sökvägar i fel från filverktyg och run_code skrivs tillbaka som /c/ — även meddelandet som ett program fångar; av behåller originaltexten.",
				"split.label": "Glob absolut mönsterdelning",
				"split.hint": "Ett absolut glob-mönster delas i sökväg + relativt mönster; av skickar det oförändrat.",
				"code.label": "sökvägar i run_code-program",
				"code.strict": "Strikt (Strict)",
				"code.legacy": "Äldre läge (Legacy)",
				"code.hint": "Strict (standard) bevarar TypeScript-strängar. ⚠ Legacy konverterar strängar som liknar MSYS-sökvägar och kan av misstag ändra rutter eller sökord.",
				"temp.label": "Tillfällig mapp för run_code",
				"temp.hint": "Fyller bara i saknade TEMP/TMP. Ärver codePaths (på som standard) tills du väljer själv. Välj Strict och stäng av detta för att lämna källkoden orörd.",
				"bashmiss.title": "Git Bash hittades inte — kommandon kan inte köras",
				"bashmiss.body": "Insticksmodulen accepterar bara bash som följer med Git for Windows (bash från WSL, MSYS2 och Cygwin avvisas) och faller aldrig tillbaka på PowerShell/cmd — den rapporterar felet i stället för att tyst byta in något körbart. Ange hela sökvägen till bash.exe nedan, eller installera Git for Windows först.",
				"bashmiss.tried": "Provat i ordning (alla avvisade):",
				"bashmiss.download": "Hämta Git for Windows",
				"bashmiss.where": "Du kan också fylla i detta senare under ”Inställningar → Insticksmoduler → dsh-gitbash-shell → Git Bash-sökväg”; världens startlogg har samma lista.",
				"bashmiss.close": "Stäng",
				"sub.label": "Subagenter/teammedlemmar använder Git Bash",
				"sub.hint": "På (standard): subagenter och teammedlemmar — även nästlade — får samma promptdialekt, samma sökvägsöversättning i argument, samma resultat-eko och samma DSH_PATH_DIALECT-faktum som huvudagenten. Av: detta gäller bara huvudagenten och delegerade agenter kör med officiell shell-semantik (ingen promptomskrivning, ingen sökvägsöversättning). Obs: dsh har en enda shell-exekutor per process, så Git Bash-binären är fortfarande global; den här växeln styr dialekt-/översättningslagren.",
				"local.label": "Lokala verktyg",
				"local.hint": "Sökvägsargument översätts bara för verktyg som körs på DEN HÄR maskinen (officiella fil- och shellverktyg samt ops_- och gb_-bryggorna ingår). Verktyg som skickar vidare sökvägar till WSL, SSH, containrar eller en annan maskin får dem oförändrade; lägg till namn eller prefix*-mönster här, åtskilda av kommatecken eller mellanslag.",
				"term.label": "Ta över sidofältsterminalen",
				"term.hint": "På som standard: i Windows sätts det officiella ”nya terminalens” shell till den hittade Git Bash (skrivs till den officiella terminal-controller-raden via den officiella konfigurationsredigeraren). Utan detta startar dsh terminalen med miljöns standardshell, och bash i PATH är ofta WSL-startaren — då kör den nya terminalen Ubuntu. Det skrivs bara när raden INTE har ett eget shell; ett uttryckligt val skrivs aldrig över, det loggas bara hos värden. Nya terminaler tar det direkt, redan öppna behåller sitt shell. Obs: att stänga av reglaget stoppar bara FRAMTIDA skrivningar — ett shell-fält som redan skrivits till profilkofiguren tas inte bort. För att återställa exakt: ta bort shell-fältet från terminal-controller-raden i profilpatchningen och starta om dsh.",
				"eol.label": "Git radslut (som Linux)",
				"eol.hint": "Git-kommandon som modellen kör följer Linux-beteende: core.autocrlf=input, core.eol=lf. Din egen terminal och repots .gitattributes påverkas inte.",
				"bash.label": "Git Bash-sökväg",
				"bash.hint": "Fullständig sökväg till egen bash.exe; tom = automatisk detektering.",
				"bash.saveFailed": "Sparandet slog inte igenom: värden avvisade skrivningen — kontrollera att sökvägen finns och är Git for Windows bash, eller läs värdens logg",
				"bash.save": "Spara",
				"bash.saved": "Sparat",
				"init.label": "bash-initieringsskript",
				"init.hint": "Tomt = av. Ange en sökväg till ett skript så läser varje bash-kommando som pluginets kör in det först via bash egen BASH_ENV-mekanism — rätt plats för fnm/nvm-initiering (skriv eval \"$(fnm env)\" där så blir node/npm synligt i varje kommando). Allt skriptet skriver hamnar i kommandots utdata, så använd inte echo i det. Gäller direkt, ingen omstart.",
				"adopt.label": "Överta sidolistterminal",
				"adopt.hint": "På (standard) skriver Git Bash som terminal-shell i dsh-better-sidebar; av återställer det tidigare värdet och rör aldrig ett manuellt val. Modellens bash-verktyg påverkas inte — det tillhandahålls av pluginet självt.",
				"sec.dedupe": "Deduplicering med PTC-skaparläget",
				"dedupe.label": "Dubblerad post ”skaparläge · Git Bash”",
				"dedupe.hint": "När dsh-ptc-cordis-preset är installerat samtidigt är dess ”PTC-skaparläge” redan Git Bash-versionen tack vare kopplingen, så det och det här pluginets ”skaparläge · Git Bash” pekar på samma sak. Med deduplicering på registrerar pluginet inte längre sin egen post (en färre i listan); av som standard, vilket lämnar de fyra varianterna oförändrade. Den här växeln är samma växel som på motpartens inställningskort — båda sidor delar ett tillstånd, en ändring på ena sidan synkas direkt till den andra. Visas bara när dsh-ptc-cordis-preset är installerat.",
				"sec.diag": "Diagnostik och tillfällig utdata",
				"diag.unknown": "Okänt",
				"diag.access": "Åtkomst",
				"diag.tools": "Registrerade / synliga på rotnivå (agenter)",
				"diag.jobs": "Jobb (pågående / avslutade)",
				"diag.space": "Tillfälligt (sparat / reserverat / kvot)",
				"diag.writers": "Aktiva skrivningar / begränsningar",
				"diag.preview": "Förhandsgranska rensning (skyddade / utgångna / frigörbart)",
				"diag.copy": "Kopiera avidentifierad rapport",
				"diag.copied": "Kopierad",
				"diag.failed": "Kopiering misslyckades",
				"diag.quota": "Kvot (MiB)",
				"diag.hours": "Lagringstid (timmar)",
				"diag.all": "Spara även korta utdata från förgrundsjobb",
				"diag.note": "Även när alternativet är av försöker bakgrundsjobb spara stdout och stderr inom kvoten. Det gäller även jobb som flyttas till bakgrunden efter en tidsgräns. Om kvoten är noll skapas inga nya filer. Statistiken gäller bara denna aktivering. Utgångstiden är vägledande. Filer raderas aldrig automatiskt.",
				"sec.tools": "Terminalverktyg",
				"tools.hint": "Installerar vanliga kommandoradsverktyg från den officiella winget-källan. Det som redan finns installeras aldrig om, och en verktygskedja från LLVM, WinLibs eller liknande uppgraderas aldrig — bara dess ursprung visas.",
				"tools.refresh": "Uppdatera status",
				"tools.run": "Installera / uppgradera valda",
				"tools.selectMissing": "Välj installeringsbara",
				"tools.loading": "Kontrollerar…",
				"tools.nowinget": "winget hittades inte, så inget kan installeras eller uppgraderas. Det ingår från Windows 10 1809; uppdatera “App Installer” i Microsoft Store.",
				"tools.state.missing": "Ej installerat",
				"tools.state.external": "Finns (annan källa)",
				"tools.state.managed": "Uppgradering finns",
				"tools.state.current": "Senaste",
				"tools.adminHint": "Kräver administratör: ett UAC-fönster visas — bekräfta det på den här datorn",
				"tools.working": "Arbetar",
				"tools.cancel": "Avbryt",
				"tools.cancelledNote": "Avbruten: färdiga poster behåller sitt resultat; resten hoppades över.",
				"tools.kind.cancelled": "Avbruten",
				"tools.kind.skipped": "Hoppade över",
				"tools.kind.timeout": "Tidsgräns",
				"tools.kind.network": "Nätverksfel",
				"tools.resultOk": "lyckades",
				"tools.resultFail": "misslyckades",
				"tools.installing": "Installerar…",
				"tools.updating": "Uppdaterar…",
			"variant.label": "De fyra «· Git Bash»-varianterna",
			"variant.hint": "Av som standard: de fyra OFFICIELLA presetten får Git Bash via inline-verktygspatchen och listan förblir officiell. På: registrerar de fyra varianterna och slutar patcha de officiella presetten — ömsesidigt uteslutande. En session fastnåld på ett variant-id måste väljas om efter uppgradering. Gäller nya sessioner.",
			"experimental.label": "Experimentell native-körning / säker avvisning",
			"experimental.hint": "PÅ som standard: avvisar Windows Git Bash vid begränsad eller obestämd åtkomst och erbjuder gitbash_native / gitbash_to_native_path. Ändringar gäller nästa anrop i befintliga sessioner. AV döljer och inaktiverar båda verktygen och återställer Bash med den uttryckliga märkningen UNCONFINED, utan begränsningar för filskrivning via skalet. För att behålla säker avvisning väljer du själv danger-full-access i sessionens åtkomstläge.",
			"pathTool.label": "Sökvägsverktyg (gitbash_to_native_path)",
			"pathTool.hint": "På som standard: registrerar gitbash_to_native_path tillsammans med experimentell native-körning för att konvertera /c/...-sökvägar till Windows-sökvägar. Om du stänger av det döljs och inaktiveras bara det här verktyget; gitbash_native och fail-closed-avvisningen styrs fortfarande av omkopplaren ovan. Ändringar gäller direkt för kommande anrop; verktygslistan uppdateras efter omstart av DSH.",
			"gptc.label": "Global PTC SDK (kräver omstart)",
			"gptc.hint": "Av som standard. Skriver till profile patch: native av och ptc på, så att agenter utan uttryckligt avgränsad native executor anropar verktyg via run_code SDK med Git Bash och utan separat pwsh. Gäller efter omstart av DSH. preset-minimal stöds INTE: dess complete persona raderar SDK:t; underhåll en egen preset-override för minimal. Av, inaktivering eller avinstallation tar bara bort oförändrade rader som denna switch skrev; handskrivna eller senare redigerade rader, inklusive kommentarer, behålls.",
			"gptc.manualHint": "Obs: om PTC fortfarande är aktivt efter avstängning har de två executor-raderna i profile patch ändrats och behållits; kontrollera raderna eller kept-user-choice / lifted-partial i värdloggen.",
			"pwsh.label": "pwsh-verktyget (officiell PowerShell)",
			"pwsh.hint": "Av som standard: när den är på blir hostens officiella pwsh-verktyg synligt för sessioner — ÄKTA PowerShell (den officiella upplösaren föredrar automatiskt PowerShell 7) för Windows-inbyggt arbete (register/tjänster/WMI). Av (standarden) hålls den dold och hosten förblir bash-först. Inget extra att installera; det gamla PowerShell 7-sidokanalverktyget har pensionerats med den nya arkitekturen. Kör kommandon fortfarande via bash-verktyget först.",
			"fctx.label": "FastCtx-filverktyg (gb_*)",
			"fctx.hint": "Av som standard (utfasad från v0.39.4; aktivera explicit): publicerar gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: batchläsningar med tokenbudget, kodningsdetektering). TILLÄGG till de officiella read/grep/glob/edit — de officiella behåller filsandlådan och förblir standard. Drar sig automatiskt tillbaka när dsh-ops är installerat.",
			},
			/* locale: th */
			"th": {
				"title": "รูปแบบพาธของ Git Bash",
				"cardDesc": "ใช้รูปแบบพาธ POSIX /c/ แบบเดียวกันกับทุกเครื่องมือ (เปิดไว้เป็นค่าเริ่มต้น)",
				"state.label": "สถานะปัจจุบัน",
				"state.on": "เปิดใช้งาน",
				"state.off": "ปิดใช้งาน",
				"switch.on": "เปิดใช้งาน",
				"switch.off": "ปิดใช้งาน",
				"error": "เขียนไม่สำเร็จ",
				"hint": "เมื่อเปิดใช้งาน: เครื่องมือทั้งหมด (คำสั่ง bash และ workdir รวมถึงอาร์กิวเมนต์พาธของ read/write/edit/read_image/glob/grep และ present) ใช้พาธ POSIX จากรากไดรฟ์ของ MSYS (/c/Users/...); พฤติกรรมดั้งเดิมของ bash — ~ สำหรับโฮม, /tmp, /dev/null, /usr — ทำงานในทุกเครื่องมือเหมือนที่ bash แก้เองพอดี และโฮสต์แปลฟิลด์พาธให้อัตโนมัติ เมื่อปิดใช้งานจะกลับสู่พฤติกรรมดั้งเดิมของ dsh (เครื่องมือจัดการไฟล์ใช้พาธ Windows) bash เป็น Git Bash เสมอเมื่อติดตั้งปลั๊กอินนี้ สวิตช์นี้ควบคุมเฉพาะรูปแบบพาธระหว่างเครื่องมือเท่านั้น",
				"sec.mode": "โหมด",
				"sec.inline": "เครื่องมือแบบ inline",
				"sec.executor": "ตัวรัน",
				"sec.peer": "การเชื่อมต่อปลั๊กอิน",
				"sec.dialect": "ภาษาถิ่นเส้นทาง",
				"sec.terminal": "เทอร์มินัล",
				"mnts.label": "จุดเมานต์เส้นทางเสมือน",
				"mnts.hint": "พฤติกรรมดั้งเดิมของ bash — ~ โฮม, /tmp, /usr — แก้ผ่านตารางเมานต์ของ Git Bash ในทุกเครื่องมือ; ปิด = เฉพาะรากไดรฟ์ /c/",
				"errs.label": "การแปลเส้นทางในข้อผิดพลาด",
				"errs.hint": "เส้นทาง Windows ในข้อผิดพลาดของเครื่องมือไฟล์และ run_code เขียนกลับเป็น /c/ — รวมถึงข้อความที่โปรแกรมจับได้; ปิดแล้วคงข้อความเดิม",
				"split.label": "การแยก pattern glob แบบสัมบูรณ์",
				"split.hint": "pattern glob สัมบูรณ์แยกเป็น path + pattern สัมพัทธ์; ปิดส่งต่อตามเดิม",
				"code.label": "พาธในโปรแกรม run_code",
				"code.strict": "เข้มงวด (Strict)",
				"code.legacy": "แบบเดิม (Legacy)",
				"code.hint": "Strict (ค่าเริ่มต้น) คงสตริง TypeScript ไว้ ⚠ Legacy จะแปลงสตริงที่คล้ายพาธ MSYS ซึ่งอาจแก้ไขเส้นทาง URL หรือคำค้นโดยไม่ตั้งใจ",
				"temp.label": "โฟลเดอร์ชั่วคราวของ run_code",
				"temp.hint": "เติมเฉพาะค่า TEMP/TMP ที่ขาดไป ใช้ค่าเดิมของ codePaths (เปิดโดยค่าเริ่มต้น) จนกว่าจะตั้งค่า หากต้องการคงซอร์สโค้ดเดิม ให้เลือก Strict และปิดตัวเลือกนี้",
				"bashmiss.title": "ไม่พบ Git Bash — คำสั่งรันไม่ได้",
				"bashmiss.body": "ปลั๊กอินนี้รับเฉพาะ bash ที่มากับ Git for Windows (ไม่รับ bash ของ WSL, MSYS2 และ Cygwin) และไม่ถอยไปใช้ PowerShell/cmd — จึงรายงานความล้มเหลวแทนการสลับเชลล์ที่รันได้อย่างเงียบ ๆ กรอกพาธเต็มของ bash.exe ด้านล่าง หรือติดตั้ง Git for Windows ก่อน",
				"bashmiss.tried": "ตรวจตามลำดับแล้ว (ถูกปฏิเสธทั้งหมด):",
				"bashmiss.download": "ดาวน์โหลด Git for Windows",
				"bashmiss.where": "กรอกภายหลังได้ที่ «การตั้งค่า → ปลั๊กอิน → dsh-gitbash-shell → พาธ Git Bash» และบันทึกเริ่มต้นของโฮสต์มีรายการเดียวกัน",
				"bashmiss.close": "ปิด",
				"sub.label": "ซับเอเจนต์/สมาชิกทีมใช้ Git Bash",
				"sub.hint": "เปิด (ค่าเริ่มต้น): ซับเอเจนต์และสมาชิกทีม — รวมถึงแบบซ้อน — ได้รับไดอาเลกต์พรอมป์ต์ การแปลพาธในอาร์กิวเมนต์ การสะท้อนผลลัพธ์ และข้อเท็จจริง DSH_PATH_DIALECT เหมือนเอเจนต์หลัก ปิด: สิ่งเหล่านี้มีผลกับเอเจนต์หลักเท่านั้น และเอเจนต์ที่ถูกมอบหมายทำงานด้วยความหมาย shell อย่างเป็นทางการ (ไม่เขียนพรอมป์ต์ใหม่ ไม่แปลพาธ) หมายเหตุ dsh มีตัวรัน shell เดียวต่อโปรเซส ไบนารี Git Bash จึงยังเป็นส่วนกลาง สวิตช์นี้ควบคุมชั้นไดอาเลกต์/การแปล",
				"local.label": "เครื่องมือภายในเครื่อง",
				"local.hint": "อาร์กิวเมนต์พาธจะถูกแปลเฉพาะเครื่องมือที่ทำงานบนเครื่องนี้ (เครื่องมือไฟล์และเชลล์อย่างเป็นทางการพร้อมบริดจ์ ops_ และ gb_ รวมอยู่แล้ว) เครื่องมือที่ส่งพาธต่อไปยัง WSL, SSH, คอนเทนเนอร์ หรือเครื่องอื่นจะได้รับพาธตามเดิม เพิ่มชื่อหรือรูปแบบ prefix* ที่นี่ คั่นด้วยจุลภาคหรือช่องว่าง",
				"term.label": "รับช่วงเทอร์มินัลแถบข้าง",
				"term.hint": "เปิดโดยค่าเริ่มต้น: บน Windows shell ของ «เทอร์มินัลใหม่» อย่างเป็นทางการจะถูกตั้งเป็น Git Bash ที่ตรวจพบ (เขียนลงแถว terminal-controller อย่างเป็นทางการผ่านตัวแก้ไขการตั้งค่าอย่างเป็นทางการ) หากไม่มีสิ่งนี้ dsh จะเริ่มเทอร์มินัลด้วย shell เริ่มต้นของสภาพแวดล้อม และ bash ใน PATH มักเป็นตัวเรียก WSL เทอร์มินัลใหม่จึงรันเป็น Ubuntu จะเขียนก็ต่อเมื่อแถวนั้นไม่มี shell ของตัวเองเท่านั้น การเลือกที่ผู้ใช้ระบุไว้จะไม่ถูกเขียนทับ เพียงบันทึกในบันทึกของโฮสต์ เทอร์มินัลใหม่ใช้ทันที ส่วนที่เปิดอยู่แล้วคงเดิม หมายเหตุ: การปิดสวิตช์นี้หยุดเฉพาะการเขียนครั้งต่อไป ไม่ได้ลบฟิลด์ shell ที่เขียนลงการตั้งค่าโปรไฟล์แล้ว หากต้องการกลับสู่สภาพเดิมจริง ๆ ให้ลบฟิลด์ shell ออกจากแถว terminal-controller ใน patch ของโปรไฟล์แล้วรีสตาร์ต dsh",
				"eol.label": "อักขระขึ้นบรรทัด Git (เหมือน Linux)",
				"eol.hint": "คำสั่ง git ที่โมเดลรันจะใช้พฤติกรรมแบบ Linux: core.autocrlf=input, core.eol=lf เทอร์มินัลของคุณและ .gitattributes ของ repo ไม่ได้รับผลกระทบ",
				"bash.label": "เส้นทาง Git Bash",
				"bash.hint": "เส้นทางเต็มของ bash.exe แบบกำหนดเอง; ว่าง = ตรวจจับอัตโนมัติ",
				"bash.saveFailed": "การบันทึกไม่เกิดผล: โฮสต์ปฏิเสธการเขียนนี้ — ตรวจสอบว่าพาธมีอยู่และเป็น bash ของ Git for Windows หรือดูบันทึกของโฮสต์",
				"bash.save": "บันทึก",
				"bash.saved": "บันทึกแล้ว",
				"init.label": "สคริปต์เริ่มต้น bash",
				"init.hint": "เว้นว่าง = ปิด เมื่อใส่พาทสคริปต์ ทุกคำสั่ง bash ที่ปลั๊กอินนี้รันจะโหลดสคริปต์นั้นก่อนผ่านกลไก BASH_ENV ของ bash เอง — จุดที่เหมาะสำหรับการเริ่มต้น fnm/nvm (เขียน eval \"$(fnm env)\" ไว้ในนั้น แล้ว node/npm จะมองเห็นได้ในทุกคำสั่ง) ข้อความที่สคริปต์พิมพ์จะปนไปกับเอาต์พุตของคำสั่ง จึงอย่าใช้ echo ในสคริปต์ มีผลทันที ไม่ต้องรีสตาร์ต",
				"adopt.label": "รับช่วงเทอร์มินัลแถบข้าง",
				"adopt.hint": "เปิด (ค่าเริ่มต้น) จะเขียน Git Bash เป็น shell ของเทอร์มินัล dsh-better-sidebar; ปิดแล้วคืนค่าเดิมและไม่แตะการตั้งค่าที่เลือกเอง เครื่องมือ bash ของโมเดลไม่กระทบ — ปลั๊กอินจัดหาเอง",
				"sec.dedupe": "ตัดรายการซ้ำกับโหมดสร้างสรรค์ PTC",
				"dedupe.label": "รายการซ้ำ «โหมดสร้างสรรค์ · Git Bash»",
				"dedupe.hint": "เมื่อติดตั้ง dsh-ptc-cordis-preset ควบคู่กัน «โหมดสร้างสรรค์ PTC» ของมันเป็นเวอร์ชัน Git Bash อยู่แล้วจากการเชื่อมโยง จึงชี้ไปที่สิ่งเดียวกันกับ «โหมดสร้างสรรค์ · Git Bash» ของปลั๊กอินนี้ เมื่อเปิดการตัดรายการซ้ำ ปลั๊กอินนี้จะไม่ลงทะเบียนรายการของตัวเองอีก (รายการในสารบบลดลงหนึ่งรายการ); ปิดไว้เป็นค่าเริ่มต้น จึงคงสี่รูปแบบไว้เหมือนเดิม สวิตช์นี้คือสวิตช์เดียวกันกับบนการ์ดตั้งค่าของอีกฝ่าย — ทั้งสองฝั่งใช้สถานะเดียวกัน แก้ที่ฝั่งใดอีกฝั่งจะซิงก์ทันที แสดงเฉพาะเมื่อติดตั้ง dsh-ptc-cordis-preset แล้วเท่านั้น",
				"sec.diag": "การวินิจฉัยและผลลัพธ์ชั่วคราว",
				"diag.unknown": "ไม่ทราบ",
				"diag.access": "สิทธิ์",
				"diag.tools": "ลงทะเบียน / มองเห็นที่ระดับรูท (จำนวนเอเจนต์)",
				"diag.jobs": "งาน (กำลังทำ / เสร็จแล้ว)",
				"diag.space": "ชั่วคราว (บันทึก / จอง / โควตา)",
				"diag.writers": "กำลังเขียน / ครั้งที่ถูกจำกัด",
				"diag.preview": "ตัวอย่างการล้าง (ป้องกัน / หมดอายุ / เรียกคืนได้)",
				"diag.copy": "คัดลอกรายงานที่ลบข้อมูลสำคัญแล้ว",
				"diag.copied": "คัดลอกแล้ว",
				"diag.failed": "คัดลอกไม่สำเร็จ",
				"diag.quota": "โควตา (MiB)",
				"diag.hours": "เก็บไว้ (ชั่วโมง)",
				"diag.all": "บันทึกผลลัพธ์สั้นของงานเบื้องหน้าด้วย",
				"diag.note": "แม้ปิดตัวเลือกนี้ งานเบื้องหลังรวมถึงงานที่ย้ายไปทำงานเบื้องหลังเมื่อหมดเวลาจะพยายามบันทึก stdout และ stderr ภายในโควตา หากโควตาเป็นศูนย์จะไม่สร้างไฟล์ใหม่ สถิตินับเฉพาะการเปิดใช้งานครั้งนี้ วันหมดอายุมีไว้แจ้งเตือนเท่านั้น ระบบจะไม่ลบไฟล์โดยอัตโนมัติ",
				"sec.tools": "เครื่องมือเทอร์มินัล",
				"tools.hint": "ติดตั้งเครื่องมือบรรทัดคำสั่งที่ใช้บ่อยจากแหล่ง winget อย่างเป็นทางการ สิ่งที่มีอยู่แล้วจะไม่ติดตั้งซ้ำ และ toolchain ที่มาจาก LLVM, WinLibs หรืออื่น ๆ จะไม่ถูกอัปเกรด เพียงแสดงแหล่งที่มาเท่านั้น",
				"tools.refresh": "รีเฟรชสถานะ",
				"tools.run": "ติดตั้ง / อัปเกรดรายการที่เลือก",
				"tools.selectMissing": "เลือกรายการที่ติดตั้งได้",
				"tools.loading": "กำลังตรวจสอบ…",
				"tools.nowinget": "ไม่พบ winget จึงติดตั้งหรืออัปเกรดไม่ได้ มีมาให้ตั้งแต่ Windows 10 1809 ขึ้นไป อัปเดต “App Installer” ใน Microsoft Store",
				"tools.state.missing": "ยังไม่ได้ติดตั้ง",
				"tools.state.external": "มีอยู่แล้ว (แหล่งอื่น)",
				"tools.state.managed": "มีเวอร์ชันใหม่",
				"tools.state.current": "ล่าสุดแล้ว",
				"tools.adminHint": "ต้องใช้สิทธิ์ผู้ดูแลระบบ จะมีหน้าต่าง UAC ขึ้นมา กรุณายืนยันบนเครื่องนี้",
				"tools.working": "กำลังดำเนินการ",
				"tools.cancel": "ยกเลิก",
				"tools.cancelledNote": "ยกเลิกแล้ว: รายการที่เสร็จแล้วคงผลลัพธ์ไว้ ส่วนที่เหลือถูกข้าม",
				"tools.kind.cancelled": "ยกเลิกแล้ว",
				"tools.kind.skipped": "ข้ามไว้",
				"tools.kind.timeout": "หมดเวลา",
				"tools.kind.network": "เครือข่ายล้มเหลว",
				"tools.resultOk": "สำเร็จ",
				"tools.resultFail": "ล้มเหลว",
				"tools.installing": "กำลังติดตั้ง…",
				"tools.updating": "กำลังอัปเกรด…",
			"variant.label": "พรีเซ็ตย่อย «· Git Bash» ทั้งสี่",
			"variant.hint": "ปิดตามค่าเริ่มต้น: พรีเซ็ตทางการทั้งสี่ได้ Git Bash ผ่านแพตช์เครื่องมือในตัว และรายการยังเป็นทางการ เปิด: ลงทะเบียนสี่ตัวย่อยและหยุดแพตช์พรีเซ็ตทางการ — ทั้งสองไม่ใช้ร่วมกันได้ เซสชันที่ตรึงกับ id ย่อยต้องเลือกใหม่หลังอัปเกรด ใช้กับเซสชันใหม่",
			"experimental.label": "การเรียกใช้แบบเนทีฟเชิงทดลอง / การปฏิเสธอย่างปลอดภัย",
			"experimental.hint": "เปิดตามค่าเริ่มต้น: ปฏิเสธ Git Bash บน Windows ในโหมดการเข้าถึงที่จำกัดหรือยังไม่ระบุ และให้ใช้ gitbash_native / gitbash_to_native_path การเปลี่ยนแปลงมีผลกับการเรียกครั้งถัดไปในเซสชันเดิม เมื่อปิดจะซ่อนและปิดใช้งานทั้งสองเครื่องมือ พร้อมคืนพฤติกรรม Bash เดิมที่ระบุชัดว่า UNCONFINED โดยไม่บังคับข้อจำกัดการเขียนไฟล์ผ่านเชลล์ หากต้องการคงการปฏิเสธอย่างปลอดภัย ให้ผู้ใช้เลือก danger-full-access เองในตัวควบคุมโหมดการเข้าถึงของเซสชัน",
			"pathTool.label": "เครื่องมือเส้นทาง (gitbash_to_native_path)",
			"pathTool.hint": "เปิดเป็นค่าเริ่มต้น: ลงทะเบียน gitbash_to_native_path พร้อมการเรียกใช้แบบเนทีฟเชิงทดลองเพื่อแปลงเส้นทาง /c/... เป็นเส้นทาง Windows การปิดจะซ่อนและปิดใช้งานเฉพาะเครื่องมือนี้ ส่วน gitbash_native และการปฏิเสธแบบ fail-closed ยังคงอยู่ภายใต้สวิตช์ด้านบน การเปลี่ยนแปลงมีผลกับการเรียกครั้งถัดไปทันที และรายการเครื่องมือจะอัปเดตหลังรีสตาร์ต DSH",
			"gptc.label": "PTC SDK ส่วนกลาง (มีผลหลังรีสตาร์ต)",
			"gptc.hint": "ปิดเป็นค่าเริ่มต้น เขียนลงใน profile patch: ปิด native และเปิด ptc เพื่อให้ agent ที่ไม่มี native executor แบบจำกัดขอบเขตอย่างชัดเจนเรียกเครื่องมือผ่าน run_code SDK ซึ่งมี Git Bash และไม่มี pwsh แยกต่างหาก มีผลหลังรีสตาร์ต DSH ไม่รองรับ preset-minimal: complete persona จะลบ SDK ออก โปรดดูแล preset override สำหรับ minimal ด้วยตนเอง เมื่อปิด ปิดใช้งาน หรือถอนการติดตั้ง จะยกเลิกเฉพาะบรรทัดที่สวิตช์นี้เขียนและยังไม่ได้แก้ไข บรรทัดที่เขียนเองหรือแก้ไขภายหลัง รวมถึงความคิดเห็น จะถูกเก็บไว้",
			"gptc.manualHint": "หมายเหตุ: หาก PTC ยังทำงานหลังปิด แสดงว่าบรรทัด executor สองบรรทัดใน profile patch ถูกแก้ไขและเก็บไว้ โปรดตรวจสอบบรรทัดเหล่านั้นหรือ kept-user-choice / lifted-partial ในบันทึกของโฮสต์",
			"pwsh.label": "เครื่องมือ pwsh (PowerShell ทางการ)",
			"pwsh.hint": "ปิดอยู่โดยค่าเริ่มต้น: เมื่อเปิด เครื่องมือ pwsh ทางการของโฮสต์จะปรากฏแก่เซสชัน — เป็น PowerShell แท้ (ตัวแก้ไขทางการเลือก PowerShell 7 ให้โดยอัตโนมัติ) ใช้ได้ทันทีสำหรับงาน Windows แบบเนทีฟ (registry/services/WMI) เมื่อปิด (ค่าเริ่มต้น) เครื่องมือจะถูกซ่อนและโฮสต์ยังให้ bash มาก่อน ไม่ต้องติดตั้งอะไรเพิ่ม; เครื่องมือข้างทาง PowerShell 7 เดิมได้เลิกใช้ไปพร้อมสถาปัตยกรรมใหม่ ส่งคำสั่งผ่านเครื่องมือ bash เป็นอันดับแรกเช่นเดิม",
			"fctx.label": "เครื่องมือไฟล์ FastCtx (gb_*)",
			"fctx.hint": "ปิดตามค่าเริ่มต้น (เลิกใช้ตั้งแต่ v0.39.4; เปิดได้ด้วยตนเอง): เผยแพร่ gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: อ่านเป็นชุดพร้อมงบ token, ตรวจจับ encoding) เป็นส่วนเสริมของ read/grep/glob/edit ทางการ — เครื่องมือทางการยังมี sandbox ไฟล์และเป็นค่าเริ่มต้น ถอยอัตโนมัติเมื่อติดตั้ง dsh-ops",
			},
			/* locale: tr */
			"tr": {
				"title": "Git Bash yol lehçesi",
				"cardDesc": "Tüm araçlar için tek /c/ POSIX yol biçimi (varsayılan olarak açık)",
				"state.label": "Geçerli durum",
				"state.on": "Etkin",
				"state.off": "Devre dışı",
				"switch.on": "Etkinleştir",
				"switch.off": "Devre dışı bırak",
				"error": "yazma başarısız",
				"hint": "Etkinleştirildiğinde: tüm araçlar (bash komutları ve workdir ile read/write/edit/read_image/glob/grep ve present yol bağımsız değişkenleri) MSYS sürücü kökünden POSIX yolları (/c/Users/...) kullanır; bash'e özgü alışkanlıklar — ev için ~, /tmp, /dev/null, /usr — her araçta tam bash'in kendisinin çözdüğü gibi çalışır ve ana süreç yol alanlarını otomatik olarak çevirir. Devre dışı bırakıldığında dsh yerel davranışına döner (dosya araçları için Windows yolları). Eklenti kurulu olduğu sürece bash her zaman Git Bash olarak kalır; bu anahtar yalnızca araçlar arası yol lehçesini yönetir.",
				"sec.mode": "Mod",
				"sec.inline": "Satır içi araçlar",
				"sec.executor": "Yürütücü",
				"sec.peer": "Eklenti entegrasyonları",
				"sec.dialect": "Yol lehçesi",
				"sec.terminal": "Terminal",
				"mnts.label": "Sanal yol bağlamaları",
				"mnts.hint": "Bash'e özgü alışkanlıklar — ~ ev, /tmp, /usr — her araçta Git Bash bağlama tablosuyla çözülür; kapalı = yalnızca /c/ sürücü kökleri.",
				"errs.label": "Hata yolu çevirisi",
				"errs.hint": "Dosya aracı ve run_code hatalarındaki Windows yolları /c/ olarak geri yazılır — programın yakaladığı ileti dahil; kapalı özgün metni korur.",
				"split.label": "Glob mutlak örüntü ayrıştırma",
				"split.hint": "Mutlak glob örüntüsü path + göreli örüntüye ayrılır; kapalı olduğu gibi geçirir.",
				"code.label": "run_code program yolları",
				"code.strict": "Katı (Strict)",
				"code.legacy": "Eski (Legacy)",
				"code.hint": "Strict (varsayılan) TypeScript dizelerini korur. ⚠ Legacy, MSYS yollarına benzeyen dizeleri dönüştürür ve yanlışlıkla rotaları veya arama terimlerini değiştirebilir.",
				"temp.label": "run_code geçici dizini",
				"temp.hint": "Yalnızca eksik TEMP/TMP değerlerini tamamlar. Ayarlanana kadar codePaths değerini (varsayılan olarak açık) kullanır. Kaynak kodunu korumak için Strict seçip bu seçeneği kapatın.",
				"bashmiss.title": "Git Bash bulunamadı — komutlar çalışamaz",
				"bashmiss.body": "Bu eklenti yalnızca Git for Windows ile gelen bash'i kabul eder (WSL, MSYS2 ve Cygwin bash'i reddedilir) ve asla PowerShell/cmd'ye dönmez — çalışan bir kabuğu sessizce koymak yerine hatayı bildirir. Aşağıya bash.exe'nin tam yolunu yazın veya önce Git for Windows'u kurun.",
				"bashmiss.tried": "Sırayla denenen konumlar (hepsi reddedildi):",
				"bashmiss.download": "Git for Windows indir",
				"bashmiss.where": "Bunu daha sonra «Ayarlar → Eklentiler → dsh-gitbash-shell → Git Bash yolu» altında da girebilirsiniz; host başlangıç günlüğünde aynı liste var.",
				"bashmiss.close": "Kapat",
				"sub.label": "Alt ajanlar/ekip üyeleri Git Bash kullansın",
				"sub.hint": "Açık (varsayılan): alt ajanlar ve ekip üyeleri — iç içe olanlar dahil — ana ajanla aynı istem lehçesini, yol argümanı çevirisini, sonuç yankısını ve DSH_PATH_DIALECT gerçeğini alır. Kapalı: bunlar yalnızca ana ajan için geçerlidir ve devredilen ajanlar resmî shell semantiğiyle çalışır (istem yeniden yazılmaz, yollar çevrilmez). Not: dsh'de süreç başına tek bir shell yürütücüsü vardır, bu yüzden Git Bash ikilisi genele aittir; bu anahtar lehçe/çeviri katmanlarını yönetir.",
				"local.label": "Yerel araçlar",
				"local.hint": "Yol bağımsız değişkenleri yalnızca BU makinede çalışan araçlar için çevrilir (resmi dosya ve shell araçları ile ops_ ve gb_ köprüleri dahildir). Yolları WSL, SSH, kapsayıcı veya başka bir makineye ileten araçlar yolları olduğu gibi alır; buraya virgül veya boşlukla ayrılmış adlar ya da prefix* kalıpları ekleyin.",
				"term.label": "Kenar çubuğu terminalini devral",
				"term.hint": "Varsayılan olarak açık: Windows'ta resmî «yeni terminal»in shell'i algılanan Git Bash olarak ayarlanır (resmî yapılandırma düzenleyicisi üzerinden resmî terminal-controller satırına yazılır). Bu olmadan dsh terminali ortamın varsayılan shell'iyle başlatır ve PATH'teki bash çoğu zaman WSL başlatıcısıdır — yeni terminal Ubuntu'da çalışır. Yalnızca o satırın KENDİ shell'i yoksa yazılır; açık bir seçim asla üzerine yazılmaz, sadece host günlüğüne düşer. Yeni terminaller anında kullanır, açık olanlar kendi shell'ini korur. Not: Bu anahtarı kapatmak yalnızca BUNDAN SONRAKİ yazmaları durdurur — profil yapılandırmasına yazılmış shell alanını silmez. Tam olarak eski hâle dönmek için profil patch'indeki terminal-controller satırından shell alanını silip dsh'yi yeniden başlatın.",
				"eol.label": "Git satır sonları (Linux gibi)",
				"eol.hint": "Modelin çalıştırdığı git komutları Linux davranışını izler: core.autocrlf=input, core.eol=lf. Kendi terminaliniz ve deponun .gitattributes dosyası etkilenmez.",
				"bash.label": "Git Bash yolu",
				"bash.hint": "Özel bash.exe tam yolu; boş = otomatik algılama.",
				"bash.saveFailed": "Kaydetme etkili olmadı: ana makine bu yazmayı reddetti — yolun var olduğunu ve Git for Windows bash’i olduğunu doğrulayın ya da host günlüğüne bakın",
				"bash.save": "Kaydet",
				"bash.saved": "Kaydedildi",
				"init.label": "bash başlatma betiği",
				"init.hint": "Boş = kapalı. Bir betik yolu girin; bu eklentinin çalıştırdığı her bash komutu önce onu bash'in kendi BASH_ENV mekanizmasıyla yükler — fnm/nvm başlatması için doğru yer (oraya eval \"$(fnm env)\" yazın, node/npm her komutta görünür olur). Betiğin yazdırdığı her şey komut çıktısına karışır, bu yüzden içinde echo kullanmayın. Yeniden başlatma gerekmeden hemen geçerli olur.",
				"adopt.label": "Kenar çubuğu terminalini devral",
				"adopt.hint": "Açık (varsayılan) Git Bashi dsh-better-sidebar terminalinin shelli olarak yazar; kapalı önceki değeri geri getirir ve elle seçilmiş bir ayara asla dokunmaz. Model tarafındaki bash aracı etkilenmez — onu eklentinin kendisi sağlar.",
				"sec.dedupe": "PTC yaratma moduyla yinelenen kaydı kaldırma",
				"dedupe.label": "«Yaratma modu · Git Bash» yinelenen kaydı",
				"dedupe.hint": "dsh-ptc-cordis-preset birlikte kuruluysa, bağlantı sayesinde onun «PTC yaratma modu» zaten Git Bash sürümüdür; dolayısıyla o ve bu eklentinin «Yaratma modu · Git Bash» kaydı aynı şeyi gösterir. Yinelenen kaydı kaldırma açıkken bu eklenti kendi kaydını artık kaydetmez (listede bir eksik); varsayılan olarak kapalıdır ve dört varyant değişmeden kalır. Bu anahtar, karşı tarafın ayar kartındaki anahtarın ta kendisidir — iki taraf aynı durumu paylaşır, bir taraftaki değişiklik anında diğerine eşitlenir. Yalnızca dsh-ptc-cordis-preset kurulu olduğunda görünür.",
				"sec.diag": "Tanılama ve geçici çıktı",
				"diag.unknown": "Bilinmiyor",
				"diag.access": "Erişim",
				"diag.tools": "Kayıtlı / kökte görünür (ajan sayısı)",
				"diag.jobs": "İşler (çalışan / biten)",
				"diag.space": "Geçici (kaydedilen / ayrılan / kota)",
				"diag.writers": "Etkin yazma / sınırlama sayısı",
				"diag.preview": "Temizleme önizlemesi (korunan / süresi dolan / geri alınabilir)",
				"diag.copy": "Hassas verileri çıkarılmış raporu kopyala",
				"diag.copied": "Kopyalandı",
				"diag.failed": "Kopyalanamadı",
				"diag.quota": "Kota (MiB)",
				"diag.hours": "Saklama süresi (saat)",
				"diag.all": "Ön plan görevlerinin kısa çıktılarını da kaydet",
				"diag.note": "Bu seçenek kapalıyken bile zaman aşımıyla arka plana alınanlar dahil tüm arka plan görevleri kota sınırları içinde stdout ve stderr akışlarını kaydetmeye çalışır. Kota sıfırsa yeni dosya oluşturulmaz. İstatistikler yalnızca bu etkinleştirmeyi kapsar. Süre sonu bilgilendirme amaçlıdır. Dosyalar otomatik silinmez.",
				"sec.tools": "Terminal araçları",
				"tools.hint": "Resmî winget kaynağından yaygın komut satırı araçlarını kurar. Zaten var olanlar asla yeniden kurulmaz ve LLVM, WinLibs vb. tarafından sağlanan bir araç zinciri asla yükseltilmez — yalnızca kaynağı gösterilir.",
				"tools.refresh": "Durumu yenile",
				"tools.run": "Seçilenleri kur / yükselt",
				"tools.selectMissing": "Kurulabilirleri seç",
				"tools.loading": "Denetleniyor…",
				"tools.nowinget": "winget bulunamadı; hiçbir şey kurulamaz veya yükseltilemez. Windows 10 1809 ve sonrasıyla birlikte gelir; Microsoft Store’dan “App Installer”ı güncelleyin.",
				"tools.state.missing": "Kurulu değil",
				"tools.state.external": "Var (başka kaynak)",
				"tools.state.managed": "Güncelleme var",
				"tools.state.current": "Güncel",
				"tools.adminHint": "Yönetici izni gerekir: bir UAC penceresi açılır — bu bilgisayarda onaylayın",
				"tools.working": "İşleniyor",
				"tools.cancel": "İptal",
				"tools.cancelledNote": "İptal edildi: tamamlanan girdiler sonuçlarını korur; kalanlar atlandı.",
				"tools.kind.cancelled": "İptal edildi",
				"tools.kind.skipped": "Atlandı",
				"tools.kind.timeout": "Zaman aşımı",
				"tools.kind.network": "Ağ hatası",
				"tools.resultOk": "başarılı",
				"tools.resultFail": "başarısız",
				"tools.installing": "Kuruluyor…",
				"tools.updating": "Güncelleniyor…",
			"variant.label": "Dört «· Git Bash» varyantı",
			"variant.hint": "Varsayılan olarak kapalı: dört RESMİ preset, satır içi araç yamasıyla Git Bash alır; liste resmi kalır. Açık: dört varyantı kaydeder ve resmi presetleri yamalamayı bırakır — ikisi birbirini dışlar. Bir varyant kimliğine bağlı oturum yükseltmeden sonra yeniden seçilmelidir. Yeni oturumlar için geçerlidir.",
			"experimental.label": "Deneysel yerel yürütme / güvenli ret",
			"experimental.hint": "Varsayılan olarak AÇIK: kısıtlı veya belirsiz erişim modlarında Windows Git Bash yürütmesini reddeder ve gitbash_native / gitbash_to_native_path araçlarını sunar. Değişiklikler mevcut oturumlardaki sonraki çağrılarda geçerlidir. KAPALI, iki aracı gizler ve devre dışı bırakır; açıkça UNCONFINED olarak işaretlenen eski Bash davranışını geri getirir, kabuk üzerinden dosya yazma kısıtlamaları uygulanmaz. Güvenli reddi korumak için oturumun erişim modu denetiminde danger-full-access seçimini kendiniz yapın.",
			"pathTool.label": "Yol aracı (gitbash_to_native_path)",
			"pathTool.hint": "Varsayılan olarak açık: Deneysel yerel yürütme ile birlikte gitbash_to_native_path’i kaydeder ve /c/... yollarını Windows yollarına çevirir. Kapatmak yalnızca bu aracı gizler ve devre dışı bırakır; gitbash_native ve fail-closed reddi yukarıdaki anahtarla yönetilmeye devam eder. Değişiklikler sonraki çağrılara hemen uygulanır; araç listesi DSH yeniden başlatıldıktan sonra güncellenir.",
			"gptc.label": "Genel PTC SDK (yeniden başlatma gerekir)",
			"gptc.hint": "Varsayılan olarak kapalı. profile patch içine yazar: native kapalı ve ptc açık; açıkça kapsamlandırılmış native executor bulunmayan agent’lar Git Bash içeren ve ayrı pwsh içermeyen run_code SDK üzerinden araçları çağırır. DSH yeniden başlatıldığında geçerli olur. preset-minimal desteklenMEZ: complete persona SDK’yı siler; minimal için kendi preset geçersiz kılmanızı koruyun. Kapatma, devre dışı bırakma veya kaldırma yalnızca bu anahtarın değiştirilmemiş satırlarını geri alır; el yazısıyla eklenen veya sonradan düzenlenen satırlar, yorumlar dahil, korunur.",
			"gptc.manualHint": "Not: Kapattıktan sonra PTC hâlâ etkinse profile patch içindeki iki executor satırı düzenlenmiş ve korunmuştur; bu satırları veya ana bilgisayar günlüğündeki kept-user-choice / lifted-partial kayıtlarını kontrol edin.",
			"pwsh.label": "pwsh aracı (resmî PowerShell)",
			"pwsh.hint": "Varsayılan olarak kapalı: açıkken ana makinenin resmî pwsh aracı oturumlara görünür olur — GERÇEK PowerShell (resmî çözümleyici otomatik olarak PowerShell 7'yi tercih eder) Windows-yerel işler (kayıt defteri/hizmetler/WMI) için doğrudan kullanılabilir. Kapalı (varsayılan) kaldığında gizli kalır ve ana makine bash-öncelikli kalır. Ekstra bir şey kurmaya gerek yok; eski PowerShell 7 yan kanal aracı yeni mimariyle birlikte emekli edildi. Komutları yine de önce bash aracıyla çalıştırın.",
			"fctx.label": "FastCtx dosya araçları (gb_*)",
			"fctx.hint": "Varsayılan kapalı (v0.39.4'ten itibaren kullanım dışı; açıkça etkinleştirin): gb_inspect_local_file / gb_grep / gb_glob / gb_replace yayımlar (Rust: token bütçeli toplu okumalar, kodlama algılama). Resmî read/grep/glob/edit’e EKLER — resmî araçlar dosya kum havuzunu korur ve varsayılan kalır. dsh-ops kurulu olduğunda otomatik olarak geri çekilir.",
			},
			/* locale: vi */
			"vi": {
				"title": "Phương ngữ đường dẫn Git Bash",
				"cardDesc": "Một dạng đường dẫn POSIX /c/ thống nhất cho mọi công cụ (mặc định bật)",
				"state.label": "Trạng thái hiện tại",
				"state.on": "Đã bật",
				"state.off": "Đã tắt",
				"switch.on": "Bật",
				"switch.off": "Tắt",
				"error": "ghi thất bại",
				"hint": "Khi bật: mọi công cụ (lệnh bash và workdir, tham số đường dẫn của read/write/edit/read_image/glob/grep và present) dùng đường dẫn POSIX từ gốc ổ đĩa MSYS (/c/Users/...); thói quen gốc của bash — ~ cho thư mục home, /tmp, /dev/null, /usr — hoạt động trong mọi công cụ đúng như chính bash giải quyết chúng, và máy chủ tự động chuyển đổi trường đường dẫn. Khi tắt, hành vi gốc của dsh được khôi phục (công cụ tệp dùng đường dẫn Windows). bash luôn là Git Bash khi plugin được cài đặt; công tắc này chỉ điều khiển phương ngữ đường dẫn giữa các công cụ.",
				"sec.mode": "Chế độ",
				"sec.inline": "Công cụ nội tuyến",
				"sec.executor": "Trình thực thi",
				"sec.peer": "Tích hợp plugin",
				"sec.dialect": "Phương ngữ đường dẫn",
				"sec.terminal": "Terminal",
				"mnts.label": "Gán đường dẫn ảo",
				"mnts.hint": "Thói quen gốc của bash — ~ home, /tmp, /usr — được giải qua bảng gán của Git Bash trong mọi công cụ; tắt = chỉ gốc ổ /c/.",
				"errs.label": "Dịch đường dẫn lỗi",
				"errs.hint": "Đường dẫn Windows trong lỗi công cụ tệp và run_code viết lại thành /c/ — kể cả thông báo mà chương trình bắt được; tắt giữ nguyên văn bản gốc.",
				"split.label": "Tách pattern glob tuyệt đối",
				"split.hint": "Pattern glob tuyệt đối tách thành path + pattern tương đối; tắt truyền nguyên văn.",
				"code.label": "đường dẫn trong chương trình run_code",
				"code.strict": "Nghiêm ngặt (Strict)",
				"code.legacy": "Kiểu cũ (Legacy)",
				"code.hint": "Strict (mặc định) giữ nguyên chuỗi TypeScript. ⚠ Legacy chuyển đổi chuỗi giống đường dẫn MSYS nên có thể sửa nhầm tuyến URL hoặc từ khóa tìm kiếm.",
				"temp.label": "Thư mục tạm của run_code",
				"temp.hint": "Chỉ điền các giá trị TEMP/TMP còn thiếu. Kế thừa codePaths (mặc định bật) cho đến khi bạn chọn. Chọn Strict và tắt tùy chọn này để giữ nguyên mã nguồn.",
				"bashmiss.title": "Không tìm thấy Git Bash — không thể chạy lệnh",
				"bashmiss.body": "Plugin này chỉ chấp nhận bash đi kèm Git for Windows (bash của WSL, MSYS2 và Cygwin bị từ chối) và không bao giờ lùi về PowerShell/cmd — nó báo lỗi thay vì âm thầm thay bằng shell chạy được. Hãy nhập đường dẫn đầy đủ tới bash.exe bên dưới, hoặc cài Git for Windows trước.",
				"bashmiss.tried": "Đã dò theo thứ tự (tất cả bị từ chối):",
				"bashmiss.download": "Tải Git for Windows",
				"bashmiss.where": "Cũng có thể điền sau tại «Cài đặt → Plugin → dsh-gitbash-shell → Đường dẫn Git Bash»; nhật ký khởi động host có cùng danh sách.",
				"bashmiss.close": "Đóng",
				"sub.label": "Subagent/thành viên nhóm dùng Git Bash",
				"sub.hint": "Bật (mặc định): subagent và thành viên nhóm — kể cả lồng nhau — nhận cùng phương ngữ prompt, cách dịch đường dẫn trong tham số, tiếng vọng kết quả và sự thật DSH_PATH_DIALECT như agent chính. Tắt: những thứ này chỉ áp dụng cho agent chính, còn agent được ủy quyền chạy theo ngữ nghĩa shell chính thức (không viết lại prompt, không dịch đường dẫn). Lưu ý dsh chỉ có một bộ thực thi shell mỗi tiến trình, nên tệp nhị phân Git Bash vẫn là toàn cục; công tắc này điều khiển tầng phương ngữ/dịch.",
				"local.label": "Công cụ cục bộ",
				"local.hint": "Đối số đường dẫn chỉ được dịch cho các công cụ chạy trên máy NÀY (các công cụ tệp và shell chính thức cùng cầu nối ops_ và gb_ đã có sẵn). Các công cụ chuyển đường dẫn tới WSL, SSH, container hoặc máy khác sẽ nhận nguyên trạng; thêm tên hoặc mẫu prefix* tại đây, cách nhau bằng dấu phẩy hoặc dấu cách.",
				"term.label": "Tiếp quản terminal thanh bên",
				"term.hint": "Bật theo mặc định: trên Windows, shell của «terminal mới» chính thức được đặt thành Git Bash đã phát hiện (ghi vào dòng terminal-controller chính thức qua trình sửa cấu hình chính thức). Không có nó, dsh khởi động terminal bằng shell mặc định của môi trường, và bash trong PATH thường là trình khởi chạy WSL — terminal mới sẽ chạy Ubuntu. Chỉ ghi khi dòng đó KHÔNG có shell riêng; lựa chọn rõ ràng không bao giờ bị ghi đè, chỉ ghi vào nhật ký máy chủ. Terminal mới dùng ngay, terminal đang mở giữ nguyên. Lưu ý: tắt công tắc này chỉ dừng các lần ghi TIẾP THEO — không xóa trường shell đã ghi vào cấu hình hồ sơ. Để khôi phục y nguyên, hãy xóa trường shell khỏi dòng terminal-controller trong patch của hồ sơ rồi khởi động lại dsh.",
				"eol.label": "kết thúc dòng Git (giống Linux)",
				"eol.hint": "Các lệnh git do mô hình chạy theo hành vi Linux: core.autocrlf=input, core.eol=lf. Terminal của bạn và .gitattributes của repo không bị ảnh hưởng.",
				"bash.label": "Đường dẫn Git Bash",
				"bash.hint": "Đường dẫn đầy đủ của bash.exe tùy chỉnh; để trống = tự dò tìm.",
				"bash.saveFailed": "Lưu không có hiệu lực: máy chủ đã từ chối lần ghi này — kiểm tra đường dẫn tồn tại và là bash của Git for Windows, hoặc xem nhật ký máy chủ",
				"bash.save": "Lưu",
				"bash.saved": "Đã lưu",
				"init.label": "Tập lệnh khởi tạo bash",
				"init.hint": "Để trống = tắt. Nhập đường dẫn tập lệnh và mọi lệnh bash do tiện ích này chạy sẽ nạp nó trước qua cơ chế BASH_ENV của chính bash — nơi phù hợp để khởi tạo fnm/nvm (ghi eval \"$(fnm env)\" vào đó để node/npm hiển thị trong mọi lệnh). Bất cứ gì tập lệnh in ra sẽ lẫn vào đầu ra của lệnh, nên đừng dùng echo trong đó. Có hiệu lực ngay, không cần khởi động lại.",
				"adopt.label": "Tiếp nhận terminal thanh bên",
				"adopt.hint": "Bật (mặc định) ghi Git Bash làm shell terminal của dsh-better-sidebar; tắt khôi phục giá trị trước đó và không bao giờ đụng tới lựa chọn thủ công. Công cụ bash phía mô hình không bị ảnh hưởng — chính plugin cung cấp nó.",
				"sec.dedupe": "Loại bỏ trùng lặp với chế độ sáng tạo PTC",
				"dedupe.label": "Mục trùng lặp «chế độ sáng tạo · Git Bash»",
				"dedupe.hint": "Khi cài chung dsh-ptc-cordis-preset, nhờ liên kết mà «chế độ sáng tạo PTC» của nó đã là bản Git Bash, nên nó và «chế độ sáng tạo · Git Bash» của plugin này cùng chỉ một thứ. Khi bật loại bỏ trùng lặp, plugin này không đăng ký mục của riêng nó nữa (danh mục bớt một mục); mặc định tắt, giữ nguyên bốn biến thể. Công tắc này chính là công tắc trên thẻ cài đặt của bên kia — hai bên dùng chung một trạng thái, thay đổi ở bên nào cũng đồng bộ ngay sang bên kia. Chỉ hiện khi đã cài dsh-ptc-cordis-preset.",
				"sec.diag": "Chẩn đoán và đầu ra tạm thời",
				"diag.unknown": "Không rõ",
				"diag.access": "Quyền",
				"diag.tools": "Đã đăng ký / hiển thị ở gốc (số tác nhân)",
				"diag.jobs": "Tác vụ (đang chạy / đã xong)",
				"diag.space": "Tạm thời (đã lưu / đã đặt trước / hạn mức)",
				"diag.writers": "Đang ghi / số lần bị giới hạn",
				"diag.preview": "Xem trước dọn dẹp (được bảo vệ / hết hạn / có thể thu hồi)",
				"diag.copy": "Sao chép báo cáo đã ẩn dữ liệu nhạy cảm",
				"diag.copied": "Đã sao chép",
				"diag.failed": "Sao chép thất bại",
				"diag.quota": "Hạn mức (MiB)",
				"diag.hours": "Thời gian lưu (giờ)",
				"diag.all": "Lưu cả đầu ra ngắn của tác vụ chạy ở tiền cảnh",
				"diag.note": "Ngay cả khi tắt tùy chọn này, tác vụ chạy nền, kể cả tác vụ chuyển sang chạy nền khi hết thời gian chờ, vẫn cố lưu stdout và stderr trong hạn mức. Hạn mức 0 sẽ ngăn tạo tệp mới. Thống kê chỉ tính từ lần kích hoạt này. Ngày hết hạn chỉ để tham khảo. Tệp không tự động bị xóa.",
				"sec.tools": "Công cụ terminal",
				"tools.hint": "Cài các công cụ dòng lệnh phổ biến từ nguồn winget chính thức. Thứ đã có sẽ không bao giờ được cài lại, và bộ công cụ do LLVM, WinLibs… cung cấp sẽ không bao giờ bị nâng cấp — chỉ hiển thị nguồn gốc.",
				"tools.refresh": "Làm mới trạng thái",
				"tools.run": "Cài / nâng cấp mục đã chọn",
				"tools.selectMissing": "Chọn mục cài được",
				"tools.loading": "Đang kiểm tra…",
				"tools.nowinget": "Không tìm thấy winget nên không thể cài hay nâng cấp. Nó có sẵn từ Windows 10 1809 trở lên; hãy cập nhật “App Installer” trong Microsoft Store.",
				"tools.state.missing": "Chưa cài",
				"tools.state.external": "Đã có (nguồn khác)",
				"tools.state.managed": "Có bản nâng cấp",
				"tools.state.current": "Mới nhất",
				"tools.adminHint": "Cần quyền quản trị: cửa sổ UAC sẽ hiện ra — hãy xác nhận trên máy này",
				"tools.working": "Đang xử lý",
				"tools.cancel": "Hủy bỏ",
				"tools.cancelledNote": "Đã hủy: các mục đã xong giữ nguyên kết quả; phần còn lại đã bỏ qua.",
				"tools.kind.cancelled": "Đã hủy",
				"tools.kind.skipped": "Đã bỏ qua",
				"tools.kind.timeout": "Hết thời gian",
				"tools.kind.network": "Lỗi mạng",
				"tools.resultOk": "thành công",
				"tools.resultFail": "thất bại",
				"tools.installing": "Đang cài…",
				"tools.updating": "Đang nâng cấp…",
			"variant.label": "Bốn biến thể «· Git Bash»",
			"variant.hint": "Mặc định tắt: bốn preset CHÍNH THỨC nhận Git Bash qua bản vá công cụ nội tuyến và danh sách vẫn chính thức. Bật: đăng ký bốn biến thể và ngừng vá các preset chính thức — hai bên loại trừ nhau. Phiên đang ghim vào id biến thể cần chọn lại sau nâng cấp. Áp dụng cho phiên mới.",
			"experimental.label": "Thực thi native thử nghiệm / từ chối an toàn",
			"experimental.hint": "Mặc định BẬT: từ chối Git Bash trên Windows khi chế độ truy cập bị hạn chế hoặc chưa xác định, đồng thời cung cấp gitbash_native / gitbash_to_native_path. Thay đổi áp dụng cho các lần gọi tiếp theo trong phiên hiện có. TẮT sẽ ẩn và vô hiệu hóa cả hai công cụ, khôi phục Bash cũ được ghi rõ là UNCONFINED, không thực thi giới hạn ghi tệp qua shell. Để giữ cơ chế từ chối an toàn, người dùng tự chọn danger-full-access trong điều khiển chế độ truy cập của phiên.",
			"pathTool.label": "Công cụ đường dẫn (gitbash_to_native_path)",
			"pathTool.hint": "Bật theo mặc định: đăng ký gitbash_to_native_path cùng với Thực thi native thử nghiệm để chuyển đường dẫn /c/... thành đường dẫn Windows. Tắt sẽ chỉ ẩn và vô hiệu hóa công cụ này; gitbash_native và việc từ chối fail-closed vẫn do công tắc phía trên quản lý. Thay đổi có hiệu lực ngay với các lần gọi sau; danh sách công cụ cập nhật sau khi khởi động lại DSH.",
			"gptc.label": "PTC SDK toàn cục (áp dụng sau khi khởi động lại)",
			"gptc.hint": "Tắt theo mặc định. Ghi vào profile patch: tắt native và bật ptc, để các agent không có native executor được giới hạn phạm vi rõ ràng gọi công cụ qua run_code SDK với Git Bash và không có pwsh riêng. Có hiệu lực sau khi khởi động lại DSH. KHÔNG hỗ trợ preset-minimal: complete persona của nó xóa SDK; hãy tự duy trì preset override cho minimal. Khi tắt, vô hiệu hóa hoặc gỡ cài đặt, chỉ thu hồi các dòng do công tắc này ghi và chưa bị sửa; các dòng viết tay hoặc sửa sau đó, kể cả chú thích, đều được giữ lại.",
			"gptc.manualHint": "Lưu ý: nếu PTC vẫn hoạt động sau khi tắt, hai dòng executor trong profile patch đã bị sửa và được giữ lại; hãy kiểm tra các dòng đó hoặc kept-user-choice / lifted-partial trong nhật ký máy chủ.",
			"pwsh.label": "Công cụ pwsh (PowerShell chính thức)",
			"pwsh.hint": "Mặc định tắt: khi bật, công cụ pwsh chính thức của host hiển thị cho các phiên — PowerShell THẬT (bộ phân giải chính thức tự ưu tiên PowerShell 7) dùng ngay cho công việc Windows gốc (registry/services/WMI). Tắt (mặc định) thì nó vẫn bị ẩn và host vẫn ưu tiên bash. Không cần cài thêm gì; công cụ rẽ nhánh PowerShell 7 cũ đã nghỉ hưu cùng kiến trúc mới. Vẫn ưu tiên chạy lệnh qua công cụ bash trước.",
			"fctx.label": "Công cụ tệp FastCtx (gb_*)",
			"fctx.hint": "Mặc định tắt (không còn dùng từ v0.39.4; bật thủ công nếu cần): phát hành gb_inspect_local_file / gb_grep / gb_glob / gb_replace (Rust: đọc theo lô có ngân sách token, phát hiện mã hóa). BỔ SUNG cho read/grep/glob/edit chính thức — công cụ chính thức giữ sandbox tệp và vẫn là mặc định. Tự rút khi dsh-ops được cài.",
			},
			/* locale: zh-hk */
			"zh-hk": {
				"title": "Git Bash 路徑方言",
				"cardDesc": "所有工具統一用 /c/ POSIX 路徑格式(預設開啟)",
				"state.label": "目前狀態",
				"state.on": "已啟用",
				"state.off": "已關閉",
				"switch.on": "啟用",
				"switch.off": "停用",
				"error": "寫入失敗",
				"hint": "啟用後:所有工具(bash 指令同 workdir、read/write/edit/read_image/glob/grep 同 present 嘅路徑參數)統一使用 MSYS 磁碟根 POSIX 路徑(/c/Users/...);bash 原生習慣——~ 家目錄、/tmp、/dev/null、/usr——喺所有工具一樣有效(同 Git Bash 掛載表一致),路徑參數由宿主自動翻譯,模型無感。停用後回復 dsh 原生行為(檔案工具用 Windows 路徑)。bash 永遠係 Git Bash,唔受呢個開關影響。",
				"sec.mode": "模式",
				"sec.inline": "行內工具",
				"sec.executor": "執行器",
				"sec.peer": "外掛聯動",
				"sec.dialect": "路徑方言",
				"sec.terminal": "終端機",
				"mnts.label": "虛擬路徑掛載",
				"mnts.hint": "bash 原生習慣——~ 家目錄、/tmp、/usr——按 Git Bash 掛載表喺所有工具解析;關閉就只剩 /c/ 磁碟根。",
				"errs.label": "報錯路徑翻譯",
				"errs.hint": "檔案工具同 run_code 報錯入面嘅 Windows 路徑翻回 /c/ 形式(包括程式捉到嘅錯誤訊息);關閉就保留原文。",
				"split.label": "glob 絕對路徑拆分",
				"split.hint": "glob 嘅絕對 pattern 自動拆做 path + 相對 pattern;關閉就原樣傳遞。",
				"code.label": "run_code 程式內路徑",
				"code.strict": "嚴格（Strict）",
				"code.legacy": "舊版（Legacy）",
				"code.hint": "Strict（預設）保留 TypeScript 字串。⚠ Legacy 會轉換看似 MSYS 路徑的字串，可能誤改路由或搜尋詞。",
				"temp.label": "run_code 暫存目錄",
				"temp.hint": "只補上缺少的 TEMP/TMP。未設定時沿用舊開關 codePaths，預設啟用。若要保留完整原始碼，請選 Strict 並停用此項。",
				"bashmiss.title": "搵唔到 Git Bash —— 命令行唔到",
				"bashmiss.body": "本插件淨係用 Git for Windows 跟機嘅 bash(WSL、MSYS2、Cygwin 嘅 bash 一律唔收),亦都唔會退返去 PowerShell/cmd —— 所以呢度只會報錯,唔會偷偷換個行得嘅頂上。喺下面填 bash.exe 嘅完整路徑,或者先裝 Git for Windows。",
				"bashmiss.tried": "按次序探過呢啲位置(全部拒絕):",
				"bashmiss.download": "去下載 Git for Windows",
				"bashmiss.where": "之後都可以喺「設定 → 插件 → dsh-gitbash-shell」嘅「Git Bash 路徑」填;host 啟動日誌有同一份清單。",
				"bashmiss.close": "閂咗佢",
				"sub.label": "子代理/隊員用 Git Bash",
				"sub.hint": "預設開啟:子代理同團隊隊員(連嵌套)嘅提示詞方言、路徑參數翻譯、結果回顯同 DSH_PATH_DIALECT 環境事實都同主代理一致。閂咗就淨係主代理有,子代理跟官方 shell 語義行(提示詞唔改寫、路徑參數唔翻譯);留意 dsh 每個進程只有一個 shell 執行器,所以 Git Bash 本身仍然係全局嘅,呢個開關管嘅係方言/翻譯層。",
				"local.label": "本機工具",
				"local.hint": "只對在本機執行的工具翻譯路徑參數(內建官方檔案與 shell 工具、ops_ 與 gb_ 橋接)。WSL、SSH、容器等把路徑交給另一台機器的工具原樣傳遞,需要更多就在此填工具名或前綴通配(如 my_tool、my_*),用逗號或空格分隔。",
				"term.label": "自動接管側欄終端",
				"term.hint": "預設開啟:Windows 上會將官方「開新終端」嘅 shell 自動設成探測到嘅 Git Bash(寫入官方 terminal-controller 行嘅設定,經官方設定編輯器落盤)。冇呢一項時,dsh 會用環境預設 shell 開終端,而 PATH 嘅 bash 好多時係 WSL 啟動器,於是新終端跑嘅係 Ubuntu。只喺該行**冇**自己嘅 shell 時才寫;你已經手動指定過其他 shell 就絕對唔會覆蓋,淨係喺宿主日誌提你一句。新終端即時生效,已開嘅終端保持原狀。 注意:閂咗呢個開關只係阻止**之後**嘅自動寫入,唔會刪走已經寫入 profile 設定嘅 shell 欄位 —— 想完全還原,請喺 profile 嘅 patch 度刪走 terminal-controller 行嘅 shell 欄位再重啟 DSH。",
				"eol.label": "Git 行尾(與 Linux 一致)",
				"eol.hint": "模型執行的 git 指令採 Linux 行為:core.autocrlf=input、core.eol=lf。你自己終端的 git 與倉庫的 .gitattributes 都不受影響。",
				"bash.label": "Git Bash 路徑",
				"bash.hint": "自訂 bash.exe 完整路徑;留空自動探測。",
				"bash.saveFailed": "保存未生效:宿主拒絕咗今次寫入 —— 確認路徑存在而且係 Git for Windows 嘅 bash,或者睇宿主日誌",
				"bash.save": "儲存",
				"bash.saved": "已儲存",
				"init.label": "bash 初始化腳本",
				"init.hint": "留空不啟用:填一個腳本路徑後,本外掛每次執行 bash 命令都會按 bash 自己的 BASH_ENV 機制先 source 它——適合 fnm / nvm 這類需要初始化的工具(寫入 eval \"$(fnm env)\" 即可讓 node/npm 在每條命令裡可見)。腳本裡的輸出會混進命令輸出,請勿在腳本裡 echo。改動立即生效,無需重啟。",
				"adopt.label": "接管側欄終端",
				"adopt.hint": "開啟(預設)會把 dsh-better-sidebar 的終端 shell 寫成 Git Bash;關閉後還原接管前的值,手動改過的設定永不被碰。模型側的 bash 工具不受影響——由插件本身提供。",
				"sec.dedupe": "與 PTC 創造模式去重",
				"dedupe.label": "「創造模式 · Git Bash」重複項",
				"dedupe.hint": "裝埋 dsh-ptc-cordis-preset 嗰陣,佢嘅「PTC 創造模式」喺聯動下已經係 Git Bash 版,同本插件嘅「創造模式 · Git Bash」指向同一件事。開咗去重之後本插件唔再註冊嗰一條(名錄少一項);預設關閉,保持四個變體不變。呢個開關就係對方設定卡上面同一個開關——兩邊共享同一份狀態,任一邊改動另一邊即刻同步。只喺已安裝 dsh-ptc-cordis-preset 時顯示。",
				"sec.diag": "診斷與暫存輸出",
				"diag.unknown": "未知",
				"diag.access": "權限",
				"diag.tools": "註冊數 / 根工具可見數（按 Agent）",
				"diag.jobs": "工作（執行中 / 結束）",
				"diag.space": "暫存輸出（已寫入 / 預留 / 配額）",
				"diag.writers": "寫入工作 / 受限次數",
				"diag.preview": "清理預覽（受保護 / 已過期 / 可回收）",
				"diag.copy": "複製已去識別的報告",
				"diag.copied": "已複製",
				"diag.failed": "複製失敗",
				"diag.quota": "配額（MiB）",
				"diag.hours": "保留期（小時）",
				"diag.all": "同時儲存前台工作的簡短輸出",
				"diag.note": "即使關閉此項，後台工作（包括逾時後轉到後台的工作）也會在配額內嘗試儲存 stdout 和 stderr。配額為 0 時不會儲存新檔案。只統計本次載入。過期只作提示，檔案不會自動刪除。",
				"sec.tools": "終端工具",
				"tools.hint": "由 winget 官方源安裝常用命令列工具。已經有嘅(唔理乜來源)一律唔會重複安裝;LLVM、WinLibs 等提供嘅工具鏈亦都唔會升級,只會照實顯示來源。",
				"tools.refresh": "更新狀態",
				"tools.run": "安裝 / 升級已揀",
				"tools.selectMissing": "全選可安裝",
				"tools.loading": "檢查緊…",
				"tools.nowinget": "搵唔到 winget,所以裝唔到亦升級唔到。Windows 10 1809 起已經內置,可以喺 Microsoft Store 更新「應用程式安裝程式」。",
				"tools.state.missing": "未安裝",
				"tools.state.external": "已有(其他來源)",
				"tools.state.managed": "可升級",
				"tools.state.current": "已經最新",
				"tools.adminHint": "需要管理員權限:會彈出 UAC 視窗,請喺電腦度確認",
				"tools.working": "處理緊",
				"tools.cancel": "取消",
				"tools.cancelledNote": "已取消:完成的項目保留結果,其餘已跳過。",
				"tools.kind.cancelled": "已取消",
				"tools.kind.skipped": "已跳過",
				"tools.kind.timeout": "逾時",
				"tools.kind.network": "網絡失敗",
				"tools.resultOk": "成功",
				"tools.resultFail": "失敗",
				"tools.installing": "安裝緊…",
				"tools.updating": "升級緊…",
			"variant.label": "四個「·Git Bash」變體模式",
			"variant.hint": "預設關閉:官方四個模式經行內工具補位直接獲得 Git Bash,模式列表保持官方原樣。開啟後註冊四個變體並停用官方模式的工具補位——兩者互斥。釘在變體 id 的舊會話在關閉升級後需重新選擇模式;變更對新會話生效。",
			"experimental.label": "實驗原生執行 / fail-closed",
			"experimental.hint": "預設開啟：Windows 受限或未確定存取模式下拒絕 Git Bash，並提供 gitbash_native / gitbash_to_native_path。修改即時作用於現有會話的後續呼叫。關閉會隱藏並停用兩個工具，恢復明確標示 UNCONFINED 的舊版 Bash，不執行 shell 檔案寫入限制。如保留安全拒絕，請由用戶在會話存取模式控制項選擇 danger-full-access。",
			"pathTool.label": "路徑工具（gitbash_to_native_path）",
			"pathTool.hint": "預設開啟：跟「實驗原生執行」一齊註冊 gitbash_to_native_path，將 /c/... 形式嘅路徑轉做 Windows 原生路徑。閂咗只會隱藏同停用呢一個工具，gitbash_native 同 fail-closed 拒絕仍然由上面嗰個開關管理。改動即時作用於現有會話嘅後續呼叫；工具面可見性儲存後要重啟 DSH。",
			"gptc.label": "全域 PTC SDK（重新啟動後生效）",
			"gptc.hint": "預設關閉。寫入 profile patch：root executor 切換為 PTC（native 關、ptc 開），未明確掛載 scoped native executor 的 agent 透過 run_code SDK 呼叫工具；SDK 內含 Git Bash，沒有獨立 pwsh。重新啟動 DSH 後生效。不支援 preset-minimal：其 complete persona 會抹掉 SDK，需要自行維護 preset 覆寫。關閉、停用或解除安裝時，只撤回本開關寫入且未被修改的列；使用者手寫或之後修改（包括註解）的列一律保留。",
			"gptc.manualHint": "注意：關閉後若 PTC 仍生效，表示 profile patch 裡的兩個 executor 列被修改並保留下來；請檢查這兩列，或查看宿主日誌中的 kept-user-choice / lifted-partial。",
			"pwsh.label": "pwsh 工具(官方 PowerShell)",
			"pwsh.hint": "預設關閉:開啟後宿主官方的 pwsh 工具對會話可見——它是真正的 PowerShell(官方解析器自動優先 PowerShell 7),可直接用於 Windows 原生操作(登錄檔/服務/WMI)。關閉(預設)時該工具被隱藏,主機保持 bash 優先。無需安裝任何額外元件;舊版 PowerShell 7 旁路工具已隨新架構退役。命令仍然首選 bash 工具。",
			"fctx.label": "FastCtx 檔案工具(gb_*)",
			"fctx.hint": "預設關閉(v0.39.4 起棄用,可顯式開啟):發布 gb_inspect_local_file / gb_grep / gb_glob / gb_replace(Rust 實現:批量讀取帶 token 預算、編碼探測)。它們是官方 read/grep/glob/edit 的補充——官方工具接檔案沙箱,仍是預設推薦;偵測到 dsh-ops 時本組自動讓位。",
			},
			/* locale: zh-mo */
			"zh-mo": {
				"title": "Git Bash 路徑方言",
				"cardDesc": "所有工具統一用 /c/ POSIX 路徑格式(預設開啟)",
				"state.label": "目前狀態",
				"state.on": "已啟用",
				"state.off": "已關閉",
				"switch.on": "啟用",
				"switch.off": "停用",
				"error": "寫入失敗",
				"hint": "啟用後:所有工具(bash 指令同 workdir、read/write/edit/read_image/glob/grep 同 present 嘅路徑參數)統一使用 MSYS 磁碟根 POSIX 路徑(/c/Users/...);bash 原生習慣——~ 家目錄、/tmp、/dev/null、/usr——喺所有工具一樣有效(同 Git Bash 掛載表一致),路徑參數由宿主自動翻譯,模型無感。停用後回復 dsh 原生行為(檔案工具用 Windows 路徑)。bash 永遠係 Git Bash,唔受呢個開關影響。",
				"sec.mode": "模式",
				"sec.inline": "行內工具",
				"sec.executor": "執行器",
				"sec.peer": "外掛聯動",
				"sec.dialect": "路徑方言",
				"sec.terminal": "終端機",
				"mnts.label": "虛擬路徑掛載",
				"mnts.hint": "bash 原生習慣——~ 家目錄、/tmp、/usr——按 Git Bash 掛載表喺所有工具解析;關閉就只剩 /c/ 磁碟根。",
				"errs.label": "報錯路徑翻譯",
				"errs.hint": "檔案工具同 run_code 報錯入面嘅 Windows 路徑翻回 /c/ 形式(包括程式捉到嘅錯誤訊息);關閉就保留原文。",
				"split.label": "glob 絕對路徑拆分",
				"split.hint": "glob 嘅絕對 pattern 自動拆做 path + 相對 pattern;關閉就原樣傳遞。",
				"code.label": "run_code 程式內路徑",
				"code.strict": "嚴格（Strict）",
				"code.legacy": "舊版（Legacy）",
				"code.hint": "Strict（預設）保留 TypeScript 字串。⚠ Legacy 會轉換看似 MSYS 路徑的字串，可能誤改路由或搜尋詞。",
				"temp.label": "run_code 暫存目錄",
				"temp.hint": "只補上缺少的 TEMP/TMP。未設定時沿用舊開關 codePaths，預設啟用。若要保留完整原始碼，請選 Strict 並停用此項。",
				"bashmiss.title": "搵唔到 Git Bash —— 命令行唔到",
				"bashmiss.body": "本插件淨係用 Git for Windows 跟機嘅 bash(WSL、MSYS2、Cygwin 嘅 bash 一律唔收),亦都唔會退返去 PowerShell/cmd —— 所以呢度只會報錯,唔會偷偷換個行得嘅頂上。喺下面填 bash.exe 嘅完整路徑,或者先裝 Git for Windows。",
				"bashmiss.tried": "按次序探過呢啲位置(全部拒絕):",
				"bashmiss.download": "去下載 Git for Windows",
				"bashmiss.where": "之後都可以喺「設定 → 插件 → dsh-gitbash-shell」嘅「Git Bash 路徑」填;host 啟動日誌有同一份清單。",
				"bashmiss.close": "閂咗佢",
				"sub.label": "子代理/隊員用 Git Bash",
				"sub.hint": "預設開啟:子代理同團隊隊員(連嵌套)嘅提示詞方言、路徑參數翻譯、結果回顯同 DSH_PATH_DIALECT 環境事實都同主代理一致。閂咗就淨係主代理有,子代理跟官方 shell 語義行(提示詞唔改寫、路徑參數唔翻譯);留意 dsh 每個進程只有一個 shell 執行器,所以 Git Bash 本身仍然係全局嘅,呢個開關管嘅係方言/翻譯層。",
				"local.label": "本機工具",
				"local.hint": "只對在本機執行的工具翻譯路徑參數(內建官方檔案與 shell 工具、ops_ 與 gb_ 橋接)。WSL、SSH、容器等把路徑交給另一台機器的工具原樣傳遞,需要更多就在此填工具名或前綴通配(如 my_tool、my_*),用逗號或空格分隔。",
				"term.label": "自動接管側欄終端",
				"term.hint": "預設開啟:Windows 上會將官方「開新終端」嘅 shell 自動設成探測到嘅 Git Bash(寫入官方 terminal-controller 行嘅設定,經官方設定編輯器落盤)。冇呢一項時,dsh 會用環境預設 shell 開終端,而 PATH 嘅 bash 好多時係 WSL 啟動器,於是新終端跑嘅係 Ubuntu。只喺該行**冇**自己嘅 shell 時才寫;你已經手動指定過其他 shell 就絕對唔會覆蓋,淨係喺宿主日誌提你一句。新終端即時生效,已開嘅終端保持原狀。 注意:閂咗呢個開關只係阻止**之後**嘅自動寫入,唔會刪走已經寫入 profile 設定嘅 shell 欄位 —— 想完全還原,請喺 profile 嘅 patch 度刪走 terminal-controller 行嘅 shell 欄位再重啟 DSH。",
				"eol.label": "Git 行尾(與 Linux 一致)",
				"eol.hint": "模型執行的 git 指令採 Linux 行為:core.autocrlf=input、core.eol=lf。你自己終端的 git 與倉庫的 .gitattributes 都不受影響。",
				"bash.label": "Git Bash 路徑",
				"bash.hint": "自訂 bash.exe 完整路徑;留空自動探測。",
				"bash.saveFailed": "保存未生效:宿主拒絕咗今次寫入 —— 確認路徑存在而且係 Git for Windows 嘅 bash,或者睇宿主日誌",
				"bash.save": "儲存",
				"bash.saved": "已儲存",
				"init.label": "bash 初始化腳本",
				"init.hint": "留空不啟用:填一個腳本路徑後,本外掛每次執行 bash 命令都會按 bash 自己的 BASH_ENV 機制先 source 它——適合 fnm / nvm 這類需要初始化的工具(寫入 eval \"$(fnm env)\" 即可讓 node/npm 在每條命令裡可見)。腳本裡的輸出會混進命令輸出,請勿在腳本裡 echo。改動立即生效,無需重啟。",
				"adopt.label": "接管側欄終端",
				"adopt.hint": "開啟(預設)會把 dsh-better-sidebar 的終端 shell 寫成 Git Bash;關閉後還原接管前的值,手動改過的設定永不被碰。模型側的 bash 工具不受影響——由插件本身提供。",
				"sec.dedupe": "與 PTC 創造模式去重",
				"dedupe.label": "「創造模式 · Git Bash」重複項",
				"dedupe.hint": "裝埋 dsh-ptc-cordis-preset 嗰陣,佢嘅「PTC 創造模式」喺聯動下已經係 Git Bash 版,同本插件嘅「創造模式 · Git Bash」指向同一件事。開咗去重之後本插件唔再註冊嗰一條(名錄少一項);預設關閉,保持四個變體不變。呢個開關就係對方設定卡上面同一個開關——兩邊共享同一份狀態,任一邊改動另一邊即刻同步。只喺已安裝 dsh-ptc-cordis-preset 時顯示。",
				"sec.diag": "診斷與暫存輸出",
				"diag.unknown": "未知",
				"diag.access": "權限",
				"diag.tools": "註冊數 / 根工具可見數（按 Agent）",
				"diag.jobs": "工作（執行中 / 結束）",
				"diag.space": "暫存輸出（已寫入 / 預留 / 配額）",
				"diag.writers": "寫入工作 / 受限次數",
				"diag.preview": "清理預覽（受保護 / 已過期 / 可回收）",
				"diag.copy": "複製已去識別的報告",
				"diag.copied": "已複製",
				"diag.failed": "複製失敗",
				"diag.quota": "配額（MiB）",
				"diag.hours": "保留期（小時）",
				"diag.all": "同時儲存前台工作的簡短輸出",
				"diag.note": "即使關閉此項，後台工作（包括逾時後轉到後台的工作）也會在配額內嘗試儲存 stdout 和 stderr。配額為 0 時不會儲存新檔案。只統計本次載入。過期只作提示，檔案不會自動刪除。",
				"sec.tools": "終端工具",
				"tools.hint": "由 winget 官方源安裝常用命令列工具。已經有嘅(唔理乜來源)一律唔會重複安裝;LLVM、WinLibs 等提供嘅工具鏈亦都唔會升級,只會照實顯示來源。",
				"tools.refresh": "更新狀態",
				"tools.run": "安裝 / 升級已揀",
				"tools.selectMissing": "全選可安裝",
				"tools.loading": "檢查緊…",
				"tools.nowinget": "搵唔到 winget,所以裝唔到亦升級唔到。Windows 10 1809 起已經內置,可以喺 Microsoft Store 更新「應用程式安裝程式」。",
				"tools.state.missing": "未安裝",
				"tools.state.external": "已有(其他來源)",
				"tools.state.managed": "可升級",
				"tools.state.current": "已經最新",
				"tools.adminHint": "需要管理員權限:會彈出 UAC 視窗,請喺電腦度確認",
				"tools.working": "處理緊",
				"tools.cancel": "取消",
				"tools.cancelledNote": "已取消:完成的項目保留結果,其餘已跳過。",
				"tools.kind.cancelled": "已取消",
				"tools.kind.skipped": "已跳過",
				"tools.kind.timeout": "逾時",
				"tools.kind.network": "網絡失敗",
				"tools.resultOk": "成功",
				"tools.resultFail": "失敗",
				"tools.installing": "安裝緊…",
				"tools.updating": "升級緊…",
			"variant.label": "四個「·Git Bash」變體模式",
			"variant.hint": "預設關閉:官方四個模式經行內工具補位直接獲得 Git Bash,模式列表保持官方原樣。開啟後註冊四個變體並停用官方模式的工具補位——兩者互斥。釘在變體 id 的舊會話在關閉升級後需重新選擇模式;變更對新會話生效。",
			"experimental.label": "實驗原生執行 / fail-closed",
			"experimental.hint": "預設開啟：Windows 受限或未確定存取模式下拒絕 Git Bash，並提供 gitbash_native / gitbash_to_native_path。修改即時作用於現有會話的後續呼叫。關閉會隱藏並停用兩個工具，恢復明確標示 UNCONFINED 的舊版 Bash，不執行 shell 檔案寫入限制。如保留安全拒絕，請由用戶在會話存取模式控制項選擇 danger-full-access。",
			"pathTool.label": "路徑工具（gitbash_to_native_path）",
			"pathTool.hint": "預設開啟：跟「實驗原生執行」一齊註冊 gitbash_to_native_path，將 /c/... 形式嘅路徑轉做 Windows 原生路徑。閂咗只會隱藏同停用呢一個工具，gitbash_native 同 fail-closed 拒絕仍然由上面嗰個開關管理。改動即時作用於現有會話嘅後續呼叫；工具面可見性儲存後要重啟 DSH。",
			"gptc.label": "全域 PTC SDK（重新啟動後生效）",
			"gptc.hint": "預設關閉。寫入 profile patch：root executor 切換為 PTC（native 關、ptc 開），未明確掛載 scoped native executor 的 agent 透過 run_code SDK 呼叫工具；SDK 內含 Git Bash，沒有獨立 pwsh。重新啟動 DSH 後生效。不支援 preset-minimal：其 complete persona 會抹掉 SDK，需要自行維護 preset 覆寫。關閉、停用或解除安裝時，只撤回本開關寫入且未被修改的列；使用者手寫或之後修改（包括註解）的列一律保留。",
			"gptc.manualHint": "注意：關閉後若 PTC 仍生效，表示 profile patch 裡的兩個 executor 列被修改並保留下來；請檢查這兩列，或查看宿主日誌中的 kept-user-choice / lifted-partial。",
			"pwsh.label": "pwsh 工具(官方 PowerShell)",
			"pwsh.hint": "預設關閉:開啟後宿主官方的 pwsh 工具對會話可見——它是真正的 PowerShell(官方解析器自動優先 PowerShell 7),可直接用於 Windows 原生操作(登錄檔/服務/WMI)。關閉(預設)時該工具被隱藏,主機保持 bash 優先。無需安裝任何額外元件;舊版 PowerShell 7 旁路工具已隨新架構退役。命令仍然首選 bash 工具。",
			"fctx.label": "FastCtx 檔案工具(gb_*)",
			"fctx.hint": "預設關閉(v0.39.4 起棄用,可顯式開啟):發布 gb_inspect_local_file / gb_grep / gb_glob / gb_replace(Rust 實現:批量讀取帶 token 預算、編碼探測)。它們是官方 read/grep/glob/edit 的補充——官方工具接檔案沙箱,仍是預設推薦;偵測到 dsh-ops 時本組自動讓位。",
			},
			/* locale: zh-tw */
			"zh-tw": {
				"title": "Git Bash 路徑方言",
				"cardDesc": "所有工具統一採用 /c/ POSIX 路徑格式(預設開啟)",
				"state.label": "目前狀態",
				"state.on": "已啟用",
				"state.off": "已關閉",
				"switch.on": "啟用",
				"switch.off": "停用",
				"error": "寫入失敗",
				"hint": "啟用後:所有工具(bash 指令與 workdir,以及 read/write/edit/read_image/glob/grep 與 present 的路徑參數)統一使用 MSYS 磁碟根 POSIX 路徑(/c/Users/...);bash 原生習慣——~ 家目錄、/tmp、/dev/null、/usr——在所有工具同樣有效(與 Git Bash 掛載表一致),路徑參數由宿主自動轉譯,模型無感。停用後恢復 dsh 原生行為(檔案工具使用 Windows 路徑)。bash 一律是 Git Bash,不受此開關影響。",
				"sec.mode": "模式",
				"sec.inline": "行內工具",
				"sec.executor": "執行器",
				"sec.peer": "外掛聯動",
				"sec.dialect": "路徑方言",
				"sec.terminal": "終端機",
				"mnts.label": "虛擬路徑掛載",
				"mnts.hint": "bash 原生習慣——~ 家目錄、/tmp、/usr——按 Git Bash 掛載表在所有工具解析;關閉則僅 /c/ 磁碟根。",
				"errs.label": "報錯路徑翻譯",
				"errs.hint": "檔案工具與 run_code 報錯裡的 Windows 路徑翻回 /c/ 形式(含程式捕捉到的錯誤訊息);關閉則保留原文。",
				"split.label": "glob 絕對路徑拆分",
				"split.hint": "glob 的絕對 pattern 自動拆為 path + 相對 pattern;關閉則原樣傳遞。",
				"code.label": "run_code 程式內路徑",
				"code.strict": "嚴格（Strict）",
				"code.legacy": "舊版（Legacy）",
				"code.hint": "Strict（預設）保留 TypeScript 字串。⚠ Legacy 會轉換看似 MSYS 路徑的字串，可能誤改路由或搜尋詞。",
				"temp.label": "run_code 暫存目錄",
				"temp.hint": "只補上缺少的 TEMP/TMP。未設定時沿用舊開關 codePaths，預設啟用。若要保留完整原始碼，請選 Strict 並停用此項。",
				"bashmiss.title": "找不到 Git Bash —— 命令無法執行",
				"bashmiss.body": "本外掛只採用 Git for Windows 隨附的 bash(不接受 WSL、MSYS2、Cygwin 的 bash),也不會退回 PowerShell/cmd —— 因此這裡只回報錯誤,不會偷偷換一個能跑的頂上。請在下方填寫 bash.exe 的完整路徑,或先安裝 Git for Windows。",
				"bashmiss.tried": "已依序探測這些位置(全部拒絕):",
				"bashmiss.download": "下載 Git for Windows",
				"bashmiss.where": "也可以稍後到「設定 → 外掛 → dsh-gitbash-shell」的「Git Bash 路徑」填寫;host 啟動日誌有同一份清單。",
				"bashmiss.close": "關閉",
				"sub.label": "子代理/隊員使用 Git Bash",
				"sub.hint": "預設開啟:子代理與團隊隊員(含巢狀)的提示詞方言、路徑參數翻譯、結果回顯與 DSH_PATH_DIALECT 環境事實都與主代理一致。關閉後僅對主代理生效,子代理依官方 shell 語意執行(提示詞不改寫、路徑參數不翻譯);請注意 dsh 每個行程只有一個 shell 執行器,因此 Git Bash 本身仍是全域的,這個開關管的是方言/翻譯層。",
				"local.label": "本機工具",
				"local.hint": "只對在本機執行的工具翻譯路徑參數(內建官方檔案與 shell 工具、ops_ 與 gb_ 橋接)。WSL、SSH、容器等把路徑交給另一台機器的工具原樣傳遞,需要更多就在此填工具名或前綴通配(如 my_tool、my_*),用逗號或空格分隔。",
				"term.label": "自動接管側邊終端",
				"term.hint": "預設開啟:Windows 上會把官方「新增終端」的 shell 自動設為探測到的 Git Bash(寫入官方 terminal-controller 列的設定,由官方設定編輯器落盤)。沒有這一項時,dsh 會以環境預設 shell 啟動終端,而 PATH 裡的 bash 往往是 WSL 啟動器,於是新終端跑的是 Ubuntu。只在該列**沒有**自己的 shell 時才寫入;你已手動指定其他 shell 就絕不覆蓋,僅在宿主日誌提示。新終端立即生效,已開啟的終端維持原狀。 注意:關掉這個開關只會阻止**之後**的自動寫入,不會刪除已經寫進 profile 設定的 shell 欄位 —— 要徹底還原,請把 profile 的 patch 裡 terminal-controller 列的 shell 欄位刪掉再重啟 DSH。",
				"eol.label": "Git 行尾(與 Linux 一致)",
				"eol.hint": "模型執行的 git 指令採 Linux 行為:core.autocrlf=input、core.eol=lf。你自己終端的 git 與倉庫的 .gitattributes 都不受影響。",
				"bash.label": "Git Bash 路徑",
				"bash.hint": "自訂 bash.exe 完整路徑;留空自動探測。",
				"bash.saveFailed": "儲存未生效:宿主拒絕了這次寫入 —— 確認路徑存在且為 Git for Windows 的 bash,或查看宿主日誌",
				"bash.save": "儲存",
				"bash.saved": "已儲存",
				"init.label": "bash 初始化腳本",
				"init.hint": "留空不啟用:填一個腳本路徑後,此外掛每次執行 bash 命令都會按 bash 自己的 BASH_ENV 機制先 source 它——適合 fnm / nvm 這類需要初始化的工具(寫入 eval \"$(fnm env)\" 即可讓 node/npm 在每條命令裡可見)。腳本裡的輸出會混進命令輸出,請勿在腳本裡 echo。改動立即生效,無需重啟。",
				"adopt.label": "接管側欄終端機",
				"adopt.hint": "開啟(預設)會把 dsh-better-sidebar 的終端機 shell 寫成 Git Bash;關閉後還原接管前的值,手動改過的設定永不被碰。模型側的 bash 工具不受影響——由插件本身提供。",
				"sec.dedupe": "與 PTC 創造模式去重",
				"dedupe.label": "「創造模式 · Git Bash」重複項目",
				"dedupe.hint": "同時安裝 dsh-ptc-cordis-preset 時,它的「PTC 創造模式」在聯動下已是 Git Bash 版,與本插件的「創造模式 · Git Bash」指向同一件事。開啟去重後本插件不再註冊那一條(清單少一項);預設關閉,保持四個變體不變。這個開關就是對方設定卡上的同一個開關——兩側共享同一份狀態,任一側改動另一側立即同步。僅在已安裝 dsh-ptc-cordis-preset 時顯示。",
				"sec.diag": "診斷與暫存輸出",
				"diag.unknown": "未知",
				"diag.access": "權限",
				"diag.tools": "註冊數 / 根工具可見數（按 Agent）",
				"diag.jobs": "工作（執行中 / 結束）",
				"diag.space": "暫存輸出（已寫入 / 預留 / 配額）",
				"diag.writers": "寫入工作 / 受限次數",
				"diag.preview": "清理預覽（受保護 / 已過期 / 可回收）",
				"diag.copy": "複製已去識別的報告",
				"diag.copied": "已複製",
				"diag.failed": "複製失敗",
				"diag.quota": "配額（MiB）",
				"diag.hours": "保留期（小時）",
				"diag.all": "同時儲存前景工作的簡短輸出",
				"diag.note": "即使關閉此選項，背景工作（含逾時後轉至背景的工作）也會在配額內嘗試儲存 stdout 和 stderr。配額為 0 時不會儲存新檔案。只統計本次載入。到期僅供參考，檔案不會自動刪除。",
				"sec.tools": "終端工具",
				"tools.hint": "從 winget 官方來源安裝常用命令列工具。已經存在的(不論來源)一律不重複安裝;由 LLVM、WinLibs 等提供的工具鏈也不會被升級,只會如實顯示來源。",
				"tools.refresh": "重新整理狀態",
				"tools.run": "安裝 / 升級選取項目",
				"tools.selectMissing": "全選可安裝項目",
				"tools.loading": "正在檢查…",
				"tools.nowinget": "未偵測到 winget,無法安裝或升級。Windows 10 1809 起內建,可在 Microsoft Store 更新「應用程式安裝程式」。",
				"tools.state.missing": "未安裝",
				"tools.state.external": "已有(其他來源)",
				"tools.state.managed": "可升級",
				"tools.state.current": "已是最新",
				"tools.adminHint": "需要管理員權限:會彈出 UAC 視窗,請在這台電腦上確認",
				"tools.working": "處理中",
				"tools.cancel": "取消",
				"tools.cancelledNote": "已取消:完成的項目保留結果,其餘已跳過。",
				"tools.kind.cancelled": "已取消",
				"tools.kind.skipped": "已跳過",
				"tools.kind.timeout": "逾時",
				"tools.kind.network": "網路失敗",
				"tools.resultOk": "成功",
				"tools.resultFail": "失敗",
				"tools.installing": "安裝中…",
				"tools.updating": "更新中…",
			"variant.label": "四個「·Git Bash」變體模式",
			"variant.hint": "預設關閉:官方四個模式經行內工具補位直接獲得 Git Bash,模式列表保持官方原樣。開啟後註冊四個變體並停用官方模式的工具補位——兩者互斥。釘在變體 id 的舊會話在關閉升級後需重新選擇模式;變更對新會話生效。",
			"experimental.label": "實驗原生執行 / fail-closed",
			"experimental.hint": "預設開啟：Windows 受限或未確定存取模式下拒絕 Git Bash，並提供 gitbash_native / gitbash_to_native_path。修改立即作用於現有工作階段的後續呼叫。關閉會隱藏並停用兩個工具，恢復明確標示 UNCONFINED 的舊版 Bash，不執行 shell 檔案寫入限制。如保留安全拒絕，請由使用者在工作階段存取模式控制項選擇 danger-full-access。",
			"pathTool.label": "路徑工具（gitbash_to_native_path）",
			"pathTool.hint": "預設開啟：隨「實驗原生執行」註冊 gitbash_to_native_path，將 /c/... 形式的路徑轉成 Windows 原生路徑。關閉只隱藏並停用這一個工具，gitbash_native 與 fail-closed 拒絕仍由上一個開關管理。修改立即作用於現有工作階段的後續呼叫；工具面可見性儲存後需重新啟動 DSH。",
			"gptc.label": "全域 PTC SDK（重新啟動後生效）",
			"gptc.hint": "預設關閉。寫入 profile patch：root executor 切換為 PTC（native 關、ptc 開），未明確掛載 scoped native executor 的 agent 透過 run_code SDK 呼叫工具；SDK 內含 Git Bash，沒有獨立 pwsh。重新啟動 DSH 後生效。不支援 preset-minimal：其 complete persona 會抹掉 SDK，需要自行維護 preset 覆寫。關閉、停用或解除安裝時，只撤回本開關寫入且未被修改的列；使用者手寫或之後修改（包括註解）的列一律保留。",
			"gptc.manualHint": "注意：關閉後若 PTC 仍生效，表示 profile patch 裡的兩個 executor 列被修改並保留下來；請檢查這兩列，或查看宿主日誌中的 kept-user-choice / lifted-partial。",
			"pwsh.label": "pwsh 工具(官方 PowerShell)",
			"pwsh.hint": "預設關閉:開啟後宿主官方的 pwsh 工具對工作階段可見——它是真正的 PowerShell(官方解析器自動優先 PowerShell 7),可直接用於 Windows 原生操作(登錄檔/服務/WMI)。關閉(預設)時該工具被隱藏,主機保持 bash 優先。無需安裝任何額外元件;舊版 PowerShell 7 旁路工具已隨新架構退役。命令仍然首選 bash 工具。",
			"fctx.label": "FastCtx 檔案工具(gb_*)",
			"fctx.hint": "預設關閉(v0.39.4 起棄用,可顯式開啟):發布 gb_inspect_local_file / gb_grep / gb_glob / gb_replace(Rust 實現:批量讀取帶 token 預算、編碼探測)。它們是官方 read/grep/glob/edit 的補充——官方工具接檔案沙箱,仍是預設推薦;偵測到 dsh-ops 時本組自動讓位。",
			},
		};

		// ── locale resolution (live: read per lookup, cached per tag) ───────────

		function hasOwnKey(bag, key) {
			return Object.prototype.hasOwnProperty.call(bag, key);
		}

		/* Resolve one locale tag against what this plugin ships: the exact tag,
		   then the primary subtag, then English. Chinese is special-cased because
		   the traditional variants are shipped while a bare zh-Hant-* is not
		   spelled out. */
		function dictionaryFor(active) {
			var raw = active === undefined || active === null || active === "" ? "en" : String(active);
			var tag = raw.toLowerCase().replace(/_/g, "-");
			var primary = tag.split("-")[0];
			if (primary === "zh") {
				if (hasOwnKey(LOCALES, tag)) return LOCALES[tag];
				if (tag.indexOf("hant") >= 0 || tag === "zh-hk" || tag === "zh-mo" || tag === "zh-tw") {
					return hasOwnKey(LOCALES, "zh-hk") ? LOCALES["zh-hk"] : zh;
				}
				return zh;
			}
			if (hasOwnKey(LOCALES, primary)) return LOCALES[primary];
			return en;
		}

		/* The active locale tag, read fresh every time: DSH's language preference
		   switches live, so a value captured once at activation would keep answering
		   in the language that happened to be active when the card loaded. The
		   host-backed preference wins; the browser is the fallback. */
		function activeLocaleOf(ctx) {
			var active = "";
			try {
				var locale = ctx.get("locale");
				if (locale !== undefined && typeof locale.getSnapshot === "function") {
					var snapshot = locale.getSnapshot();
					if (snapshot !== null && typeof snapshot === "object" && typeof snapshot.active === "string") active = snapshot.active;
				}
			} catch (error) { /* fall through to the browser */ }
			if (active === "" && typeof navigator === "object" && navigator !== null && typeof navigator.language === "string") active = navigator.language;
			return active;
		}

		/* A live lookup: the dictionary is picked per call and cached under the tag
		   it was picked for, so a language switch costs one string compare per
		   string. Falling back to EN — kept key-complete on purpose — means an
		   unsupported language shows English, never a raw key. */
		function translatorOf(ctx) {
			var cachedTag = null;
			var cachedDict = null;
			return function (key) {
				var tag = activeLocaleOf(ctx);
				if (tag !== cachedTag) { cachedTag = tag; cachedDict = dictionaryFor(tag); }
				if (hasOwnKey(cachedDict, key)) return cachedDict[key];
				return hasOwnKey(en, key) ? en[key] : key;
			};
		}
		return {
			translatorOf: translatorOf,
			register: function (ctx) { return ctx.locale.register(NS, Object.assign({ zh: zh, en: en }, LOCALES)); },
		};
		}

		function formatElapsed(ms) {
			var total = Math.max(0, Math.round(ms / 1000));
			var m = Math.floor(total / 60);
			var s = total % 60;
			return m > 0 ? m + "m" + (s < 10 ? "0" + s : "" + s) + "s" : s + "s";
		}

		// ── styles (gb- prefixed; tokens mirror PluginCard.module.css) ─────────

		var STYLE_ID = "dsh-gitbash-shell-style";

		var CSS = [
			".gb-card{list-style:none;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-3);transition:border-color .16s,background .16s}",
			".gb-card:hover{border-color:var(--dsw-alias-label-dimmed)}",
			".gb-card.gb-open{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-label-dimmed)}",
			".gb-header{width:100%;appearance:none;border:0;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer;display:flex;align-items:center;gap:12px;padding:14px 16px;border-radius:12px}",
			".gb-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}",
			".gb-headText{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}",
			".gb-name{font-size:15px;font-weight:600;line-height:1.4;color:var(--dsw-alias-label-primary)}",
			".gb-desc{font-size:13px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}",
			".gb-chevron{flex:none;color:var(--dsw-alias-label-tertiary);transition:transform .16s}",
			".gb-chevron.gb-chevronOpen{transform:rotate(180deg)}",
			".gb-body{display:flex;flex-direction:column;gap:12px;padding:4px 16px 16px;max-width:640px}",
			".gb-pageCard{max-width:640px}",
			".gb-headerFlat{cursor:default}",
			".gb-pageBody{display:flex;flex-direction:column;gap:12px;padding:0 0 8px}",
			".gb-row{display:flex;align-items:baseline;gap:8px;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary)}",
			".gb-rowLabel{flex:none;color:var(--dsw-alias-label-tertiary)}",
			".gb-rowValue{min-width:0;overflow-wrap:anywhere;color:var(--dsw-alias-label-primary)}",
			".gb-seg{display:flex;gap:8px;flex-wrap:wrap}",
			".gb-segBtn{appearance:none;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;padding:6px 12px;cursor:pointer;transition:border-color .16s,color .16s}",
			".gb-segBtn:hover{border-color:var(--dsw-alias-label-dimmed)}",
			".gb-segBtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}",
			".gb-segBtn.gb-segActive{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}",
			".gb-hint{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary)}",
			".gb-error{margin:0;font-size:12px;color:var(--dsw-alias-status-danger, #e5484d)}",
			".gb-card{-webkit-backdrop-filter:var(--dsh-any-blur-card-panels,blur(12px) saturate(1.15));backdrop-filter:var(--dsh-any-blur-card-panels,blur(12px) saturate(1.15))}",
			".gb-section+.gb-section{border-top:1px solid var(--dsw-alias-border-l2)}",
			/* v0.38.0 foldable sections: each theme is its own bordered card —
			   seven header rows at a glance, switches only visible on expand. */
			".gb-fold{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:4px 12px 12px;background:var(--dsw-alias-bg-layer-1,transparent)}",
			".gb-fold .gb-stack{padding-top:10px}",
			".gb-foldHead{display:flex;align-items:center;gap:8px;width:100%;appearance:none;background:none;border:0;padding:6px 0;font:inherit;font-size:13px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary);cursor:pointer;text-align:left}",
			".gb-foldHead:hover{color:var(--dsw-alias-label-primary)}",
			".gb-foldChevron{flex:none;display:inline-block;color:var(--dsw-alias-label-tertiary);transition:transform .16s}",
			".gb-foldChevron.gb-foldChevronOpen{transform:rotate(90deg)}",
			".gb-foldTitle{min-width:0;overflow-wrap:anywhere}",
			/* Missing-Git-Bash popup (v0.28.0): a root-level modal, because the
			   user may never be on the settings page when their shell dies. */
			".gb-modalBackdrop{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45)}",
			".gb-modal{width:min(560px,92vw);max-height:80vh;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:18px;border-radius:12px;background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l2);box-shadow:0 18px 48px rgba(0,0,0,.28)}",
			".gb-modalTitle{font-size:15px;font-weight:600;color:var(--dsw-alias-label-primary)}",
			".gb-modalList{margin:0;padding-left:18px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary);word-break:break-all}",
			".gb-input{flex:1;min-width:0;padding:6px 8px;font-size:12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1,transparent);color:var(--dsw-alias-label-primary)}",
			".gb-sectionTitle{font-size:12px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary)}",
			".gb-input{flex:1;min-width:0;appearance:none;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:6px 10px;outline:none}",
			".gb-input:focus{border-color:var(--dsw-alias-brand-primary)}",
			".gb-saveBtn{appearance:none;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;padding:6px 12px;cursor:pointer;transition:border-color .16s,color .16s}",
			".gb-saveBtn:hover{border-color:var(--dsw-alias-label-dimmed)}",
			".gb-saveBtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}",
			".gb-saveBtn.gb-saved{border-color:var(--dsw-alias-state-success-primary,#3fb950);color:var(--dsw-alias-state-success-primary,#3fb950)}",
			".gb-stack{display:flex;flex-direction:column;gap:8px}",
			/* terminal toolchain (v0.30.0) */
			".gb-tools{display:flex;flex-direction:column;max-height:260px;overflow:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:4px 8px;background:var(--dsw-alias-bg-layer-1,transparent)}",
			".gb-toolRow{display:flex;align-items:center;gap:8px;font-size:calc(12px + var(--dsh-content-font-delta-secondary, 0px));line-height:1.95;color:var(--dsw-alias-label-secondary);cursor:pointer}",
			".gb-toolRow input{flex:none;margin:0}",
			".gb-toolCmd{flex:none;min-width:78px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--dsw-alias-label-primary)}",
			".gb-toolState{flex:none;font-size:calc(11px + var(--dsh-content-font-delta-secondary, 0px));padding:0 6px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-tertiary);white-space:nowrap}",
			".gb-st-missing{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}",
			".gb-st-managed{border-color:var(--dsw-alias-state-warning-primary,#d29922);color:var(--dsw-alias-state-warning-primary,#d29922)}",
			".gb-st-current{border-color:var(--dsw-alias-state-success-primary,#3fb950);color:var(--dsw-alias-state-success-primary,#3fb950)}",
			".gb-toolSrc{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:calc(11px + var(--dsh-content-font-delta-secondary, 0px));color:var(--dsw-alias-label-tertiary)}",
			".gb-toolResult{display:flex;gap:6px;font-size:calc(12px + var(--dsh-content-font-delta-secondary, 0px));line-height:1.6;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}",
			".gb-ok{flex:none;color:var(--dsw-alias-state-success-primary,#3fb950)}",
			".gb-bad{flex:none;color:var(--dsw-alias-status-danger,#e5484d)}",
			".gb-segBtn:disabled{opacity:.45;cursor:default}",
			/* in-list progress (v0.30.1): the row being installed/upgraded shows a
			   spinner, its action, and a sweeping bar; finished rows keep their
			   verdict, and a failure prints its reason under the row. */
			".gb-toolRow.gb-rowActive{border-radius:6px;background:var(--dsw-alias-bg-layer-2,transparent)}",
			".gb-toolState.gb-st-running{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);display:inline-flex;align-items:center;gap:5px}",
			".gb-st-ok{border-color:var(--dsw-alias-state-success-primary,#3fb950);color:var(--dsw-alias-state-success-primary,#3fb950)}",
			".gb-st-fail{border-color:var(--dsw-alias-status-danger,#e5484d);color:var(--dsw-alias-status-danger,#e5484d)}",
			".gb-st-skip{color:var(--dsw-alias-label-tertiary)}",
			".gb-toolElapsed{flex:none;font-size:calc(11px + var(--dsh-content-font-delta-secondary, 0px));color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}",
			".gb-toolCancel{flex:none;padding:1px 10px}",
			".gb-toolTail{margin:0 0 4px;font-size:calc(11px + var(--dsh-content-font-delta-secondary, 0px));line-height:1.4;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".gb-spin{flex:none;display:inline-block;width:10px;height:10px;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);border-radius:50%;animation:gb-spin .8s linear infinite}",
			".gb-toolBar{flex:1 1 auto;min-width:32px;height:4px;border-radius:2px;background:var(--dsw-alias-border-l2);overflow:hidden}",
			".gb-toolBarFill{display:block;height:100%;width:38%;border-radius:2px;background:var(--dsw-alias-brand-primary);animation:gb-slide 1.15s ease-in-out infinite}",
			".gb-jobBar{height:6px;border-radius:3px;background:var(--dsw-alias-border-l2);overflow:hidden}",
			".gb-jobBarFill{display:block;height:100%;border-radius:3px;background:var(--dsw-alias-brand-primary);transition:width .3s ease}",
			".gb-toolFail{margin:0 0 4px 26px;font-size:calc(12px + var(--dsh-content-font-delta-secondary, 0px));line-height:1.5;color:var(--dsw-alias-status-danger,#e5484d);overflow-wrap:anywhere}",
			"@keyframes gb-spin{to{transform:rotate(360deg)}}",
			"@keyframes gb-slide{0%{margin-left:-38%}100%{margin-left:100%}}",
		].join("\n");

		function ensureStyles() {
			try {
				if (typeof document === "undefined" || typeof document.getElementById !== "function") return function () {};
				if (document.getElementById(STYLE_ID)) return function () {};
				var style = document.createElement("style");
				style.id = STYLE_ID;
				style.textContent = CSS;
				document.head.appendChild(style);
				return function () {
					try {
						if (style.parentNode) style.parentNode.removeChild(style);
					} catch (error) { /* best effort */ }
				};
			} catch (error) {
				return function () {};
			}
		}

		/** Defensive primitives lookup: an unknown icon name degrades to a text chevron. */
		function icon(name) {
			try {
				var component = ui && ui[name];
				return typeof component === "function" ? component : null;
			} catch (error) {
				return null;
			}
		}

		// ── error boundary (the dsh-better-workspace QuietBoundary pattern) ──────

		/** A render failure degrades THIS card, never the settings page. */
		function QuietBoundary(props) {}
		QuietBoundary.prototype = Object.create(React.Component.prototype);
		QuietBoundary.prototype.constructor = QuietBoundary;
		QuietBoundary.state = { failed: false };
		QuietBoundary.getDerivedStateFromError = function () { return { failed: true }; };
		QuietBoundary.prototype.componentDidCatch = function (error) {
			console.warn(TAG + " settings card render failed:", error && error.message ? error.message : error);
		};
		QuietBoundary.prototype.render = function () {
			if (this.state && this.state.failed) return null;
			return this.props.children;
		};

		// ── live locale (repaint the card on a language switch) ─────────────────

		/**
		 * Wraps the card so a language switch repaints it instead of waiting for a
		 * page load. DSH's own components re-render on the locale snapshot, but this
		 * card belongs to a plugin: it subscribes for itself, and it hands the card
		 * THIS plugin's live lookup (translatorOf) — whose resolution covers the
		 * third languages the DSH catalog does not carry. The card stays inside the
		 * same quiet boundary as before.
		 */
		function LocaleLive(props) {
			var tickState = useState(0);
			var tick = tickState[0];
			var setTick = tickState[1];
			void tick;

			useEffect(function () {
				var locale = props.ctx && typeof props.ctx.get === "function" ? props.ctx.get("locale") : undefined;
				if (locale === undefined || typeof locale.subscribe !== "function") return undefined;
				var unsubscribe = locale.subscribe(function () { setTick(function (value) { return value + 1; }); });
				return typeof unsubscribe === "function" ? unsubscribe : undefined;
			}, []);

			if (props.popup === true) {
				return E(QuietBoundary, null, E(MissingBashPopup, Object.assign({}, props.cardProps, { t: props.t })));
			}
			return E(QuietBoundary, null, E(GitBashCard, Object.assign({}, props.cardProps, { t: props.t })));
		}

		// ── settings card (module-level component) ───────────────────────────────

		/**
		 * The Settings → Plugins card. t arrives from LocaleLive (the plugin's own
		 * live lookup, keyed on the active locale at call time); scope arrives as a
		 * PLAIN prop from the inject factory. Snapshots are read per render; each
		 * write bumps a local tick so the card re-reads without an external-store
		 * hook adapter.
		 */
		/** Host route serving the winget toolchain status and job control. */
		var TOOLS_URL = "dsh-gitbash-shell/api/tools";
		// Only a typed projection reaches React state or the clipboard. Never
		// include the response object, status route, error text or form values.
		function diagnosticSnapshot(data) {
			function version(v) { return typeof v === "string" && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v) ? v : null; }
			function count(n) { return Number.isSafeInteger(n) && n >= 0 ? n : null; }
			function counts(source, keys) {
				var result = {};
				keys.forEach(function (key) { result[key] = source && typeof source === "object" ? count(source[key]) : null; });
				return result;
			}
			var tools = ["bash", "gitbash_native", "gitbash_to_native_path"];
			return {
				version: version(data.version), node: version(data.node),
				bashAvailable: typeof data.bashAvailable === "boolean" ? data.bashAvailable : null,
				agents: count(data.agents), ptc: count(data.ptc),
				policy: ["read-only", "workspace-write", "danger-full-access", "mixed"].includes(data.policy) ? data.policy : null,
				registered: counts(data.registered, tools), visible: counts(data.visible, tools.concat("pwsh")),
				jobs: counts(data.jobs, ["running", "finished"]),
				storage: counts(data.storage, ["active", "reservedBytes", "storedBytes", "quotaBytes", "retentionHours", "protected", "expired", "reclaimableBytes", "limited"]),
			};
		}

		// Only mounted inside the open fold. Request once per explicit refresh
		// or accepted configuration change, with no timer or background polling.
		function Diagnostics(props) {
			var t = props.t, value = props.value;
			var snapshot = useState(null), refresh = useState(0), notice = useState("");
			var current = React.useRef(null);
			var quota = value.nativeQuotaMiB === undefined ? 256 : value.nativeQuotaMiB;
			if (!Number.isSafeInteger(quota) || quota < 0 || quota > 4096) quota = 0;
			var hours = value.nativeRetentionHours;
			if (!Number.isSafeInteger(hours) || hours < 1 || hours > 8760) hours = 24;
			var saveAll = value.nativeSaveAll === true;
			useEffect(function () {
				var alive = true;
				var abort = typeof AbortController === "function" ? new AbortController() : null;
				snapshot[1](null);
				notice[1]("");
				async function load() {
					try {
						var res = await fetch("dsh-gitbash-shell/api/diagnostics", {
							cache: "no-store", signal: abort ? abort.signal : undefined, headers: { accept: "application/json" },
						});
						if (!res.ok) throw new Error();
						var data = await res.json();
						if (alive) {
							current.current = diagnosticSnapshot(data);
							snapshot[1](current.current);
						}
					} catch (_) { if (alive) snapshot[1](false); }
				}
				load();
				return function () { alive = false; current.current = null; if (abort) abort.abort(); };
			}, [refresh[0], quota, hours, saveAll]);
			var report = snapshot[0];
			var unknown = t("diag.unknown");
			function show(n) { return n === null ? unknown : String(n); }
			function size(n) { return n === null ? unknown : n < 1048576 ? n + " B" : (n / 1048576).toFixed(2) + " MiB"; }
			function line(label, text) {
				return E("div", { className: "gb-row", style: { flexWrap: "wrap", justifyContent: "space-between", overflowWrap: "anywhere" } },
					E("span", null, label), E("strong", null, text));
			}
			function summary(d) {
				var s = d.storage;
				function tool(name) { return line(name, show(d.registered[name]) + " / " + show(d.visible[name])); }
				return E("div", { className: "gb-stack" },
					line("dsh-gitbash-shell · Node.js", show(d.version) + " · " + show(d.node)),
					line("Git Bash", d.bashAvailable === null ? unknown : d.bashAvailable ? "✓" : "✗"),
					line(t("diag.access"), show(d.policy)),
					line("PTC (run_code) / Agent", show(d.ptc) + " / " + show(d.agents)),
					E("p", { className: "gb-hint" }, t("diag.tools")),
					tool("bash"), tool("gitbash_native"), tool("gitbash_to_native_path"), line("pwsh", "— / " + show(d.visible.pwsh)),
					line(t("diag.jobs"), show(d.jobs.running) + " / " + show(d.jobs.finished)),
					line(t("diag.space"), [s.storedBytes, s.reservedBytes, s.quotaBytes].map(size).join(" / ")),
					line(t("diag.writers"), show(s.active) + " / " + show(s.limited)),
					line(t("diag.preview"), [show(s.protected), show(s.expired), size(s.reclaimableBytes)].join(" / ")),
				);
			}
			async function copyReport() {
				if (!report || current.current !== report) return;
				var message;
				try {
					await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
					message = "diag.copied";
				} catch (_) { message = "diag.failed"; }
				if (current.current === report) notice[1](message);
			}
			function choice(key, label, selected, choices) {
				if (!choices.includes(selected)) choices.push(selected);
				return E("label", { className: "gb-row" }, t(label),
					E("select", { className: "gb-input", value: selected, onChange: function (event) {
						var next = Number(event.target.value);
						if (choices.includes(next) && next !== selected) props.writeField(key, next);
					} }, choices.map(function (n) { return E("option", { key: n, value: n }, String(n)); })));
			}
			return E("div", { className: "gb-stack" },
				report ? summary(report) : E("p", { className: "gb-hint", role: "status" }, report === null ? t("tools.loading") : unknown),
				E("div", { className: "gb-row", style: { flexWrap: "wrap" } },
					E("button", { type: "button", className: "gb-saveBtn", onClick: function () { refresh[1](refresh[0] + 1); } }, t("tools.refresh")),
					E("button", { type: "button", className: "gb-saveBtn", disabled: !report, onClick: copyReport }, t("diag.copy")),
					E("span", { role: "status" }, notice[0] ? t(notice[0]) : "")),
				choice("nativeQuotaMiB", "diag.quota", quota, [0, 16, 64, 128, 256, 512, 1024, 4096]),
				choice("nativeRetentionHours", "diag.hours", hours, [1, 6, 24, 72, 168, 720, 8760]),
				E("label", { className: "gb-row" }, E("input", { type: "checkbox", checked: saveAll,
					onChange: function (event) { props.writeField("nativeSaveAll", event.target.checked); } }), t("diag.all")),
				E("p", { className: "gb-hint" }, t("diag.note")),
			);
		}

		function GitBashCard(props) {
			var t = typeof props.t === "function" ? props.t : function (key) { return key; };

			var openState = useState(false);
			var open = openState[0];
			var setOpen = openState[1];

			var errorState = useState("");
			var error = errorState[0];
			var setError = errorState[1];

			var tickState = useState(0);
			var tick = tickState[0];
			var bumpTick = tickState[1];
			void tick;

			/* The dedupe row mirrors the PEER's row: it is drawn only where
			   dsh-ptc-cordis-preset is installed. alpha.3 serves the peer's card
			   from an empty Config, which no longer opens a configForms
			   namespace — the keyed plugins.bundle.config slot is the durable
			   existence signal (the same root this card registers under). */
			var peerState = useState(false);
			var peerInstalled = peerState[0];
			var setPeerInstalled = peerState[1];

			/* Terminal toolchain (v0.30.0): the winget catalog behind the
			   "install / upgrade" buttons. Loaded only once the card is open, and
			   polled only while a job is actually running. */
			var toolsState = useState(null);
			var toolsData = toolsState[0];
			var setToolsData = toolsState[1];
			var toolSelState = useState({});
			var toolSel = toolSelState[0];
			var setToolSel = toolSelState[1];
			var toolJobState = useState(null);
			var toolJob = toolJobState[0];
			var setToolJob = toolJobState[1];
			var toolBusyState = useState(false);
			var toolBusy = toolBusyState[0];
			var setToolBusy = toolBusyState[1];
			var toolErrState = useState("");
			var toolErr = toolErrState[0];
			var setToolErr = toolErrState[1];
			var toolsLoadedState = useState(false);
			var toolsLoaded = toolsLoadedState[0];
			var setToolsLoaded = toolsLoadedState[1];
			void toolsLoaded;

			useEffect(function () {
				var slots;
				try {
					slots = props.ctx === undefined || props.ctx === null ? undefined : props.ctx.get("slots");
				} catch (error_) { slots = undefined; }
				if (slots === undefined || slots === null || typeof slots.entries !== "function") return undefined;
				var read = function () {
					var entries = [];
					try { entries = slots.entries("plugins.bundle.config"); } catch (error_) { entries = []; }
					setPeerInstalled(Array.isArray(entries) && entries.some(function (entry) {
						return entry !== null && entry !== undefined && entry.options !== undefined && entry.options !== null && entry.options.key === PEER_PLUGIN_KEY;
					}));
				};
				read();
				if (typeof slots.subscribe !== "function") return undefined;
				var unsubscribe = slots.subscribe("plugins.bundle.config", read);
				return typeof unsubscribe === "function" ? unsubscribe : undefined;
			}, []);

			var scope = props.scope;
			var snap = { status: "unavailable" };
			try {
				if (scope && typeof scope.getSnapshot === "function") snap = scope.getSnapshot();
			} catch (error_) { /* keep unavailable */ }

			var bashState = useState({ scope: scope, value: "", dirty: false, owner: {} });
			var bashDraft = bashState[0].scope === scope ? bashState[0].value : "";
			var setBashDraft = bashState[1];
			var bashSaved = bashState[0].scope === scope && bashState[0].saved === true;
			function setBashSaved(saved) {
				setBashDraft(function (previous) {
					// A late save only belongs to the exact draft that submitted it.
					if (previous.scope !== scope || previous.owner !== bashState[0].owner || previous.saved === saved) return previous;
					return Object.assign({}, previous, { saved: saved === true, dirty: saved === true ? false : previous.dirty });
				});
			}
			var mirroredBashPath = snap.value && typeof snap.value.bashPath === "string" ? snap.value.bashPath : "";
			useEffect(function () {
				// Core's parent rerenders on mirror arrival. Hydrate once ready (or
				// for a new scope), but never replace this scope's local edits.
				setBashDraft(function (previous) {
					if (previous.scope !== scope) return { scope: scope, value: snap.status === "ready" ? mirroredBashPath : "", dirty: false, owner: {} };
					if (snap.status !== "ready" || previous.dirty || previous.value === mirroredBashPath) return previous;
					return { scope: scope, value: mirroredBashPath, dirty: false, owner: {} };
				});
			}, [scope, snap.status, mirroredBashPath]);

			/* v0.45.0 (issue #37): the bash init script draft. Same lifecycle as
			   the bash-path draft above — hydrate from the mirror once ready,
			   never replace this scope's local edits, and only report "saved"
			   for the exact draft that submitted it. */
			var initState = useState({ scope: scope, value: "", dirty: false, owner: {} });
			var initDraft = initState[0].scope === scope ? initState[0].value : "";
			var setInitDraft = initState[1];
			var initSaved = initState[0].scope === scope && initState[0].saved === true;
			function setInitSaved(saved) {
				setInitDraft(function (previous) {
					if (previous.scope !== scope || previous.owner !== initState[0].owner || previous.saved === saved) return previous;
					return Object.assign({}, previous, { saved: saved === true, dirty: saved === true ? false : previous.dirty });
				});
			}
			var mirroredInitScript = snap.value && typeof snap.value.initScript === "string" ? snap.value.initScript : "";
			useEffect(function () {
				setInitDraft(function (previous) {
					if (previous.scope !== scope) return { scope: scope, value: snap.status === "ready" ? mirroredInitScript : "", dirty: false, owner: {} };
					if (snap.status !== "ready" || previous.dirty || previous.value === mirroredInitScript) return previous;
					return { scope: scope, value: mirroredInitScript, dirty: false, owner: {} };
				});
			}, [scope, snap.status, mirroredInitScript]);

			/* v0.55.2 (issue #48): the local-tool allowlist. A plain text draft is
			   enough — hydrate from the mirror until the user types, then keep the
			   typed text across snapshot refreshes; the save verdict is the only
			   state the button reports. */
			var localState = useState({ scope: scope, value: null, saved: false });
			var mirroredLocalTools = snap.value && Array.isArray(snap.value.localTools) ? snap.value.localTools.join(", ") : "";
			var localDraft = localState[0].scope === scope && localState[0].value !== null ? localState[0].value : mirroredLocalTools;
			var setLocalDraft = localState[1];
			var localSaved = localState[0].scope === scope && localState[0].saved === true;
			function setLocalSaved(saved) {
				setLocalDraft(function (previous) {
					if (previous.scope !== scope || previous.saved === saved) return previous;
					return Object.assign({}, previous, { saved: saved === true });
				});
			}
			function parseLocalTools(text) {
				return String(text || "").split(/[,\s]+/).map(function (entry) { return entry.trim(); }).filter(function (entry) { return entry.length > 0; });
			}

			/* The card's sections are FOLDERS. All stay collapsed
			   by default — the user scans labelled header rows, expands the
			   one theme they recognise, and finds the switch inside it (user
			   request verbatim: "内部可以折叠,这样我找的时候就只需要去展开我大概
			   知道的某个设置主题"). State must sit before the early return. */
			var foldsState = useState({});
			var folds = foldsState[0];
			var setFolds = foldsState[1];
			function toggleFold(key) {
				setFolds(function (prev) {
					var next = {};
					for (var k in prev) next[k] = prev[k];
					next[key] = !prev[key];
					return next;
				});
			}

			var pageView = props.view === "page";

			// Hooks run for every snapshot state; readiness only gates their work.
			useEffect(function () {
				if (snap.status !== "ready" || (!open && !pageView)) return undefined;
				if (toolsLoaded || toolBusy) return undefined;
				loadTools();
				return undefined;
			}, [open, pageView, snap.status]);

			/* Poll ONLY while a job is unfinished, and through the cheap ?job=1
			   form. A transient failure retries without discarding progress. */
			useEffect(function () {
				if (snap.status !== "ready" || toolJob === null || toolJob.finished) return undefined;
				var alive = true;
				var timer;
				function schedule() {
					timer = setTimeout(function () {
						fetch(TOOLS_URL + "?job=1", { headers: { accept: "application/json" } })
							.then(function (res) {
								if (!res.ok) throw new Error("HTTP " + res.status);
								return res.json();
							})
							.then(function (data) {
								if (!alive) return;
								var next = data !== null && typeof data === "object" && data.job ? data.job : null;
								setToolJob(next);
								if (next !== null && next.finished) loadTools();
							})
							.catch(function () { if (alive) schedule(); });
					}, 1200);
				}
				schedule();
				return function () { alive = false; clearTimeout(timer); };
			}, [toolJob, snap.status]);

			if (snap.status !== "ready") return null;

			var value = snap.value || {};
			var enabled = value.posixPaths === true;
			var adopt = value.adoptSidebar !== false;

			/* `ConfigForm.set` resolves with WHETHER THE HOST ACCEPTED the write
			   (dsh ui-settings config-form.ts), so a `false` is a refusal, not a
			   success: claiming "saved" on it would be exactly the silent
			   false-success this plugin forbids (AGENTS §4h). Returns the verdict
			   so each caller can render its own success/failure state. */
			function writeField(key, next) {
				setError("");
				if (!scope || typeof scope.set !== "function") {
					setError(t("error") + ": " + t("bash.saveFailed"));
					return Promise.resolve(false);
				}
				try {
					return Promise.resolve(scope.set(key, next)).then(
						function (accepted) {
							bumpTick(function (n) { return n + 1; });
							if (accepted !== true) {
								setError(t("error") + ": " + t("bash.saveFailed"));
								return false;
							}
							return true;
						},
						function (err) {
							bumpTick(function (n) { return n + 1; });
							setError(t("error") + ": " + (err && err.message ? err.message : String(err)));
							return false;
						},
					);
				} catch (err) {
					bumpTick(function (n) { return n + 1; });
					setError(t("error") + ": " + (err && err.message ? err.message : String(err)));
					return Promise.resolve(false);
				}
			}

			var Chevron = icon("IconChevronDownOutline14");

			/* v0.38.4: one FOLDABLE section, HAND-DRAWN. The official disclosure
			   component was tried first (v0.38.0-0.38.3) but never rendered on
			   the real machine — the ui-primitives module shape the plugin's
			   restricted require returns does not expose it (the icon lookup
			   comes back null there), so every section silently degraded to a
			   static title+stack pile. Self-drawing costs one button + one
			   conditional: header row visible at all times, body only while
			   open. All sections stay collapsed by default — labelled
			   header rows to scan. */
			function fold(titleKey) {
				var body = [];
				for (var i = 1; i < arguments.length; i++) body.push(arguments[i]);
				var open = folds[titleKey] === true;
				return E("div", { className: "gb-fold" },
					E("button", {
						type: "button",
						className: "gb-foldHead",
						"aria-expanded": open ? "true" : "false",
						onClick: function () { toggleFold(titleKey); },
					},
						E("span", { className: "gb-foldChevron" + (open ? " gb-foldChevronOpen" : ""), "aria-hidden": "true" }, "▸"),
						E("span", { className: "gb-foldTitle" }, t(titleKey)),
					),
					open ? E("div", { className: "gb-stack" }, body) : null,
				);
			}

			// The Plugins page renders this card through the `plugins.bundle.config`
			// slot with view="page" — the page draws the title itself; the
			// collapsible shell only shows on the popup seat.

			var mounts = snap.value.virtualMounts !== false;
			var errs = snap.value.errorDialect !== false;
			var splits = snap.value.globSplit !== false;
			// Only an explicit Legacy selection scans source. The previous switch
			// supplies the initial TEMP/TMP preference until the user sets it here.
			var legacy = value.programPathMode === "legacy";
			var seedTemp = typeof value.programTemp === "boolean" ? value.programTemp : value.codePaths !== false;
			// v0.27.0: delegated agents (subagents / team members / nested
			// children) participate in the dialect unless this is switched off.
			var subagents = snap.value.subagentDialect !== false;
			var winshell = snap.value.autoTerminalShell !== false;
			var eolOn = snap.value.gitAutocrlf !== false;
			var dedupe = snap.value.suppressPeerCordis === true;

			var dialectSection = fold("sec.dialect",
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("state.label") + ":"),
					E("span", { className: "gb-rowValue" }, enabled ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (enabled ? " gb-segActive" : ""), onClick: function () { if (!enabled) writeField("posixPaths", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!enabled ? " gb-segActive" : ""), onClick: function () { if (enabled) writeField("posixPaths", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("local.label") + ":"),
				),
				E("div", { className: "gb-seg" },
					E("input", { className: "gb-input", type: "text", spellCheck: false, placeholder: "ops_*, my_tool", value: localDraft, onChange: function (e) { setLocalDraft({ scope: scope, value: e.target.value, saved: false, owner: {} }); } }),
					E("button", {
						type: "button",
						className: "gb-saveBtn" + (localSaved ? " gb-saved" : ""),
						onClick: function () {
							setLocalSaved(false);
							writeField("localTools", parseLocalTools(localDraft)).then(function (accepted) { setLocalSaved(accepted === true); });
						},
					}, localSaved ? t("bash.saved") : t("bash.save")),
				),
				E("p", { className: "gb-hint" }, t("local.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("mnts.label") + ":"),
					E("span", { className: "gb-rowValue" }, mounts ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (mounts ? " gb-segActive" : ""), onClick: function () { if (!mounts) writeField("virtualMounts", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!mounts ? " gb-segActive" : ""), onClick: function () { if (mounts) writeField("virtualMounts", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("mnts.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("errs.label") + ":"),
					E("span", { className: "gb-rowValue" }, errs ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (errs ? " gb-segActive" : ""), onClick: function () { if (!errs) writeField("errorDialect", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!errs ? " gb-segActive" : ""), onClick: function () { if (errs) writeField("errorDialect", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("errs.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("split.label") + ":"),
					E("span", { className: "gb-rowValue" }, splits ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (splits ? " gb-segActive" : ""), onClick: function () { if (!splits) writeField("globSplit", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!splits ? " gb-segActive" : ""), onClick: function () { if (splits) writeField("globSplit", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("split.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("code.label") + ":"),
					E("span", { className: "gb-rowValue" }, legacy ? t("code.legacy") : t("code.strict")),
				),
				E("div", { className: "gb-seg", role: "group", "aria-label": t("code.label") },
					E("button", { type: "button", "aria-pressed": !legacy, className: "gb-segBtn" + (!legacy ? " gb-segActive" : ""), onClick: function () { if (legacy) writeField("programPathMode", "strict"); } }, t("code.strict")),
					E("button", { type: "button", "aria-pressed": legacy, className: "gb-segBtn" + (legacy ? " gb-segActive" : ""), onClick: function () { if (!legacy) writeField("programPathMode", "legacy"); } }, t("code.legacy")),
				),
				E("p", { className: "gb-hint" }, t("code.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("temp.label") + ":"),
					E("span", { className: "gb-rowValue" }, seedTemp ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg", role: "group", "aria-label": t("temp.label") },
					E("button", { type: "button", "aria-pressed": seedTemp, className: "gb-segBtn" + (seedTemp ? " gb-segActive" : ""), onClick: function () { if (!seedTemp) writeField("programTemp", true); } }, t("switch.on")),
					E("button", { type: "button", "aria-pressed": !seedTemp, className: "gb-segBtn" + (!seedTemp ? " gb-segActive" : ""), onClick: function () { if (seedTemp) writeField("programTemp", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("temp.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("sub.label") + ":"),
					E("span", { className: "gb-rowValue" }, subagents ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (subagents ? " gb-segActive" : ""), onClick: function () { if (!subagents) writeField("subagentDialect", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!subagents ? " gb-segActive" : ""), onClick: function () { if (subagents) writeField("subagentDialect", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("sub.hint")),
			);

			/* ── executor section (v0.36.0 regroup) ───────────────────────────
			   The binary layer: WHICH bash runs and the git line-ending policy
			   the executor injects. Split out of the dialect section — users
			   hunting "why is my diff all red" or pasting a bash path should
			   not scroll through six translation switches to find it. */
			var executorSection = fold("sec.executor",
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("eol.label") + ":"),
					E("span", { className: "gb-rowValue" }, eolOn ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (eolOn ? " gb-segActive" : ""), onClick: function () { if (!eolOn) writeField("gitAutocrlf", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!eolOn ? " gb-segActive" : ""), onClick: function () { if (eolOn) writeField("gitAutocrlf", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("eol.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("bash.label") + ":"),
				),
				E("div", { className: "gb-seg" },
					E("input", { className: "gb-input", type: "text", spellCheck: false, placeholder: "C:/Program Files/Git/bin/bash.exe", value: bashDraft, onChange: function (e) { setBashDraft({ scope: scope, value: e.target.value, dirty: true, owner: {} }); } }),
					E("button", {
						type: "button",
						className: "gb-saveBtn" + (bashSaved ? " gb-saved" : ""),
						onClick: function () {
							setBashSaved(false);
							writeField("bashPath", bashDraft.trim()).then(function (accepted) { setBashSaved(accepted === true); });
						},
					}, bashSaved ? t("bash.saved") : t("bash.save")),
				),
				E("p", { className: "gb-hint" }, t("bash.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("init.label") + ":"),
				),
				E("div", { className: "gb-seg" },
					E("input", { className: "gb-input", type: "text", spellCheck: false, placeholder: "~/.dsh/bash-env.sh", value: initDraft, onChange: function (e) { setInitDraft({ scope: scope, value: e.target.value, dirty: true, owner: {} }); } }),
					E("button", {
						type: "button",
						className: "gb-saveBtn" + (initSaved ? " gb-saved" : ""),
						onClick: function () {
							setInitSaved(false);
							writeField("initScript", initDraft.trim()).then(function (accepted) { setInitSaved(accepted === true); });
						},
					}, initSaved ? t("bash.saved") : t("bash.save")),
				),
				E("p", { className: "gb-hint" }, t("init.hint")),
			);

			var terminalSection = fold("sec.terminal",
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("term.label") + ":"),
					E("span", { className: "gb-rowValue" }, winshell ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (winshell ? " gb-segActive" : ""), onClick: function () { if (!winshell) writeField("autoTerminalShell", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!winshell ? " gb-segActive" : ""), onClick: function () { if (winshell) writeField("autoTerminalShell", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("term.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("adopt.label") + ":"),
					E("span", { className: "gb-rowValue" }, adopt ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (adopt ? " gb-segActive" : ""), onClick: function () { if (!adopt) writeField("adoptSidebar", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!adopt ? " gb-segActive" : ""), onClick: function () { if (adopt) writeField("adoptSidebar", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("adopt.hint")),
			);

			/* Peer-gated section: rendered only while dsh-ptc-cordis-preset serves
			   its own row. The value stays on THIS row — the peer card binds the
			   same field through configForms — so the buttons write through
			   writeField exactly like every other row on this card. */
			var variantOn = snap.value.variantPresets === true;
			// Default OFF (v0.39.0): must match the host's `=== true` reader.
			var pwshOn = snap.value.pwshTool === true;
			var experimentalOn = snap.value.experimentalNative !== false;
			// Issue #45: default ON; independent of experimentalNative.
			var pathToolOn = snap.value.pathTool !== false;
			// Default OFF (v0.39.4): must match the host's `=== true` reader.
			var fctxOn = snap.value.fastctxTools === true;
			// Default OFF (review P1): must match the host's `=== true` reader.
			var gptcOn = snap.value.globalPtcSdk === true;

			var modeSection = fold("sec.mode",
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("variant.label") + ":"),
					E("span", { className: "gb-rowValue" }, variantOn ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (variantOn ? " gb-segActive" : ""), onClick: function () { if (!variantOn) writeField("variantPresets", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!variantOn ? " gb-segActive" : ""), onClick: function () { if (variantOn) writeField("variantPresets", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("variant.hint")),
			);

			var inlineSection = fold("sec.inline",
                E("div", { className: "gb-row" },
                    E("span", { className: "gb-rowLabel" }, t("experimental.label") + ":"),
                    E("span", { className: "gb-rowValue" }, experimentalOn ? t("state.on") : t("state.off")),
                ),
                E("div", { className: "gb-seg" },
                    E("button", { type: "button", className: "gb-segBtn" + (experimentalOn ? " gb-segActive" : ""), onClick: function () { if (!experimentalOn) writeField("experimentalNative", true); } }, t("switch.on")),
                    E("button", { type: "button", className: "gb-segBtn" + (!experimentalOn ? " gb-segActive" : ""), onClick: function () { if (experimentalOn) writeField("experimentalNative", false); } }, t("switch.off")),
                ),
                E("p", { className: "gb-hint" }, t("experimental.hint")),
                E("div", { className: "gb-row" },
                    E("span", { className: "gb-rowLabel" }, t("pathTool.label") + ":"),
                    E("span", { className: "gb-rowValue" }, pathToolOn ? t("state.on") : t("state.off")),
                ),
                E("div", { className: "gb-seg" },
                    E("button", { type: "button", className: "gb-segBtn" + (pathToolOn ? " gb-segActive" : ""), onClick: function () { if (!pathToolOn) writeField("pathTool", true); } }, t("switch.on")),
                    E("button", { type: "button", className: "gb-segBtn" + (!pathToolOn ? " gb-segActive" : ""), onClick: function () { if (pathToolOn) writeField("pathTool", false); } }, t("switch.off")),
                ),
                E("p", { className: "gb-hint" }, t("pathTool.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("pwsh.label") + ":"),
					E("span", { className: "gb-rowValue" }, pwshOn ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (pwshOn ? " gb-segActive" : ""), onClick: function () { if (!pwshOn) writeField("pwshTool", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!pwshOn ? " gb-segActive" : ""), onClick: function () { if (pwshOn) writeField("pwshTool", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("pwsh.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("fctx.label") + ":"),
					E("span", { className: "gb-rowValue" }, fctxOn ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (fctxOn ? " gb-segActive" : ""), onClick: function () { if (!fctxOn) writeField("fastctxTools", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!fctxOn ? " gb-segActive" : ""), onClick: function () { if (fctxOn) writeField("fastctxTools", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("fctx.hint")),
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("gptc.label") + ":"),
					E("span", { className: "gb-rowValue" }, gptcOn ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (gptcOn ? " gb-segActive" : ""), onClick: function () { if (!gptcOn) writeField("globalPtcSdk", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!gptcOn ? " gb-segActive" : ""), onClick: function () { if (gptcOn) writeField("globalPtcSdk", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("gptc.hint")),
				!gptcOn ? E("p", { className: "gb-hint" }, t("gptc.manualHint")) : null,
			);

			/* ── plugin integrations (v0.36.0) ────────────────────────────────
			   The dedupe row is the one relationship with
			   dsh-ptc-cordis-preset: its VALUE lives on OUR row (the peer card
			   binds the same field through configForms). The section exists
			   only while the peer registers its plugins.bundle.config entry. */
			var peerSection = peerInstalled ? fold("sec.peer",
				E("div", { className: "gb-row" },
					E("span", { className: "gb-rowLabel" }, t("dedupe.label") + ":"),
					E("span", { className: "gb-rowValue" }, dedupe ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (dedupe ? " gb-segActive" : ""), onClick: function () { if (!dedupe) writeField("suppressPeerCordis", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!dedupe ? " gb-segActive" : ""), onClick: function () { if (dedupe) writeField("suppressPeerCordis", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("dedupe.hint")),
			) : null;

			/* ── terminal toolchain (v0.30.0) ────────────────────────────────
			   Installs the fixed catalog from src/toolchain.js through winget.
			   The card never invents a package id: it posts CATALOG ids to the
			   host route, which maps them and pins `--exact --source winget`.
			   Rows already present are shown but never re-installed — a toolchain
			   provided by LLVM/WinLibs arrives as state 'external', which cannot
			   even be ticked, so an upgrade can never touch it. */
			var toolRows = toolsData !== null && Array.isArray(toolsData.tools) ? toolsData.tools : [];
			var wingetOk = !!(toolsData !== null && toolsData.winget && toolsData.winget.ok);
			/* The job lives on the HOST and keeps running long after the POST has
			   returned, so "busy" must be derived from the JOB, not from the request.
			   Keying the buttons off the POST alone re-enabled them the instant the
			   host answered 202 — which is precisely how a second click could land on
			   an already-running batch. */
			var jobRunning = toolJob !== null && toolJob.finished !== true;
			var busyNow = toolBusy || jobRunning;
			var jobById = {};
			if (toolJob !== null && Array.isArray(toolJob.results)) {
				toolJob.results.forEach(function (entry) {
					if (entry !== null && typeof entry === "object" && typeof entry.id === "string") jobById[entry.id] = entry;
				});
			}
			var activeCmd = jobRunning && typeof toolJob.current === "string" ? toolJob.current : "";
			var jobPct = jobRunning && toolJob.total > 0 ? Math.round(toolJob.done / toolJob.total * 100) : 0;
			function toolSelectable(row) {
				return wingetOk && !busyNow && (row.state === "missing" || row.state === "managed");
			}
			var toolSelCount = toolRows.filter(function (row) { return toolSel[row.id] === true; }).length;

			function loadTools() {
				setToolBusy(true);
				setToolErr("");
				return fetch(TOOLS_URL, { headers: { accept: "application/json" } })
					.then(function (res) {
						if (!res.ok) throw new Error("HTTP " + res.status);
						return res.json();
					})
					.then(function (data) {
						setToolsData(data);
						setToolsLoaded(true);
						setToolJob(data !== null && typeof data === "object" && data.job ? data.job : null);
						// Pre-tick only what is genuinely absent: anything already on the
						// machine is never re-installed by default.
						var next = {};
						var list = data !== null && typeof data === "object" && Array.isArray(data.tools) ? data.tools : [];
						list.forEach(function (row) { if (row.state === "missing") next[row.id] = true; });
						setToolSel(next);
					})
					.catch(function (err) {
						setToolsData(null);
						setToolErr(String((err && err.message) || err));
					})
					.then(function () { setToolBusy(false); });
			}

			function toggleTool(id) {
				setToolSel(function (prev) {
					var next = {};
					for (var key in prev) if (Object.prototype.hasOwnProperty.call(prev, key)) next[key] = prev[key];
					if (next[id] === true) delete next[id]; else next[id] = true;
					return next;
				});
			}

			function selectInstallable() {
				var next = {};
				toolRows.forEach(function (row) {
					if (wingetOk && (row.state === "missing" || row.state === "managed")) next[row.id] = true;
				});
				setToolSel(next);
			}

			function runTools() {
				var ids = toolRows
					.filter(function (row) { return toolSel[row.id] === true && (row.state === "missing" || row.state === "managed"); })
					.map(function (row) { return row.id; });
				if (ids.length === 0 || !wingetOk) return;
				setToolBusy(true);
				setToolErr("");
				// action 'auto': the host upgrades what winget already owns and installs
				// the rest, so one button covers both halves of the request.
				fetch(TOOLS_URL + "?action=run", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ action: "auto", ids: ids }),
				})
					// Issue #33: a non-2xx answer (e.g. a 403 fence refusal) is a JSON
					// body too — parsing it and finding no job silently ate the error.
					.then(function (res) {
						if (!res.ok) throw new Error("HTTP " + res.status);
						return res.json();
					})
					.then(function (data) { setToolJob(data !== null && typeof data === "object" && data.job ? data.job : null); })
					.catch(function (err) { setToolErr(String((err && err.message) || err)); })
					.then(function () { setToolBusy(false); });
			}

			function cancelTools() {
				// Issue #35: the host kills the whole winget process tree; the job
				// stays current (finished, cancelled) so the card can show what
				// happened, and `clear` forgets it when the view closes.
				return fetch(TOOLS_URL + "?action=cancel", { method: "POST", headers: { "content-type": "application/json" } })
					.then(function (res) {
						if (!res.ok) throw new Error("HTTP " + res.status);
						return res.json();
					})
					.then(function (data) { setToolJob(data !== null && typeof data === "object" && data.job ? data.job : null); })
					.catch(function (err) { setToolErr(String((err && err.message) || err)); });
			}

			var toolsSection = fold("sec.tools",
					toolsData === null && toolErr === "" ? E("p", { className: "gb-hint" }, t("tools.loading")) : null,
					toolErr !== "" ? E("p", { className: "gb-error" }, toolErr) : null,
					toolsData !== null && !wingetOk ? E("p", { className: "gb-error" }, t("tools.nowinget")) : null,
					toolsData !== null && !wingetOk && toolsData.winget && toolsData.winget.detail ? E("p", { className: "gb-hint" }, toolsData.winget.detail) : null,
					toolRows.length > 0 ? E("div", { className: "gb-tools" },
						/* ONE row per tool, and the row itself carries the progress: the
						   tool being worked on shows a spinner, whether it is being
						   installed or upgraded, and a sweeping bar; a finished tool keeps
						   its verdict; a failure prints its reason directly underneath, so
						   nothing has to be hunted for in a separate log area. */
						toolRows.reduce(function (acc, row) {
							var entry = jobById[row.id];
							var active = activeCmd !== "" && activeCmd === row.cmd;
							var isUpgrade = row.state === "managed";
							var badge;
							if (active) {
								badge = E("span", { className: "gb-toolState gb-st-running" },
									E("span", { className: "gb-spin" }),
									t(isUpgrade ? "tools.updating" : "tools.installing"));
							} else if (entry !== undefined) {
								/* Issue #35: the ending matters — cancelled/skipped are not
								   failures, a timeout and a wedged download are not the
								   same as winget saying no. Skipped entries are neutral. */
								var okBadge = entry.ok === true;
								var kindKey = okBadge ? "tools.resultOk"
									: entry.kind === "cancelled" ? "tools.kind.cancelled"
									: entry.kind === "skipped" ? "tools.kind.skipped"
									: entry.kind === "timeout" ? "tools.kind.timeout"
									: entry.kind === "network" ? "tools.kind.network"
									: "tools.resultFail";
								var mark = okBadge ? "✓ " : (entry.kind === "skipped" ? "– " : "✗ ");
								var stateClass = okBadge ? "gb-st-ok" : (entry.kind === "skipped" ? "gb-st-skip" : "gb-st-fail");
								badge = E("span", { className: "gb-toolState " + stateClass }, mark + t(kindKey));
							} else {
								badge = E("span", { className: "gb-toolState gb-st-" + row.state }, t("tools.state." + row.state));
							}
							acc.push(E("label", {
								key: row.id,
								className: "gb-toolRow" + (active ? " gb-rowActive" : ""),
								title: row.publisher + " · " + row.source,
							},
								E("input", {
									type: "checkbox",
									checked: toolSel[row.id] === true,
									disabled: !toolSelectable(row),
									onChange: function () { toggleTool(row.id); },
								}),
								E("span", { className: "gb-toolCmd" }, row.cmd),
								badge,
								active ? E("span", { className: "gb-toolBar" }, E("span", { className: "gb-toolBarFill" })) : null,
								E("span", { className: "gb-toolSrc" }, (row.version !== "" ? row.version + " · " : "") + (row.provider !== "" ? row.provider : row.source) + (row.admin ? " · " + t("tools.adminHint") : "")),
							));
							/* Skipped entries have nothing to explain ("cancelled before
							   this entry started") — only real verdicts print a line. */
							if (entry !== undefined && entry.ok !== true && entry.kind !== "skipped") {
								acc.push(E("p", { key: row.id + ":fail", className: "gb-toolFail" },
									t(entry.action === "upgrade" ? "tools.updating" : "tools.installing") + " — " + t("tools.resultFail") + ": " + (entry.detail || "")));
							}
							return acc;
						}, []),
					) : null,
					toolsData !== null && wingetOk ? E("div", { className: "gb-seg" },
						E("button", { type: "button", className: "gb-segBtn", disabled: busyNow, onClick: function () { loadTools(); } }, t("tools.refresh")),
						E("button", { type: "button", className: "gb-segBtn", disabled: busyNow, onClick: selectInstallable }, t("tools.selectMissing")),
						/* A running job DISABLES this button and says so — the host keeps
						   working after the POST returns, so re-enabling on the response
						   would invite a second click onto a batch already in flight. */
						E("button", {
							type: "button",
							className: "gb-segBtn" + (toolSelCount > 0 && !busyNow ? " gb-segActive" : ""),
							disabled: busyNow || toolSelCount === 0,
							onClick: runTools,
						}, busyNow ? t("tools.working") : t("tools.run")),
					) : null,
					jobRunning ? E("div", { className: "gb-stack" },
						E("div", { className: "gb-row" },
							E("span", { className: "gb-spin" }),
							E("span", { className: "gb-rowLabel" }, (activeCmd !== "" ? activeCmd + " · " : "") + t("tools.working") + ":"),
							E("span", { className: "gb-rowValue" }, toolJob.done + " / " + toolJob.total),
							/* Issue #35: how long the entry in flight has been running —
							   the difference between "slow UAC wait" and "wedged download"
							   is exactly this number. Locale-neutral 2m13s form; refreshed
							   by the 1.2s poll, so no timer of its own. */
							E("span", { className: "gb-toolElapsed" }, formatElapsed(Date.now() - (toolJob.currentSince || toolJob.startedAt || Date.now()))),
							E("button", {
								type: "button",
								className: "gb-segBtn gb-toolCancel",
								onClick: cancelTools,
							}, t("tools.cancel")),
						),
						/* The freshest winget line ("Failed to download, waiting a bit
						   and retry"): the one signal that distinguishes a wedged
						   download from a quiet UAC wait. One grey line, not a log. */
						typeof toolJob.lastOutput === "string" && toolJob.lastOutput !== "" ? E("p", { className: "gb-toolTail" }, toolJob.lastOutput) : null,
						E("div", { className: "gb-jobBar" },
							E("div", { className: "gb-jobBarFill", style: { width: jobPct + "%" } }),
						),
					) : null,
					toolJob !== null && toolJob.finished === true && toolJob.cancelled === true ? E("p", { className: "gb-hint" }, t("tools.cancelledNote")) : null,
					E("p", { className: "gb-hint" }, t("tools.hint")),
			);

			var diagnosticsSection = fold("sec.diag", E(Diagnostics, { t: t, value: value, writeField: writeField }));
			var bodyContent = E("div", { className: "gb-body" },
				modeSection,
				inlineSection,
				dialectSection,
				executorSection,
				terminalSection,
				toolsSection,
				diagnosticsSection,
				peerSection,
				error ? E("p", { className: "gb-error" }, error) : null,
			);

			if (pageView) return E("div", { className: "gb-card gb-pageCard" },
				E("div", { className: "gb-header gb-headerFlat" },
					E("span", { className: "gb-headText" },
						E("span", { className: "gb-name" }, t("title")),
						E("span", { className: "gb-desc" }, t("cardDesc")),
					),
				),
				bodyContent,
			);

			return E("li", { className: "gb-card" + (open ? " gb-open" : "") },
				E("button", {
					type: "button",
					className: "gb-header",
					"aria-expanded": open,
					onClick: function () { setOpen(!open); },
				},
					E("span", { className: "gb-headText" },
						E("span", { className: "gb-name" }, t("title")),
						E("span", { className: "gb-desc" }, t("cardDesc")),
					),
					Chevron
						? E(Chevron, { className: "gb-chevron" + (open ? " gb-chevronOpen" : "") })
						: E("span", { className: "gb-chevron" + (open ? " gb-chevronOpen" : "") }, "▾"),
				),
				open ? bodyContent : null,
			);
		}

		// ── missing-Git-Bash popup (v0.28.0, issue #11) ────────────────────────
		//
		// When no Git for Windows bash resolves, this plugin's own bash tool
		// cannot run anything (route B: the patch is purely additive — the
		// plugin no longer replaces the host executor; it adds its own bash
		// tool over a PRIVATE Git Bash executor instance, and the official
		// PowerShell executor stays untouched) — so the user must not be left
		// staring at `spawn ... ENOENT`.
		// The host prints the full report to its log and serves the same verdict
		// at /dsh-gitbash-shell/api/status; this overlay turns it into the two
		// actions the user asked for: edit the path right here, or go download
		// Git for Windows. Deliberately NO "keep something runnable" fallback:
		// an unresolved bash stays unresolved, visibly.
		var API_PATH = "dsh-gitbash-shell/api/status";
		var DISMISS_KEY = "dsh-gitbash-shell:bash-missing-dismissed";
		/** Once per client boot; sessionStorage survives a re-render, not a restart. */
		var bashPopupShown = false;

		/**
		 * better-sidebar 0.32 removed the host-side `terminalShell` setting. Its
		 * terminal tabs now take the shell from the terminal service's remembered
		 * browser preference (the same `webTerminals.selectShell` the official
		 * terminal guide uses). Keep the `adoptSidebar` contract on that channel:
		 * when the host reports a verified Git Bash, point this browser's terminal
		 * preference at it. Gated by the row's live `adoptSidebar` value, Windows
		 * only, and the optional service method; older hosts/browsers simply skip.
		 */
		function installTerminalShellAdoption(ctx, scope) {
			var service = null;
			var selected = "";
			var busy = false;
			var stopped = false;
			var lastSettingsKey = null;
			var queued = false;
			function adopt(notification) {
				if (stopped || !service || typeof service.selectShell !== "function") return;
				var value = null;
				try {
					var snap = scope && typeof scope.getSnapshot === "function" ? scope.getSnapshot() : null;
					value = snap && snap.status === "ready" && snap.value && typeof snap.value === "object" ? snap.value : null;
				} catch (error_) { value = null; }
				if (value === null) return;
				/* The scope notifies for every plugin setting. Only the selected
				   shell path and this adoption switch can affect this request. */
				var settingsKey = (value.adoptSidebar === false ? "0" : "1") + "\n" + (typeof value.bashPath === "string" ? value.bashPath : "");
				if (busy) { if (notification) queued = true; return; }
				if (settingsKey === lastSettingsKey) return;
				lastSettingsKey = settingsKey;
				if (value.adoptSidebar === false) return;
				busy = true;
				Promise.resolve(fetch(API_PATH, { headers: { accept: "application/json" } }))
					.then(function (response) {
						if (!response.ok) {
							if (response.status >= 500) lastSettingsKey = null;
							return { statusRouteError: true };
						}
						return response.json();
					})
					.then(function (data) {
						if (stopped || !data) { lastSettingsKey = null; return; }
						if (data.statusRouteError) return;
						if (data.platform !== "win32") return;
						if (data.ok !== true) { lastSettingsKey = null; return; }
						var current = null;
						try {
							var latest = scope && typeof scope.getSnapshot === "function" ? scope.getSnapshot() : null;
							current = latest && latest.status === "ready" && latest.value && typeof latest.value === "object" ? latest.value : null;
						} catch (error_) { current = null; }
						if (!current) { lastSettingsKey = null; return; }
						var currentKey = (current.adoptSidebar === false ? "0" : "1") + "\n" + (typeof current.bashPath === "string" ? current.bashPath : "");
						if (currentKey !== settingsKey) { queued = true; return; }
						if (current.adoptSidebar === false) return;
						var path = typeof data.resolved === "string" ? data.resolved : "";
						if (path === "") { lastSettingsKey = null; return; }
						if (path === selected) return;
						try { service.selectShell(path); selected = path; }
						catch (error_) { lastSettingsKey = null; /* a later settings notification can retry */ }
					})
					.catch(function () { lastSettingsKey = null; /* transient failure can retry on a later setting notification */ })
					.then(function () {
						busy = false;
						if (queued) { queued = false; adopt(); }
					});
			}
			try {
				ctx.inject(["webTerminals"], function (tctx) {
					try { service = tctx.get("webTerminals"); } catch (error_) { service = null; }
					adopt();
				});
			} catch (error_) { /* terminal service is optional */ }
			if (scope && typeof scope.subscribe === "function") {
				var unsubscribe = scope.subscribe(function () { adopt(true); });
				if (typeof ctx.effect === "function") {
					ctx.effect(function () {
						return function () {
							stopped = true;
							try { unsubscribe(); } catch (error_) { /* already disposed */ }
						};
					}, "dsh-gitbash-shell: terminal shell adoption");
				}
				adopt();
			} else {
				adopt();
			}
		}

		function readDismissed() {
			try { return window.sessionStorage.getItem(DISMISS_KEY) === "1" } catch (error_) { return false }
		}
		function rememberDismissed() {
			try { window.sessionStorage.setItem(DISMISS_KEY, "1") } catch (error_) { /* private mode */ }
		}

		function MissingBashPopup(props) {
			var t = typeof props.t === "function" ? props.t : function (key) { return key; };
			var dialectState = useState(null);
			var status = dialectState[0];
			var setStatus = dialectState[1];
			var draftState = useState("");
			var draft = draftState[0];
			var setDraft = draftState[1];
			var savedState = useState(false);
			var saved = savedState[0];
			var setSaved = savedState[1];
			var saveErrorState = useState("");
			var saveError = saveErrorState[0];
			var setSaveError = saveErrorState[1];
			var hiddenState = useState(readDismissed());
			var hidden = hiddenState[0];
			var setHidden = hiddenState[1];
			/* "Once per boot" is DECIDED in an effect, never during render: a
			   render-time flag check would make the modal vanish on the very next
			   re-render (the flag it just set). Local state owns this mount's
			   decision; the module flag stops a second mount from repeating it. */
			var decidedState = useState(false);
			var decided = decidedState[0];
			var setDecided = decidedState[1];

			useEffect(function () {
				var alive = true;
				/* Mount-relative on purpose (same discipline as dsh-ide-git): the
				   host serves the shell with <base href="./">, so a path without a
				   leading slash lands on the plugin route at the origin root AND
				   behind a prefix-stripping proxy. */
				try {
					Promise.resolve(fetch(API_PATH + "?fresh=1", { headers: { accept: "application/json" } }))
						.then(function (response) { return response.ok ? response.json() : null })
						.then(function (data) {
							if (!alive || !data || data.platform !== "win32" || data.ok !== false) return;
							if (bashPopupShown || readDismissed()) return;
							bashPopupShown = true;
							setStatus(data);
							setDecided(true);
							if (typeof data.configured === "string" && data.configured !== "") setDraft(data.configured);
						})
						.catch(function () { /* the host may be older; no popup then */ });
				} catch (error_) { /* keep silent */ }
				return function () { alive = false; };
			}, []);

			if (hidden || !decided || status === null) return null;

			var rows = Array.isArray(status.tried) ? status.tried : [];
			var close = function () { rememberDismissed(); setHidden(true); };
			var save = function () {
				setSaved(false);
				setSaveError("");
				var forms;
				try {
					var c = props.ctx;
					forms = c === undefined || c === null ? undefined : c.get("configForms");
				} catch (error_) { forms = undefined; }
				var form;
				try { form = forms && typeof forms.get === "function" ? forms.get(ROW_NAMESPACE) : undefined; } catch (error_) { form = undefined; }
				if (!form || typeof form.set !== "function") {
					/* No form seat: say so instead of pretending the save landed. */
					setSaveError(t("error") + ": " + t("bash.saveFailed"));
					return;
				}
				try {
					/* The verdict is the HOST's: `accepted === false` is a refusal and
					   must NOT read as "saved" (AGENTS §4h, silent false success). */
					Promise.resolve(form.set("bashPath", draft.trim())).then(
						function (accepted) {
							if (accepted === true) { setSaved(true); return; }
							setSaved(false);
							setSaveError(t("error") + ": " + t("bash.saveFailed"));
						},
						function (err) {
							setSaved(false);
							setSaveError(t("error") + ": " + (err && err.message ? err.message : String(err)));
						},
					);
				} catch (err) {
					setSaved(false);
					setSaveError(t("error") + ": " + (err && err.message ? err.message : String(err)));
				}
			};

			return E("div", { className: "gb-modalBackdrop", role: "dialog", "aria-modal": "true" },
				E("div", { className: "gb-modal" },
					E("div", { className: "gb-modalTitle" }, t("bashmiss.title")),
					E("p", { className: "gb-hint" }, t("bashmiss.body")),
					rows.length > 0 ? E("div", null,
						E("div", { className: "gb-rowLabel" }, t("bashmiss.tried")),
						E("ul", { className: "gb-modalList" }, rows.slice(0, 12).map(function (row, index) {
							return E("li", { key: String(index) }, (row && row.path ? row.path : "?") + " — " + (row && row.detail ? row.detail : row && row.code ? row.code : ""));
						})),
					) : null,
					E("div", { className: "gb-row" },
						E("span", { className: "gb-rowLabel" }, t("bash.label") + ":"),
						E("input", {
							className: "gb-input",
							type: "text",
							value: draft,
							placeholder: "Q:/Git/bin/bash.exe",
							onChange: function (event) { setDraft(event.target.value); setSaved(false); },
						}),
					),
					E("div", { className: "gb-seg" },
						E("button", { type: "button", className: "gb-segBtn", onClick: save }, t("bash.save")),
						saved ? E("span", { className: "gb-rowValue" }, t("bash.saved")) : null,
					),
					saveError !== "" ? E("p", { className: "gb-error" }, saveError) : null,
					E("p", { className: "gb-hint" }, t("bashmiss.where")),
					E("div", { className: "gb-seg" },
						E("button", {
							type: "button",
							className: "gb-segBtn gb-segActive",
							onClick: function () { try { window.open(status.downloadUrl || "https://git-scm.com/download/win", "_blank", "noopener") } catch (error_) { /* blocked */ } },
						}, t("bashmiss.download")),
						E("button", { type: "button", className: "gb-segBtn", onClick: close }, t("bashmiss.close")),
					),
				),
			);
		}

		// ── native right-sidebar path rescue (v0.31.0) ───────────────────────
		//
		// WHY: while the POSIX dialect is on, the conversation shows MSYS drive
		// roots (/c/Users/...), and dsh's OWN file links carry that spelling into
		// the right Sidebar. The Host resolves the path with node:path against
		// the session cwd, so '/c/Users/x' becomes '<current drive>:\c\Users\x'
		// and the preview answers "file not found". The plugin introduced that
		// spelling, so the plugin restores its meaning — at the ONE point every
		// way into the column passes through: `ctx.sidebarRight.openResource`
		// (conversation file links, tool-row line references, the file tree).
		//
		// SAFETY: the rewrite is driven by the HOST's own platform fact, never by
		// a guess: nothing is rewritten until `/api/pathmap` reports win32, so a
		// macOS/Linux Host can never see its paths translated. A path already in
		// the Host's spelling is returned unchanged, so with the dialect off the
		// wrapper is a pure pass-through. The wrapper lives on the service
		// instance and is removed with this plugin's own fiber.
		var FILE_ADDRESS_PREFIX = "dsh-resource://file/";
		var PATHMAP_URL = "dsh-gitbash-shell/api/pathmap";
		/** The Host's MSYS facts, or null until /api/pathmap has answered. */
		var pathMap = null;
		var pathMapRequested = false;

		/** Read the Host's platform + mount facts once; never blocks a click. */
		function loadPathMap() {
			if (pathMapRequested) return;
			pathMapRequested = true;
			try {
				Promise.resolve(fetch(PATHMAP_URL, { headers: { accept: "application/json" } }))
					.then(function (response) { return response && response.ok ? response.json() : null; })
					.then(function (body) {
						if (body && typeof body === "object" && typeof body.platform === "string") pathMap = body;
						else console.warn(TAG + " path map unavailable: no rewrite until the host answers");
					})
					.catch(function (error) {
						console.warn(TAG + " path map fetch failed:", error && error.message ? error.message : error);
					});
			} catch (error) {
				console.warn(TAG + " path map fetch threw:", error && error.message ? error.message : error);
			}
		}

		/** Whether the Host is a Windows one whose filesystem needs the rewrite. */
		function pathRescueActive() {
			return pathMap !== null && pathMap.platform === "win32";
		}

		/**
		 * '/c/Users/x' -> 'C:/Users/x', plus the Git Bash mounts the Host's own
		 * translation layer resolves (~, /tmp, /dev/null, /usr & friends). Mirrors
		 * src/index.js translateMsysPath WITHOUT its `$VAR` expansion: a path
		 * rendered in the transcript is text, not a shell word.
		 */
		function msysToHostPath(value, env) {
			if (typeof value !== "string" || value === "") return value;
			var facts = env || {};
			if (facts.home && (value === "~" || value.slice(0, 2) === "~/")) {
				return value === "~" ? facts.home : facts.home + "/" + value.slice(2);
			}
			var drive = /^\/([a-z])\/(.*)$/i.exec(value);
			if (drive) return drive[1].toUpperCase() + ":/" + drive[2];
			var bare = /^\/([a-z])$/i.exec(value);
			if (bare) return bare[1].toUpperCase() + ":/";
			if (value === "/dev/null") return "\\\\.\\NUL";
			if (facts.tmpDir && (value === "/tmp" || value.slice(0, 5) === "/tmp/")) {
				return value === "/tmp" ? facts.tmpDir : facts.tmpDir + value.slice(4);
			}
			if (facts.gitRoot && facts.mounts) {
				var mounts = facts.mounts;
				for (var mount in mounts) {
					if (!Object.prototype.hasOwnProperty.call(mounts, mount)) continue;
					if (value === mount || value.slice(0, mount.length + 1) === mount + "/") {
						return facts.gitRoot + "/" + mounts[mount] + (value === mount ? "" : value.slice(mount.length));
					}
				}
			}
			return value;
		}

		/** Component-encode one path segment, keeping ':' literal for drive letters. */
		function encodeAddressSegment(segment) {
			return encodeURIComponent(segment).replace(/%3A/gi, ":");
		}

		/** Encode a '/'-separated path the way dsh's own address builder does. */
		function encodeAddressPath(path) {
			return path.split("/").map(encodeAddressSegment).join("/");
		}

		/**
		 * Rewrite one `dsh-resource://file/...` address so its path uses the
		 * Host's spelling. Anything that is not a file address, does not decode,
		 * or does not change comes back untouched — the caller then forwards the
		 * ORIGINAL string, so no URL round trip can alter a path we never
		 * translated.
		 * @param address - the resource address the Sidebar is about to open.
		 * @param env - the Host's mount facts, or null.
		 * @returns the address to open.
		 */
		function rescueFileAddress(address, env) {
			if (typeof address !== "string" || address.slice(0, FILE_ADDRESS_PREFIX.length) !== FILE_ADDRESS_PREFIX) return address;
			var tail = address.slice(FILE_ADDRESS_PREFIX.length);
			var cut = tail.search(/[?#]/);
			var suffix = cut === -1 ? "" : tail.slice(cut);
			var parts = (cut === -1 ? tail : tail.slice(0, cut)).split("/");
			var scope = parts.shift();
			if (scope !== "session" && scope !== "absolute") return address;
			var sessionId = null;
			if (scope === "session") {
				sessionId = parts.shift();
				if (sessionId === undefined || sessionId === "" || parts.length === 0) return address;
			}
			var segments;
			try {
				segments = parts.map(decodeURIComponent);
			} catch (error) {
				return address;   // a malformed escape is not ours to repair
			}
			// '//server/share' keeps an empty first segment; a UNC path is never an
			// MSYS drive root, so it is left exactly as the Host spelled it.
			if (scope === "absolute" && segments[0] === "" && segments.length > 1) return address;
			var path = scope === "absolute" ? "/" + segments.join("/") : segments.join("/");
			var translated = msysToHostPath(path, env);
			if (translated === path) return address;
			var rebuilt = scope === "session"
				? FILE_ADDRESS_PREFIX + "session/" + encodeAddressSegment(sessionId) + "/" + encodeAddressPath(translated)
				: FILE_ADDRESS_PREFIX + "absolute/" + encodeAddressPath(translated.replace(/^\/+/, ""));
			return rebuilt + suffix;
		}

		/**
		 * Wrap the navigation controller's ONE address-taking entry point. Every
		 * way into the right column calls `openResource` (or its per-session twin),
		 * so one wrapper covers the conversation links, the tool rows and the file
		 * tree at once — no dsh source is touched, and the wrapper is removed when
		 * this plugin's fiber is.
		 */
		function installPathRescue(ctx) {
			loadPathMap();
			try {
				ctx.inject(["sidebarRight"], function (sctx) {
					try {
						var controller = sctx && sctx.sidebarRight;
						if (!controller || controller.gbPathRescue === true) return;
						var openResource = controller.openResource;
						if (typeof openResource !== "function") return;
						var openResourceIn = controller.openResourceIn;
						var rescue = function (address) {
							return pathRescueActive() ? rescueFileAddress(address, pathMap) : address;
						};
						controller.openResource = function (address, options) {
							return openResource.call(this, rescue(address), options);
						};
						if (typeof openResourceIn === "function") {
							controller.openResourceIn = function (sessionId, address, options) {
								return openResourceIn.call(this, sessionId, rescue(address), options);
							};
						}
						controller.gbPathRescue = true;
						var restore = function () {
							try {
								controller.openResource = openResource;
								if (typeof openResourceIn === "function") controller.openResourceIn = openResourceIn;
								delete controller.gbPathRescue;
							} catch (error) { /* a frozen instance keeps the wrapper; harmless */ }
						};
						if (typeof sctx.effect === "function") {
							sctx.effect(function () { return restore; }, "dsh-gitbash-shell: sidebar path rescue");
						}
											} catch (error) {
						console.warn(TAG + " right-sidebar path rescue failed:", error && error.message ? error.message : error);
					}
				});
			} catch (error) {
				console.warn(TAG + " right-sidebar path rescue wiring failed:", error && error.message ? error.message : error);
			}
		}

		// ── plugin ────────────────────────────────────────────────────────────

		exports.name = "dsh-gitbash-shell/client";

		/**
		 * Required client services are hard-injected; the settings face is
		 * acquired OPTIONALLY (a missing configForms on a stripped-down host
		 * must not take the card down with it).
		 */
		exports.inject = ["locale", "slots"];

		exports.apply = function (ctx) {
			// The settings face: one ConfigForm per live profile entry; the form
			// key is the row id "gitbash-shell" (contract: getSnapshot/set/unset).
			var scope = null;

			try {
				ctx.inject(["configForms"], function (fctx) {
					try {
						var forms = fctx && fctx.configForms;
						if (forms && typeof forms.get === "function") {
							scope = forms.get(ROW_NAMESPACE);
							if (scope) {
								try { installTerminalShellAdoption(ctx, scope); } catch (error) {
									console.warn(TAG + " terminal shell adoption wiring failed:", error && error.message ? error.message : error);
								}
							}
						}
					} catch (error) {
						console.warn(TAG + " configForms acquisition failed:", error && error.message ? error.message : error);
					}
				});
			} catch (error) {
				console.warn(TAG + " configForms wiring failed:", error && error.message ? error.message : error);
			}
			/* The card's only copy entry point: a live lookup, never a captured
			   dictionary — the language preference switches without a reload. */
			var t = translatorOf(ctx);

			ctx.effect(function () {
				var disposers = [ensureStyles()];
				try {
					/* Every shipped dictionary rides the DSH locale registry, so host-side
					   consumers read the same copy the card does; a missing service simply
					   means the card is the only reader. */
					var disposeDict = copy.register(ctx);
					if (typeof disposeDict === "function") disposers.push(disposeDict);
				} catch (error) {
					console.warn(TAG + " dictionary registration failed:", error && error.message ? error.message : error);
				}
				return function () {
					for (var i = 0; i < disposers.length; i++) {
						try {
							if (typeof disposers[i] === "function") disposers[i]();
						} catch (error) { /* best effort */ }
					}
				};
			}, "dsh-gitbash-shell: styles, dictionaries");

			// Guarded registration (the dsh-better-workspace pattern): a thrown
			// register degrades this one seat, never the plugin fiber.
			try {
				var slots = ctx.slots;
				if (!slots || typeof slots.inject !== "function") {
					console.warn(TAG + " slots service unavailable; settings card idle");
					return;
				}
				var injected = function () {
					// The inject factory's returned members become the component's
					// props: the bound settings scope AND the ctx (used to reach
					// configForms for the peer-gated dedupe row) ride here as PLAIN
					// members (top-level options fields do NOT reach the component).
					return { scope: scope, ctx: ctx };
				};
				// The Plugins page's bundle configuration seat, keyed by the PACKAGE
				// name. Each inject waits for its own slot declaration.
				/* Root-level popup seat: rendered regardless of which page is open,
				   which is the point — the user may never open settings. */
				slots.inject("shell.overlay", function () {
					return slots.register({
						name: "shell.overlay",
						id: "gitbash-shell:bash-missing",
						locale: NS,
						inject: injected,
					}, function MissingBashPopupWithLocale(props) {
						return E(LocaleLive, { ctx: ctx, t: t, cardProps: props, popup: true });
					});
				});
				slots.inject("plugins.bundle.config", function () {
					return slots.register({
						name: "plugins.bundle.config",
						key: "dsh-gitbash-shell",
						locale: NS,
						inject: injected,
					}, function BundleConfigWithBoundary(props) {
						/* Same LocaleLive wrap: the plugin's 21-tag
						   dictionary wins over the catalog's zh/en t seat. */
						return E(LocaleLive, { ctx: ctx, t: t, cardProps: props });
					});
				});
			} catch (error) {
				console.warn(TAG + " settings card registration failed:", error && error.message ? error.message : error);
			}

			// The native right Sidebar consumes the very dialect this card gates,
			// so the rescue is armed on the same mount — and independently of the
			// card, which must never be taken down by it.
			installPathRescue(ctx);
		};

		return module.exports;
	},
});
