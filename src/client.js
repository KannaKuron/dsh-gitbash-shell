/**
 * dsh-gitbash-shell — browser half (hand-written ModuleLoader bundle).
 *
 * Settings and shell diagnostics for the plugins.bundle.config slot.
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
			"title": "Git Bash",
			"cardDesc": "执行器、终端和工具设置",
			"state.on": "已启用",
			"state.off": "已关闭",
			"switch.on": "启用",
			"switch.off": "停用",
			"error": "写入失败",
			"sec.mode": "模式",
			"sec.inline": "行内工具",
			"sec.executor": "执行器",
			"sec.peer": "插件联动",
			"sec.terminal": "终端",
			"bashmiss.title": "找不到 Git Bash —— 命令无法执行",
			"bashmiss.body": "本插件只用 Git for Windows 自带的 bash(不接受 WSL、MSYS2、Cygwin 的 bash),也不会回退到 PowerShell/cmd —— 所以这里只报错,不偷偷换一个能跑的顶上。请在下面填写 bash.exe 的完整路径,或先安装 Git for Windows。",
			"bashmiss.tried": "按顺序探测过这些位置(都被拒绝):",
			"bashmiss.download": "去下载 Git for Windows",
			"bashmiss.where": "也可以稍后到「设置 → 插件 → dsh-gitbash-shell」的「Git Bash 路径」里填写;host 启动日志里有同一份探测清单。",
			"bashmiss.close": "关闭",
			"term.label": "自动接管侧栏终端",
			"term.hint": "默认开启:Windows 上把官方「新建终端」的 shell 自动设成探测到的 Git Bash(写进官方 terminal-controller 行的配置,由官方配置编辑器落盘)——没有这一项时,dsh 会按环境默认 shell 启动终端,而 PATH 里的 bash 常常是 WSL 启动器,于是新终端跑的是 Ubuntu。只在该行**没有**自己的 shell 时才写;你已经手动指定过别的 shell 就绝不覆盖,只会在宿主日志里提示。新终端立即生效,已打开的终端保持原样。 注意:关掉这个开关只会阻止**以后**的自动写入,不会删除已经写进 profile 配置的 shell 字段 —— 要彻底恢复原样,请把 profile 的 patch 里 terminal-controller 行的 shell 字段删掉再重启 DSH。",
			"eol.label": "Git 行尾(与 Linux 一致)",
			"eol.hint": "模型跑的 git 命令按 Linux 行为:core.autocrlf=input、core.eol=lf。你自己终端的 git 与仓库里的 .gitattributes 都不受影响。",
			"bash.label": "Git Bash 路径",
			"bash.hint": "填写 Git for Windows 的 bash.exe 完整路径；留空则自动检测默认安装位置和 PATH。",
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
			"sec.diag": "诊断",
			"diag.unknown": "未知",
			"diag.access": "权限",
			"diag.tools": "注册数 / 根工具可见数（按 Agent）",
			"diag.jobs": "任务（运行 / 结束）",
			"diag.copy": "复制脱敏报告",
			"diag.copied": "已复制",
			"diag.failed": "复制失败",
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
			"experimental.label": "Windows Git Bash 访问保护",
			"experimental.hint": "默认开启：仅在 danger-full-access 模式下运行 Git Bash。访问受限或模式不明时拒绝启动。关闭后 Bash 将以 UNCONFINED 模式运行，不限制文件写入。",
			"gptc.label": "全局 PTC SDK（重启后生效）",
			"gptc.hint": "默认关闭。写入 profile patch：root executor 切换为 PTC（native 关、ptc 开），未显式挂 scoped native executor 的 agent 通过 run_code SDK 调用工具；SDK 含 Git Bash，无独立 pwsh。重启 DSH 后生效。不支持 preset-minimal：其 complete persona 会抹掉 SDK，需自行维护 preset 覆盖。关闭、禁用或卸载时只撤回本开关写入且未被改过的行；用户手写或后来修改（含注释）的行保留。",
			"gptc.manualHint": "注意：关闭后若 PTC 仍生效，说明 profile patch 里的两个 executor 行被修改并保留了下来；请检查这两行，或查看宿主日志中的 kept-user-choice / lifted-partial。",
			"pwsh.label": "pwsh 工具(官方 PowerShell)",
			"pwsh.hint": "默认关闭:开启后宿主官方的 pwsh 工具对会话可见——它是真正的 PowerShell(官方解析器自动优先 PowerShell 7),可直接用于 Windows 原生操作(注册表/服务/WMI)。关闭(默认)时该工具被隐藏,主机保持 bash 优先。无需安装任何额外组件;旧 PowerShell 7 旁路工具已随新架构退役。命令仍然首选 bash 工具。  ⚠ 工具面可见性：保存后需重启 DSH 才会在运行中会话更新；不会中途丢工具。",
		};

		var en = {
			"title": "Git Bash",
			"cardDesc": "Executor, terminal and tool settings",
			"state.on": "Enabled",
			"state.off": "Disabled",
			"switch.on": "Enable",
			"switch.off": "Disable",
			"error": "write failed",
			"sec.mode": "Mode",
			"sec.inline": "Inline tools",
			"sec.executor": "Executor",
			"sec.peer": "Plugin integrations",
			"sec.terminal": "Terminal",
			"bashmiss.title": "Git Bash not found — commands cannot run",
			"bashmiss.body": "This plugin only accepts the bash shipped with Git for Windows (WSL, MSYS2 and Cygwin bash are refused) and never falls back to PowerShell/cmd — so it reports the failure instead of quietly swapping in something runnable. Enter the full path to bash.exe below, or install Git for Windows first.",
			"bashmiss.tried": "Probed these locations in order (all rejected):",
			"bashmiss.download": "Download Git for Windows",
			"bashmiss.where": "You can also fill this in later under Settings → Plugins → dsh-gitbash-shell → “Git Bash path”; the host startup log carries the same probe list.",
			"bashmiss.close": "Close",
			"term.label": "Adopt the sidebar terminal",
			"term.hint": "On by default: on Windows the official “new terminal” shell is set to the detected Git Bash (written into the official terminal-controller row through the official config editor). Without it dsh starts the terminal with the environment default shell, and PATH's bash is often the WSL launcher — so the new terminal runs Ubuntu. It only writes when that row has NO shell of its own; an explicit choice is never overwritten, it just gets a host-log line. New terminals pick it up immediately, already-open ones keep their shell. Note: turning this switch off only stops FUTURE writes — it does not remove a shell field already written into the profile config. To restore the original exactly, delete the shell field from the terminal-controller row in the profile patch and restart DSH.",
			"eol.label": "Git line endings (Linux match)",
			"eol.hint": "Git commands the model runs behave like Linux: core.autocrlf=input, core.eol=lf. Your own terminal's git and a repository's .gitattributes are unaffected.",
			"bash.label": "Git Bash path",
			"bash.hint": "Enter the full path to bash.exe from Git for Windows, or leave blank to check the default locations and PATH.",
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
			"sec.diag": "Diagnostics",
			"diag.unknown": "Unknown",
			"diag.access": "Access",
			"diag.tools": "Registered / visible at root (agent counts)",
			"diag.jobs": "Jobs (running / finished)",
			"diag.copy": "Copy redacted report",
			"diag.copied": "Copied",
			"diag.failed": "Copy failed",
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
			"experimental.label": "Windows Git Bash access guard",
			"experimental.hint": "On by default. Git Bash runs only in danger-full-access mode. Restricted or unknown modes are refused. Turning this off restores UNCONFINED Bash without file-write restrictions.",
			"gptc.label": "Global PTC SDK (restart to apply)",
			"gptc.hint": "Off by default. Writes the profile patch: native off and ptc on, so agents without an explicitly scoped native executor use the run_code SDK, with Git Bash and no separate pwsh. Takes effect after a DSH restart. preset-minimal is NOT supported: its complete persona erases the SDK; maintain your own preset override for minimal. OFF, disable, or uninstall lifts only rows written by this switch and left unchanged; handwritten or later-edited rows, including comments, are preserved.",
			"gptc.manualHint": "Note: if PTC still runs after OFF, the two executor rows in the profile patch were edited and kept; inspect those rows or the kept-user-choice / lifted-partial entries in the host log.",
			"pwsh.label": "pwsh tool (official PowerShell)",
			"pwsh.hint": "Off by default: when on, the host's official pwsh tool becomes visible to sessions — REAL PowerShell (the official resolver prefers PowerShell 7 automatically) for Windows-native work (registry/services/WMI). Off (the default) hides it and keeps the host bash-first. Nothing extra to install; the retired PowerShell 7 side-channel tool is gone. Commands still prefer the bash tool.  ⚠ Tool-face visibility: a saved change reaches a running session only after a DSH restart; tools are never dropped mid-session.",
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
				"title": "Git Bash",
				"cardDesc": "إعدادات المُشغّل والطرفية والأدوات",
				"state.on": "مُفعَّلة",
				"state.off": "مُعطَّلة",
				"switch.on": "تفعيل",
				"switch.off": "تعطيل",
				"error": "فشل الكتابة",
				"sec.mode": "الوضع",
				"sec.inline": "الأدوات المضمنة",
				"sec.executor": "المنفّذ",
				"sec.peer": "تكامل الإضافات",
				"sec.terminal": "الطرفية",
				"bashmiss.title": "لم يُعثر على Git Bash — لا يمكن تنفيذ الأوامر",
				"bashmiss.body": "هذه الإضافة تقبل فقط bash المرفق مع Git for Windows (ولا تقبل bash الخاص بـ WSL أو MSYS2 أو Cygwin)، ولا ترجع أبدًا إلى PowerShell/cmd — لذلك تُبلغ عن الفشل بدل استبداله بصمت. أدخل المسار الكامل لـ bash.exe أدناه أو ثبّت Git for Windows أولًا.",
				"bashmiss.tried": "تم فحص هذه المواقع بالترتيب (ورُفضت جميعها):",
				"bashmiss.download": "تنزيل Git for Windows",
				"bashmiss.where": "يمكنك أيضًا تعبئة هذا لاحقًا من «الإعدادات → الإضافات → dsh-gitbash-shell → مسار Git Bash»؛ وسجل تشغيل المضيف يحمل نفس قائمة الفحص.",
				"bashmiss.close": "إغلاق",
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
				"sec.diag": "التشخيص",
				"diag.unknown": "غير معروف",
				"diag.access": "الصلاحيات",
				"diag.tools": "المسجّل / الظاهر في الجذر (عدد الوكلاء)",
				"diag.jobs": "المهام (جارية / منتهية)",
				"diag.copy": "نسخ التقرير المنقّح",
				"diag.copied": "تم النسخ",
				"diag.failed": "تعذّر النسخ",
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
			"experimental.label": "حماية الوصول إلى Git Bash في Windows",
			"experimental.hint": "مفعّلة افتراضيًا. لا يعمل Git Bash إلا في وضع danger-full-access، ويُرفض تشغيله إذا كان الوصول مقيّدًا أو غير معلوم. تعطيل الحماية يعيد Bash إلى وضع UNCONFINED دون قيود على كتابة الملفات.",
			"gptc.label": "PTC SDK العام (يسري بعد إعادة التشغيل)",
			"gptc.hint": "معطّل افتراضيًا. يكتب في profile patch: إيقاف native وتشغيل ptc، بحيث يستخدم العملاء دون native executor محدد النطاق run_code SDK مع Git Bash ودون pwsh مستقل. يسري بعد إعادة تشغيل DSH. لا يدعم preset-minimal: فـ complete persona يمحو SDK؛ صُن تجاوز preset الخاص بك لـ minimal. عند الإيقاف أو التعطيل أو الإزالة، تُسحب فقط الصفوف التي كتبها هذا المفتاح ولم تتغير؛ أما الصفوف المكتوبة يدويًا أو المعدلة لاحقًا، بما فيها التعليقات، فتبقى.",
			"gptc.manualHint": "ملاحظة: إذا ظل PTC يعمل بعد الإيقاف، فهذا يعني أن صفّي executor في profile patch قد عُدّلا واحتُفظ بهما؛ افحص هذين الصفين أو ابحث عن kept-user-choice / lifted-partial في سجل المضيف.",
			"pwsh.label": "أداة pwsh (PowerShell الرسمية)",
			"pwsh.hint": "مُعطَّلة افتراضيًا: عند التفعيل تصبح أداة pwsh الرسمية للمضيف مرئية للجلسات — وهي PowerShell حقيقية (يفضِّل المُحلِّل الرسمي PowerShell 7 تلقائيًا) لأعمال Windows الأصلية (السجل/الخدمات/WMI). وعند الإيقاف (الافتراضي) تُخفى الأداة ويبقى المضيف يفضِّل bash. لا حاجة لتثبيت أي شيء إضافي؛ أداة PowerShell 7 الجانبية القديمة أُوقفت مع المعمارية الجديدة. مرِّر الأوامر عبر أداة bash كالمعتاد.",
			},
			/* locale: de */
			"de": {
				"title": "Git Bash",
				"cardDesc": "Einstellungen für Ausführung, Terminal und Werkzeuge",
				"state.on": "Aktiviert",
				"state.off": "Deaktiviert",
				"switch.on": "Aktivieren",
				"switch.off": "Deaktivieren",
				"error": "Schreiben fehlgeschlagen",
				"sec.mode": "Modus",
				"sec.inline": "Inline-Werkzeuge",
				"sec.executor": "Executor",
				"sec.peer": "Plugin-Integrationen",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Git Bash nicht gefunden — Befehle können nicht laufen",
				"bashmiss.body": "Dieses Plugin akzeptiert nur die mit Git for Windows gelieferte bash (WSL-, MSYS2- und Cygwin-bash werden abgelehnt) und fällt nie auf PowerShell/cmd zurück — es meldet den Fehler, statt still etwas Lauffähiges einzusetzen. Trage unten den vollständigen Pfad zu bash.exe ein oder installiere zuerst Git for Windows.",
				"bashmiss.tried": "Der Reihe nach geprüft (alle abgelehnt):",
				"bashmiss.download": "Git for Windows herunterladen",
				"bashmiss.where": "Du kannst das später auch unter „Einstellungen → Plugins → dsh-gitbash-shell → Git-Bash-Pfad“ eintragen; das Startprotokoll des Hosts enthält dieselbe Liste.",
				"bashmiss.close": "Schließen",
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
				"sec.diag": "Diagnose",
				"diag.unknown": "Unbekannt",
				"diag.access": "Zugriff",
				"diag.tools": "Registriert / auf oberster Ebene sichtbar (Agenten)",
				"diag.jobs": "Aufträge (laufend / beendet)",
				"diag.copy": "Bereinigten Bericht kopieren",
				"diag.copied": "Kopiert",
				"diag.failed": "Kopieren fehlgeschlagen",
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
			"experimental.label": "Zugriffsschutz für Git Bash unter Windows",
			"experimental.hint": "Standardmäßig aktiv. Git Bash startet nur im Modus danger-full-access, nicht bei eingeschränktem oder unbekanntem Zugriff. Ohne Schutz läuft Bash im Modus UNCONFINED ohne Schreibbeschränkungen.",
			"gptc.label": "Globales PTC SDK (nach Neustart wirksam)",
			"gptc.hint": "Standardmäßig aus. Schreibt in den Profile-Patch: native aus und ptc an; Agents ohne explizit begrenzten nativen Executor nutzen das run_code SDK mit Git Bash und ohne separates pwsh. Wirksam nach einem DSH-Neustart. preset-minimal wird NICHT unterstützt: dessen complete persona löscht das SDK; pflege für minimal einen eigenen Preset-Override. Aus, Deaktivieren oder Deinstallieren entfernt nur unveränderte Zeilen dieses Schalters; handgeschriebene oder später bearbeitete Zeilen, einschließlich Kommentaren, bleiben erhalten.",
			"gptc.manualHint": "Hinweis: Läuft PTC nach dem Ausschalten weiter, wurden die beiden Executor-Zeilen im Profile-Patch bearbeitet und behalten; prüfe diese Zeilen oder kept-user-choice / lifted-partial im Host-Log.",
			"pwsh.label": "pwsh-Werkzeug (offizielles PowerShell)",
			"pwsh.hint": "Standardmäßig aus: Beim Einschalten wird das offizielle pwsh-Werkzeug des Hosts für Sitzungen sichtbar — ECHTES PowerShell (der offizielle Resolver bevorzugt PowerShell 7 automatisch) für Windows-natives Arbeiten (Registry/Dienste/WMI). Im Aus-Zustand (der Standard) bleibt es verborgen und der Host bleibt bash-first. Nichts zusätzlich zu installieren; das alte PowerShell-7-Seitenkanal-Werkzeug ist mit der neuen Architektur entfallen. Befehle laufen weiterhin bevorzugt über das bash-Werkzeug.",
			},
			/* locale: fr */
			"fr": {
				"title": "Git Bash",
				"cardDesc": "Paramètres d’exécution, du terminal et des outils",
				"state.on": "Activé",
				"state.off": "Désactivé",
				"switch.on": "Activer",
				"switch.off": "Désactiver",
				"error": "échec de l'écriture",
				"sec.mode": "Mode",
				"sec.inline": "Outils en ligne",
				"sec.executor": "Exécuteur",
				"sec.peer": "Intégrations de plugins",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Git Bash introuvable — les commandes ne peuvent pas s'exécuter",
				"bashmiss.body": "Ce plugin n'accepte que le bash fourni avec Git for Windows (les bash WSL, MSYS2 et Cygwin sont refusés) et ne retombe jamais sur PowerShell/cmd : il signale la panne au lieu de substituer discrètement un shell utilisable. Saisissez ci-dessous le chemin complet de bash.exe, ou installez d'abord Git for Windows.",
				"bashmiss.tried": "Emplacements testés dans l'ordre (tous refusés) :",
				"bashmiss.download": "Télécharger Git for Windows",
				"bashmiss.where": "Vous pourrez aussi le renseigner plus tard dans « Paramètres → Plugins → dsh-gitbash-shell → Chemin Git Bash » ; le journal de démarrage de l'hôte contient la même liste.",
				"bashmiss.close": "Fermer",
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
				"sec.diag": "Diagnostic",
				"diag.unknown": "Inconnu",
				"diag.access": "Accès",
				"diag.tools": "Enregistrés / visibles à la racine (agents)",
				"diag.jobs": "Tâches (en cours / terminées)",
				"diag.copy": "Copier le rapport expurgé",
				"diag.copied": "Copié",
				"diag.failed": "Échec de la copie",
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
			"experimental.label": "Protection des accès à Git Bash sous Windows",
			"experimental.hint": "Activée par défaut. Git Bash ne démarre qu’en mode danger-full-access. Tout accès restreint ou indéterminé est refusé. Désactiver la protection rétablit Bash en mode UNCONFINED, sans restriction d’écriture de fichiers.",
			"gptc.label": "SDK PTC global (après redémarrage)",
			"gptc.hint": "Désactivé par défaut. Écrit dans le patch de profil : native désactivé et ptc activé ; les agents sans exécuteur natif explicitement limité utilisent le SDK run_code, avec Git Bash et sans pwsh séparé. Effet après redémarrage de DSH. preset-minimal n’est PAS pris en charge : sa persona complete efface le SDK ; conservez votre propre dérogation de preset pour minimal. Désactivation ou désinstallation ne retire que les lignes écrites par ce commutateur et restées inchangées ; les lignes manuscrites ou modifiées ensuite, commentaires compris, sont conservées.",
			"gptc.manualHint": "Remarque : si PTC reste actif après la désactivation, les deux lignes executor du patch de profil ont été modifiées et conservées ; vérifiez ces lignes ou kept-user-choice / lifted-partial dans le journal de l’hôte.",
			"pwsh.label": "Outil pwsh (PowerShell officiel)",
			"pwsh.hint": "Désactivé par défaut : activé, l'outil pwsh officiel de l'hôte devient visible pour les sessions — du VRAI PowerShell (le résolveur officiel préfère automatiquement PowerShell 7) pour le travail Windows natif (registre/services/WMI). Désactivé (défaut), il reste masqué et l'hôte garde bash en priorité. Rien à installer ; l'ancien outil PowerShell 7 en parallèle a été retiré avec la nouvelle architecture. Passez toujours par l'outil bash en premier.",
			},
			/* locale: hi */
			"hi": {
				"title": "Git Bash",
				"cardDesc": "निष्पादक, टर्मिनल और टूल की सेटिंग",
				"state.on": "सक्षम",
				"state.off": "अक्षम",
				"switch.on": "सक्षम करें",
				"switch.off": "अक्षम करें",
				"error": "लिखना विफल रहा",
				"sec.mode": "मोड",
				"sec.inline": "इनलाइन टूल्स",
				"sec.executor": "एक्ज़ीक्यूटर",
				"sec.peer": "प्लगइन एकीकरण",
				"sec.terminal": "टर्मिनल",
				"bashmiss.title": "Git Bash नहीं मिला — कमांड नहीं चल सकतीं",
				"bashmiss.body": "यह प्लगइन केवल Git for Windows के साथ आने वाले bash को स्वीकार करता है (WSL, MSYS2 और Cygwin का bash अस्वीकार है) और कभी PowerShell/cmd पर नहीं लौटता — इसलिए यह विफलता बताता है, चुपचाप कोई चलने वाला शेल नहीं लगाता। नीचे bash.exe का पूरा पाथ भरें, या पहले Git for Windows इंस्टॉल करें।",
				"bashmiss.tried": "इन स्थानों को क्रम से जाँचा गया (सभी अस्वीकृत):",
				"bashmiss.download": "Git for Windows डाउनलोड करें",
				"bashmiss.where": "बाद में «सेटिंग्स → प्लगइन → dsh-gitbash-shell → Git Bash पाथ» में भी भर सकते हैं; होस्ट स्टार्टअप लॉग में वही सूची है।",
				"bashmiss.close": "बंद करें",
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
				"sec.diag": "निदान",
				"diag.unknown": "अज्ञात",
				"diag.access": "अनुमति",
				"diag.tools": "पंजीकृत / रूट पर दिखाई देने वाले (एजेंट संख्या)",
				"diag.jobs": "कार्य (चल रहे / समाप्त)",
				"diag.copy": "संवेदनशील डेटा रहित रिपोर्ट कॉपी करें",
				"diag.copied": "कॉपी किया",
				"diag.failed": "कॉपी विफल",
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
			"experimental.label": "Windows पर Git Bash की पहुँच सुरक्षा",
			"experimental.hint": "डिफ़ॉल्ट रूप से चालू। Git Bash केवल danger-full-access मोड में चलता है। सीमित या अज्ञात पहुँच पर यह शुरू नहीं होता। बंद करने पर Bash फिर से UNCONFINED मोड में चलता है और फ़ाइल लिखने पर कोई रोक नहीं होती।",
			"gptc.label": "ग्लोबल PTC SDK (रीस्टार्ट के बाद लागू)",
			"gptc.hint": "डिफ़ॉल्ट रूप से बंद। profile patch में native बंद और ptc चालू लिखता है, जिससे स्पष्ट scoped native executor न रखने वाले agents run_code SDK का उपयोग करें; SDK में Git Bash है, अलग pwsh नहीं। DSH रीस्टार्ट के बाद लागू होता है। preset-minimal समर्थित नहीं है: उसका complete persona SDK मिटा देता है; minimal के लिए अपना preset override बनाए रखें। बंद, अक्षम या अनइंस्टॉल करने पर केवल इस स्विच द्वारा लिखी गई अपरिवर्तित पंक्तियाँ हटती हैं; हस्तलिखित या बाद में बदली गई पंक्तियाँ, टिप्पणियों सहित, सुरक्षित रहती हैं।",
			"gptc.manualHint": "ध्यान दें: बंद करने के बाद भी PTC चालू रहे, तो profile patch की दो executor पंक्तियाँ बदली गई हैं और रखी गई हैं; उन पंक्तियों या होस्ट लॉग में kept-user-choice / lifted-partial की जाँच करें।",
			"pwsh.label": "pwsh टूल (आधिकारिक PowerShell)",
			"pwsh.hint": "डिफ़ॉल्ट रूप से बंद: चालू करने पर होस्ट का आधिकारिक pwsh टूल सत्रों के लिए दिखाई देता है — असली PowerShell (आधिकारिक रिज़ॉल्वर स्वतः PowerShell 7 को प्राथमिकता देता है), Windows-नेटिव काम (रजिस्ट्री/सेवाएँ/WMI) के लिए सीधे उपयोगी। बंद (डिफ़ॉल्ट) रहने पर यह छिपा रहता है और होस्ट bash-प्राथमिकता बनाए रखता है। कुछ भी अतिरिक्त इंस्टॉल करने की ज़रूरत नहीं; पुराना PowerShell 7 साइड-चैनल टूल नए आर्किटेक्चर के साथ सेवामुक्त हो गया। कमांड अब भी पहले bash टूल से चलाएँ।",
			},
			/* locale: id */
			"id": {
				"title": "Git Bash",
				"cardDesc": "Pengaturan eksekutor, terminal, dan alat",
				"state.on": "Aktif",
				"state.off": "Nonaktif",
				"switch.on": "Aktifkan",
				"switch.off": "Nonaktifkan",
				"error": "gagal menulis",
				"sec.mode": "Mode",
				"sec.inline": "Alat inline",
				"sec.executor": "Eksekutor",
				"sec.peer": "Integrasi plugin",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Git Bash tidak ditemukan — perintah tidak bisa jalan",
				"bashmiss.body": "Plugin ini hanya menerima bash bawaan Git for Windows (bash WSL, MSYS2 dan Cygwin ditolak) dan tidak pernah mundur ke PowerShell/cmd — jadi ia melaporkan kegagalan alih-alih diam-diam memasang shell lain. Isi path lengkap bash.exe di bawah, atau pasang Git for Windows dulu.",
				"bashmiss.tried": "Diperiksa berurutan (semua ditolak):",
				"bashmiss.download": "Unduh Git for Windows",
				"bashmiss.where": "Bisa juga diisi nanti di «Setelan → Plugin → dsh-gitbash-shell → Path Git Bash»; log mulai host memuat daftar yang sama.",
				"bashmiss.close": "Tutup",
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
				"sec.diag": "Diagnostik",
				"diag.unknown": "Tidak diketahui",
				"diag.access": "Akses",
				"diag.tools": "Terdaftar / terlihat di akar (jumlah agen)",
				"diag.jobs": "Tugas (berjalan / selesai)",
				"diag.copy": "Salin laporan tersaring",
				"diag.copied": "Disalin",
				"diag.failed": "Gagal menyalin",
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
			"experimental.label": "Perlindungan akses Git Bash di Windows",
			"experimental.hint": "Aktif secara default. Git Bash hanya berjalan dalam mode danger-full-access. Akses terbatas atau tidak diketahui ditolak. Jika dimatikan, Bash kembali ke mode UNCONFINED tanpa batasan penulisan berkas.",
			"gptc.label": "PTC SDK global (berlaku setelah mulai ulang)",
			"gptc.hint": "Nonaktif secara default. Menulis ke profile patch: native mati dan ptc aktif, sehingga agen tanpa native executor tercakup eksplisit memakai run_code SDK dengan Git Bash dan tanpa pwsh terpisah. Berlaku setelah DSH dimulai ulang. preset-minimal TIDAK didukung: complete persona-nya menghapus SDK; kelola override preset sendiri untuk minimal. Saat dimatikan, dinonaktifkan, atau dicopot, hanya baris yang ditulis sakelar ini dan belum diubah yang ditarik; baris tulisan tangan atau yang diubah kemudian, termasuk komentar, tetap dipertahankan.",
			"gptc.manualHint": "Catatan: jika PTC masih aktif setelah dimatikan, kedua baris executor di profile patch telah diubah dan dipertahankan; periksa baris tersebut atau kept-user-choice / lifted-partial di log host.",
			"pwsh.label": "Alat pwsh (PowerShell resmi)",
			"pwsh.hint": "Nonaktif secara default: saat aktif, alat pwsh resmi milik host menjadi terlihat bagi sesi — PowerShell ASLI (resolver resmi otomatis memilih PowerShell 7) untuk kerja native Windows (registry/layanan/WMI). Nonaktif (default) menyembunyikannya dan host tetap bash-first. Tidak perlu menginstal apa pun; alat samping PowerShell 7 yang lama sudah dipensiunkan bersama arsitektur baru. Jalankan perintah tetap lewat alat bash terlebih dahulu.",
			},
			/* locale: it */
			"it": {
				"title": "Git Bash",
				"cardDesc": "Impostazioni di esecuzione, terminale e strumenti",
				"state.on": "Attivato",
				"state.off": "Disattivato",
				"switch.on": "Attiva",
				"switch.off": "Disattiva",
				"error": "scrittura non riuscita",
				"sec.mode": "Modalità",
				"sec.inline": "Strumenti inline",
				"sec.executor": "Esecutore",
				"sec.peer": "Integrazioni plugin",
				"sec.terminal": "Terminale",
				"bashmiss.title": "Git Bash non trovato — i comandi non possono partire",
				"bashmiss.body": "Questo plugin accetta solo la bash fornita con Git for Windows (le bash WSL, MSYS2 e Cygwin sono rifiutate) e non ripiega mai su PowerShell/cmd: segnala il guasto invece di sostituire in silenzio una shell utilizzabile. Inserisci sotto il percorso completo di bash.exe, oppure installa prima Git for Windows.",
				"bashmiss.tried": "Posizioni provate in ordine (tutte rifiutate):",
				"bashmiss.download": "Scarica Git for Windows",
				"bashmiss.where": "Puoi anche compilarlo più tardi in «Impostazioni → Plugin → dsh-gitbash-shell → Percorso Git Bash»; il log di avvio dell'host contiene lo stesso elenco.",
				"bashmiss.close": "Chiudi",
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
				"sec.diag": "Diagnostica",
				"diag.unknown": "Sconosciuto",
				"diag.access": "Accesso",
				"diag.tools": "Registrati / visibili alla radice (agenti)",
				"diag.jobs": "Attività (in corso / concluse)",
				"diag.copy": "Copia rapporto anonimizzato",
				"diag.copied": "Copiato",
				"diag.failed": "Copia non riuscita",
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
			"experimental.label": "Protezione dell’accesso a Git Bash su Windows",
			"experimental.hint": "Attiva per impostazione predefinita. Git Bash si avvia solo in modalità danger-full-access. L’accesso limitato o sconosciuto viene rifiutato. Disattivandola, Bash torna in modalità UNCONFINED senza limiti di scrittura dei file.",
			"gptc.label": "SDK PTC globale (richiede riavvio)",
			"gptc.hint": "Disattivato per impostazione predefinita. Scrive nel patch del profilo: native disattivato e ptc attivato, così gli agent senza executor nativo esplicitamente delimitato usano l’SDK run_code con Git Bash e senza pwsh separato. Ha effetto dopo il riavvio di DSH. preset-minimal NON è supportato: la sua persona complete cancella l’SDK; mantieni un override del preset dedicato per minimal. Disattivazione o disinstallazione ritira solo le righe scritte da questo interruttore e rimaste invariate; le righe scritte a mano o modificate dopo, inclusi i commenti, sono conservate.",
			"gptc.manualHint": "Nota: se PTC resta attivo dopo lo spegnimento, le due righe executor nel patch del profilo sono state modificate e conservate; controlla quelle righe o kept-user-choice / lifted-partial nel log dell’host.",
			"pwsh.label": "Strumento pwsh (PowerShell ufficiale)",
			"pwsh.hint": "Disattivo per impostazione predefinita: quando attivo, lo strumento pwsh ufficiale dell'host diventa visibile alle sessioni — VERO PowerShell (il resolver ufficiale preferisce automaticamente PowerShell 7) per lavoro Windows nativo (registro/servizi/WMI). Disattivo (predefinito), resta nascosto e l'host resta bash-first. Nulla da installare in più; il vecchio strumento laterale PowerShell 7 è andato in pensione con la nuova architettura. Instrada comunque i comandi prima tramite lo strumento bash.",
			},
			/* locale: ja */
			"ja": {
				"title": "Git Bash",
				"cardDesc": "実行環境、ターミナル、ツールの設定",
				"state.on": "有効",
				"state.off": "無効",
				"switch.on": "有効にする",
				"switch.off": "無効にする",
				"error": "書き込みに失敗しました",
				"sec.mode": "モード",
				"sec.inline": "インラインツール",
				"sec.executor": "実行エンジン",
				"sec.peer": "プラグイン連携",
				"sec.terminal": "端末",
				"bashmiss.title": "Git Bash が見つかりません — コマンドを実行できません",
				"bashmiss.body": "本プラグインは Git for Windows 付属の bash のみを受け付け(WSL・MSYS2・Cygwin の bash は拒否)、PowerShell/cmd へフォールバックしません —— 動くシェルを黙って差し替えるのではなく、失敗として報告します。下に bash.exe のフルパスを入力するか、先に Git for Windows をインストールしてください。",
				"bashmiss.tried": "順に確認した場所(すべて拒否):",
				"bashmiss.download": "Git for Windows をダウンロード",
				"bashmiss.where": "後から「設定 → プラグイン → dsh-gitbash-shell → Git Bash パス」でも入力できます。host の起動ログにも同じ一覧があります。",
				"bashmiss.close": "閉じる",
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
				"sec.diag": "診断",
				"diag.unknown": "不明",
				"diag.access": "権限",
				"diag.tools": "登録数 / ルートでの表示数（エージェント別）",
				"diag.jobs": "ジョブ（実行中 / 終了）",
				"diag.copy": "機密情報を除いたレポートをコピー",
				"diag.copied": "コピーしました",
				"diag.failed": "コピー失敗",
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
			"experimental.label": "Windows の Git Bash アクセス保護",
			"experimental.hint": "既定でオンです。Git Bash は danger-full-access の場合のみ実行でき、アクセスが制限されている場合や不明な場合は起動しません。オフにすると Bash は UNCONFINED に戻り、ファイルへの書き込みは制限されません。",
			"gptc.label": "グローバル PTC SDK（再起動後に適用）",
			"gptc.hint": "デフォルトはオフ。profile patch に native 無効・ptc 有効を書き込み、明示的にスコープされた native executor を持たない agent が run_code SDK 経由でツールを呼び出すようにします。SDK には Git Bash が含まれ、独立した pwsh はありません。DSH の再起動後に有効になります。preset-minimal はサポート外です。complete persona が SDK を消去するため、minimal 用の preset オーバーライドは自分で維持してください。オフ・無効化・アンインストール時には、このスイッチが書き込み、その後変更されていない行だけを撤回します。手書きまたは後で編集された行（コメントを含む）は保持されます。",
			"gptc.manualHint": "注意:オフにしても PTC が有効なままなら、profile patch の 2 つの executor 行が編集されて残っています。その行、またはホストログの kept-user-choice / lifted-partial を確認してください。",
			"pwsh.label": "pwsh ツール(公式 PowerShell)",
			"pwsh.hint": "既定はオフ:オンにすると、ホスト公式の pwsh ツールがセッションから見えるようになります — 本物の PowerShell です(公式リゾルバが自動で PowerShell 7 を優先)。レジストリ/サービス/WMI など Windows ネイティブ作業にそのまま使えます。オフ(既定)では非表示のまま、ホストは bash 優先を保ちます。追加インストールは一切不要。旧 PowerShell 7 バイパスツールは新アーキテクチャで退役しました。コマンドは引き続き bash ツールを優先してください。",
			},
			/* locale: ko */
			"ko": {
				"title": "Git Bash",
				"cardDesc": "실행기, 터미널 및 도구 설정",
				"state.on": "사용",
				"state.off": "사용 안 함",
				"switch.on": "사용",
				"switch.off": "사용 안 함",
				"error": "쓰기 실패",
				"sec.mode": "모드",
				"sec.inline": "인라인 도구",
				"sec.executor": "실행기",
				"sec.peer": "플러그인 연동",
				"sec.terminal": "터미널",
				"bashmiss.title": "Git Bash를 찾을 수 없음 — 명령을 실행할 수 없습니다",
				"bashmiss.body": "이 플러그인은 Git for Windows에 포함된 bash만 허용하며(WSL·MSYS2·Cygwin bash는 거부), PowerShell/cmd로 되돌아가지 않습니다 — 실행 가능한 셸을 조용히 바꿔치기하지 않고 실패를 그대로 알립니다. 아래에 bash.exe 전체 경로를 입력하거나 먼저 Git for Windows를 설치하세요.",
				"bashmiss.tried": "순서대로 확인한 위치(모두 거부):",
				"bashmiss.download": "Git for Windows 다운로드",
				"bashmiss.where": "나중에 «설정 → 플러그인 → dsh-gitbash-shell → Git Bash 경로»에서도 입력할 수 있습니다. host 시작 로그에도 같은 목록이 있습니다.",
				"bashmiss.close": "닫기",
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
				"sec.diag": "진단",
				"diag.unknown": "알 수 없음",
				"diag.access": "권한",
				"diag.tools": "등록 / 루트에서 표시 (에이전트 수)",
				"diag.jobs": "작업 (실행 중 / 종료)",
				"diag.copy": "민감 정보가 제거된 보고서 복사",
				"diag.copied": "복사됨",
				"diag.failed": "복사 실패",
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
			"experimental.label": "Windows용 Git Bash 접근 보호",
			"experimental.hint": "기본값은 켜짐입니다. Git Bash는 danger-full-access 모드에서만 실행되며, 접근이 제한되거나 모드를 알 수 없으면 시작하지 않습니다. 끄면 Bash가 파일 쓰기 제한이 없는 UNCONFINED 모드로 돌아갑니다.",
			"gptc.label": "전역 PTC SDK(재시작 후 적용)",
			"gptc.hint": "기본값은 꺼짐입니다. profile patch에 native 끄기 및 ptc 켜기를 기록하여 명시적으로 범위가 지정된 native executor가 없는 agent가 run_code SDK를 통해 도구를 호출하게 합니다. SDK에는 Git Bash가 포함되고 별도의 pwsh는 없습니다. DSH를 재시작하면 적용됩니다. preset-minimal은 지원하지 않습니다. complete persona가 SDK를 지우므로 minimal용 preset 재정의는 직접 유지해야 합니다. 끄기, 비활성화 또는 제거 시 이 스위치가 쓰고 이후 변경되지 않은 행만 철회합니다. 손으로 썼거나 나중에 수정한 행(주석 포함)은 유지됩니다.",
			"gptc.manualHint": "주의: 끈 뒤에도 PTC가 계속 활성화되어 있다면 profile patch의 executor 행 두 개가 수정되어 남아 있는 것입니다. 해당 행이나 호스트 로그의 kept-user-choice / lifted-partial을 확인하세요.",
			"pwsh.label": "pwsh 도구(공식 PowerShell)",
			"pwsh.hint": "기본적으로 꺼짐: 켜면 호스트의 공식 pwsh 도구가 세션에 표시됩니다 — 진짜 PowerShell이며(공식 리졸버가 자동으로 PowerShell 7을 우선), 레지스트리/서비스/WMI 등 Windows 네이티브 작업에 바로 쓸 수 있습니다. 꺼짐(기본값)이면 숨겨진 채로 호스트는 bash 우선을 유지합니다. 추가 설치가 전혀 필요 없습니다. 이전 PowerShell 7 우회 도구는 새 아키텍처와 함께 은퇴했습니다. 명령은 여전히 bash 도구를 먼저 사용하세요.",
			},
			/* locale: nl */
			"nl": {
				"title": "Git Bash",
				"cardDesc": "Instellingen voor uitvoering, terminal en hulpmiddelen",
				"state.on": "Ingeschakeld",
				"state.off": "Uitgeschakeld",
				"switch.on": "Inschakelen",
				"switch.off": "Uitschakelen",
				"error": "schrijven mislukt",
				"sec.mode": "Modus",
				"sec.inline": "Inline tools",
				"sec.executor": "Executor",
				"sec.peer": "Plug-in-integraties",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Git Bash niet gevonden — opdrachten kunnen niet lopen",
				"bashmiss.body": "Deze plugin accepteert alleen de bash van Git for Windows (bash van WSL, MSYS2 en Cygwin wordt geweigerd) en valt nooit terug op PowerShell/cmd — hij meldt de storing in plaats van stil iets werkends in te zetten. Vul hieronder het volledige pad naar bash.exe in, of installeer eerst Git for Windows.",
				"bashmiss.tried": "In volgorde geprobeerd (alle geweigerd):",
				"bashmiss.download": "Git for Windows downloaden",
				"bashmiss.where": "Je kunt dit later ook invullen onder ‘Instellingen → Plugins → dsh-gitbash-shell → Git Bash-pad’; het opstartlogboek van de host bevat dezelfde lijst.",
				"bashmiss.close": "Sluiten",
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
				"sec.diag": "Diagnose",
				"diag.unknown": "Onbekend",
				"diag.access": "Toegang",
				"diag.tools": "Geregistreerd / zichtbaar op hoofdniveau (agenten)",
				"diag.jobs": "Taken (actief / afgerond)",
				"diag.copy": "Geanonimiseerd rapport kopiëren",
				"diag.copied": "Gekopieerd",
				"diag.failed": "Kopiëren mislukt",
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
			"experimental.label": "Toegangsbeveiliging voor Git Bash op Windows",
			"experimental.hint": "Standaard aan. Git Bash start alleen in de modus danger-full-access. Beperkte of onbekende toegang wordt geweigerd. Uitschakelen herstelt Bash in de modus UNCONFINED zonder schrijfbeperkingen voor bestanden.",
			"gptc.label": "Globale PTC SDK (van kracht na herstart)",
			"gptc.hint": "Standaard uit. Schrijft in de profile patch: native uit en ptc aan, zodat agents zonder expliciet begrensde native executor tools via de run_code SDK aanroepen, met Git Bash en zonder afzonderlijke pwsh. Wordt actief na een DSH-herstart. preset-minimal wordt NIET ondersteund: de complete persona wist de SDK; onderhoud zelf een preset-override voor minimal. Uitschakelen of verwijderen trekt alleen ongewijzigde rijen van deze schakelaar terug; handgeschreven of later bewerkte rijen, inclusief opmerkingen, blijven behouden.",
			"gptc.manualHint": "Let op: als PTC na uitschakelen actief blijft, zijn de twee executor-regels in de profile patch bewerkt en behouden; controleer die regels of kept-user-choice / lifted-partial in het hostlog.",
			"pwsh.label": "pwsh-hulpmiddel (officiële PowerShell)",
			"pwsh.hint": "Standaard uit: ingeschakeld wordt het officiële pwsh-hulpmiddel van de host zichtbaar voor sessies — ECHTE PowerShell (de officiële resolver geeft automatisch de voorkeur aan PowerShell 7) voor Windows-natief werk (register/services/WMI). Uit (de standaard) blijft het verborgen en blijft de host bash-first. Niets extra te installeren; het oude PowerShell-7-sidechannel-hulpmiddel is met de nieuwe architectuur met pensioen. Voer opdrachten nog steeds bij voorkeur uit via het bash-hulpmiddel.",
			},
			/* locale: pl */
			"pl": {
				"title": "Git Bash",
				"cardDesc": "Ustawienia wykonawcy, terminala i narzędzi",
				"state.on": "Włączone",
				"state.off": "Wyłączone",
				"switch.on": "Włącz",
				"switch.off": "Wyłącz",
				"error": "zapis nie powiódł się",
				"sec.mode": "Tryb",
				"sec.inline": "Narzędzia wbudowane",
				"sec.executor": "Egzekutor",
				"sec.peer": "Integracje wtyczek",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Nie znaleziono Git Bash — polecenia nie mogą działać",
				"bashmiss.body": "Ta wtyczka akceptuje wyłącznie bash dołączony do Git for Windows (bash z WSL, MSYS2 i Cygwin jest odrzucany) i nigdy nie cofa się do PowerShell/cmd — zgłasza awarię zamiast po cichu podstawić działającą powłokę. Wpisz poniżej pełną ścieżkę do bash.exe albo najpierw zainstaluj Git for Windows.",
				"bashmiss.tried": "Sprawdzone po kolei (wszystkie odrzucone):",
				"bashmiss.download": "Pobierz Git for Windows",
				"bashmiss.where": "Możesz to też wpisać później w „Ustawienia → Wtyczki → dsh-gitbash-shell → Ścieżka Git Bash”; log startowy hosta zawiera tę samą listę.",
				"bashmiss.close": "Zamknij",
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
				"sec.diag": "Diagnostyka",
				"diag.unknown": "Nieznane",
				"diag.access": "Uprawnienia",
				"diag.tools": "Zarejestrowane / widoczne na poziomie głównym (liczba agentów)",
				"diag.jobs": "Zadania (aktywne / zakończone)",
				"diag.copy": "Kopiuj zanonimizowany raport",
				"diag.copied": "Skopiowano",
				"diag.failed": "Kopiowanie nie powiodło się",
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
			"experimental.label": "Ochrona dostępu do Git Bash w systemie Windows",
			"experimental.hint": "Domyślnie włączona. Git Bash działa tylko w trybie danger-full-access. Dostęp ograniczony lub nieznany uniemożliwia uruchomienie. Wyłączenie ochrony przywraca tryb UNCONFINED bez ograniczeń zapisu plików.",
			"gptc.label": "Globalny PTC SDK (wymaga restartu)",
			"gptc.hint": "Domyślnie wyłączone. Zapisuje w profile patch: native wyłączone i ptc włączone, dzięki czemu agenci bez jawnie ograniczonego native executor wywołują narzędzia przez run_code SDK z Git Bash i bez osobnego pwsh. Działa po restarcie DSH. preset-minimal NIE jest obsługiwany: jego complete persona usuwa SDK; utrzymuj własne nadpisanie presetu dla minimal. Wyłączenie lub odinstalowanie usuwa tylko niezmienione wiersze tego przełącznika; ręcznie napisane lub później zmienione wiersze, w tym komentarze, są zachowywane.",
			"gptc.manualHint": "Uwaga: jeśli po wyłączeniu PTC nadal działa, dwa wiersze executor w profile patch zostały zmienione i zachowane; sprawdź te wiersze lub kept-user-choice / lifted-partial w logu hosta.",
			"pwsh.label": "Narzędzie pwsh (oficjalny PowerShell)",
			"pwsh.hint": "Domyślnie wyłączone: po włączeniu oficjalne narzędzie pwsh hosta staje się widoczne dla sesji — PRAWDZIWY PowerShell (oficjalny resolver automatycznie preferuje PowerShell 7) do natywnej pracy w Windows (rejestr/usługi/WMI). Wyłączone (domyślnie) pozostaje ukryte, a host pozostaje bash-first. Niczego nie trzeba dodatkowo instalować; stare narzędzie poboczne PowerShell 7 przeszło na emeryturę wraz z nową architekturą. Polecenia nadal wykonuj najpierw przez narzędzie bash.",
			},
			/* locale: pt */
			"pt": {
				"title": "Git Bash",
				"cardDesc": "Definições de execução, terminal e ferramentas",
				"state.on": "Ativada",
				"state.off": "Desativada",
				"switch.on": "Ativar",
				"switch.off": "Desativar",
				"error": "falha ao gravar",
				"sec.mode": "Modo",
				"sec.inline": "Ferramentas inline",
				"sec.executor": "Executor",
				"sec.peer": "Integrações de plugins",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Git Bash não encontrado — os comandos não podem correr",
				"bashmiss.body": "Este plugin só aceita o bash incluído no Git for Windows (bash do WSL, MSYS2 e Cygwin são recusados) e nunca recorre ao PowerShell/cmd — reporta a falha em vez de substituir silenciosamente por algo executável. Introduza abaixo o caminho completo do bash.exe, ou instale primeiro o Git for Windows.",
				"bashmiss.tried": "Locais testados por ordem (todos recusados):",
				"bashmiss.download": "Transferir o Git for Windows",
				"bashmiss.where": "Também pode preencher mais tarde em «Definições → Plugins → dsh-gitbash-shell → Caminho do Git Bash»; o registo de arranque do host tem a mesma lista.",
				"bashmiss.close": "Fechar",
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
				"sec.diag": "Diagnóstico",
				"diag.unknown": "Desconhecido",
				"diag.access": "Permissão",
				"diag.tools": "Registrados / visíveis na raiz (agentes)",
				"diag.jobs": "Tarefas (em execução / concluídas)",
				"diag.copy": "Copiar relatório sem dados sensíveis",
				"diag.copied": "Copiado",
				"diag.failed": "Falha ao copiar",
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
			"experimental.label": "Proteção de acesso ao Git Bash no Windows",
			"experimental.hint": "Ativada por padrão. O Git Bash só inicia no modo danger-full-access. O acesso restrito ou indeterminado é recusado. Desativar a proteção restaura o Bash no modo UNCONFINED, sem restrições de escrita de ficheiros.",
			"gptc.label": "SDK PTC global (aplicar após reiniciar)",
			"gptc.hint": "Desativado por padrão. Escreve no profile patch: native desativado e ptc ativado, para que agentes sem executor nativo explicitamente delimitado usem o run_code SDK com Git Bash e sem pwsh separado. Entra em vigor após reiniciar o DSH. preset-minimal NÃO é suportado: a persona complete apaga o SDK; mantenha sua própria substituição de preset para minimal. Desativar ou desinstalar remove apenas linhas escritas por este interruptor e não alteradas depois; linhas manuscritas ou editadas posteriormente, incluindo comentários, são preservadas.",
			"gptc.manualHint": "Nota: se o PTC continuar ativo após desligar, as duas linhas executor no profile patch foram editadas e mantidas; verifique essas linhas ou kept-user-choice / lifted-partial no log do host.",
			"pwsh.label": "Ferramenta pwsh (PowerShell oficial)",
			"pwsh.hint": "Desativado por padrão: ao ativar, a ferramenta pwsh oficial do host fica visível para as sessões — PowerShell REAL (o resolvedor oficial prefere automaticamente o PowerShell 7) para trabalho nativo do Windows (registro/serviços/WMI). Desativado (o padrão), ela permanece oculta e o host continua bash-first. Nada extra para instalar; a antiga ferramenta paralela PowerShell 7 foi aposentada com a nova arquitetura. Encaminhe os comandos ainda pela ferramenta bash primeiro.",
			},
			/* locale: ru */
			"ru": {
				"title": "Git Bash",
				"cardDesc": "Настройки запуска, терминала и инструментов",
				"state.on": "Включено",
				"state.off": "Выключено",
				"switch.on": "Включить",
				"switch.off": "Выключить",
				"error": "не удалось записать",
				"sec.mode": "Режим",
				"sec.inline": "Встроенные инструменты",
				"sec.executor": "Исполнитель",
				"sec.peer": "Интеграции плагинов",
				"sec.terminal": "Терминал",
				"bashmiss.title": "Git Bash не найден — команды не выполняются",
				"bashmiss.body": "Плагин принимает только bash из состава Git for Windows (bash из WSL, MSYS2 и Cygwin отклоняется) и никогда не откатывается к PowerShell/cmd — он сообщает об ошибке, а не подменяет оболочку молча. Укажите ниже полный путь к bash.exe или сначала установите Git for Windows.",
				"bashmiss.tried": "Проверены по порядку (все отклонены):",
				"bashmiss.download": "Скачать Git for Windows",
				"bashmiss.where": "Это же можно заполнить позже в «Настройки → Плагины → dsh-gitbash-shell → Путь Git Bash»; тот же список есть в журнале запуска хоста.",
				"bashmiss.close": "Закрыть",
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
				"sec.diag": "Диагностика",
				"diag.unknown": "Неизвестно",
				"diag.access": "Доступ",
				"diag.tools": "Зарегистрировано / видно на корневом уровне (агенты)",
				"diag.jobs": "Задачи (выполняются / завершены)",
				"diag.copy": "Копировать обезличенный отчёт",
				"diag.copied": "Скопировано",
				"diag.failed": "Ошибка копирования",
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
			"experimental.label": "Защита доступа к Git Bash в Windows",
			"experimental.hint": "По умолчанию включена. Git Bash запускается только в режиме danger-full-access. При ограниченном или неизвестном доступе запуск запрещён. Отключение защиты возвращает Bash в режим UNCONFINED без ограничений на запись файлов.",
			"gptc.label": "Глобальный PTC SDK (после перезапуска)",
			"gptc.hint": "По умолчанию выключено. Записывает в profile patch: native выключен, ptc включён, поэтому агенты без явно ограниченного native executor вызывают инструменты через run_code SDK с Git Bash и без отдельного pwsh. Действует после перезапуска DSH. preset-minimal НЕ поддерживается: его complete persona стирает SDK; поддерживайте собственное переопределение preset для minimal. При выключении, отключении или удалении убираются только неизменённые строки этого переключателя; написанные вручную или изменённые строки, включая комментарии, сохраняются.",
			"gptc.manualHint": "Примечание: если после выключения PTC продолжает работать, значит две строки executor в profile patch были изменены и сохранены; проверьте эти строки или kept-user-choice / lifted-partial в журнале хоста.",
			"pwsh.label": "Инструмент pwsh (официальный PowerShell)",
			"pwsh.hint": "По умолчанию выключено: при включении штатный pwsh-инструмент хоста становится видимым для сессий — НАСТОЯЩИЙ PowerShell (официальный резолвер автоматически предпочитает PowerShell 7) для нативной работы Windows (реестр/службы/WMI). В выключенном состоянии (по умолчанию) он скрыт, и хост остаётся bash-приоритетным. Ничего дополнительно устанавливать не нужно; старый обходной инструмент PowerShell 7 ушёл в отставку вместе с новой архитектурой. Команды по-прежнему выполняйте сначала через инструмент bash.",
			},
			/* locale: sv */
			"sv": {
				"title": "Git Bash",
				"cardDesc": "Inställningar för körning, terminal och verktyg",
				"state.on": "Aktiverad",
				"state.off": "Inaktiverad",
				"switch.on": "Aktivera",
				"switch.off": "Inaktivera",
				"error": "skrivning misslyckades",
				"sec.mode": "Läge",
				"sec.inline": "Inline-verktyg",
				"sec.executor": "Exekutor",
				"sec.peer": "Plugin-integrationer",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Git Bash hittades inte — kommandon kan inte köras",
				"bashmiss.body": "Insticksmodulen accepterar bara bash som följer med Git for Windows (bash från WSL, MSYS2 och Cygwin avvisas) och faller aldrig tillbaka på PowerShell/cmd — den rapporterar felet i stället för att tyst byta in något körbart. Ange hela sökvägen till bash.exe nedan, eller installera Git for Windows först.",
				"bashmiss.tried": "Provat i ordning (alla avvisade):",
				"bashmiss.download": "Hämta Git for Windows",
				"bashmiss.where": "Du kan också fylla i detta senare under ”Inställningar → Insticksmoduler → dsh-gitbash-shell → Git Bash-sökväg”; världens startlogg har samma lista.",
				"bashmiss.close": "Stäng",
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
				"sec.diag": "Diagnostik",
				"diag.unknown": "Okänt",
				"diag.access": "Åtkomst",
				"diag.tools": "Registrerade / synliga på rotnivå (agenter)",
				"diag.jobs": "Jobb (pågående / avslutade)",
				"diag.copy": "Kopiera avidentifierad rapport",
				"diag.copied": "Kopierad",
				"diag.failed": "Kopiering misslyckades",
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
			"experimental.label": "Åtkomstskydd för Git Bash i Windows",
			"experimental.hint": "På som standard. Git Bash startar bara i läget danger-full-access. Begränsad eller okänd åtkomst nekas. Avstängning återställer Bash till läget UNCONFINED utan begränsningar för filskrivning.",
			"gptc.label": "Global PTC SDK (kräver omstart)",
			"gptc.hint": "Av som standard. Skriver till profile patch: native av och ptc på, så att agenter utan uttryckligt avgränsad native executor anropar verktyg via run_code SDK med Git Bash och utan separat pwsh. Gäller efter omstart av DSH. preset-minimal stöds INTE: dess complete persona raderar SDK:t; underhåll en egen preset-override för minimal. Av, inaktivering eller avinstallation tar bara bort oförändrade rader som denna switch skrev; handskrivna eller senare redigerade rader, inklusive kommentarer, behålls.",
			"gptc.manualHint": "Obs: om PTC fortfarande är aktivt efter avstängning har de två executor-raderna i profile patch ändrats och behållits; kontrollera raderna eller kept-user-choice / lifted-partial i värdloggen.",
			"pwsh.label": "pwsh-verktyget (officiell PowerShell)",
			"pwsh.hint": "Av som standard: när den är på blir hostens officiella pwsh-verktyg synligt för sessioner — ÄKTA PowerShell (den officiella upplösaren föredrar automatiskt PowerShell 7) för Windows-inbyggt arbete (register/tjänster/WMI). Av (standarden) hålls den dold och hosten förblir bash-först. Inget extra att installera; det gamla PowerShell 7-sidokanalverktyget har pensionerats med den nya arkitekturen. Kör kommandon fortfarande via bash-verktyget först.",
			},
			/* locale: th */
			"th": {
				"title": "Git Bash",
				"cardDesc": "การตั้งค่าการประมวลผล เทอร์มินัล และเครื่องมือ",
				"state.on": "เปิดใช้งาน",
				"state.off": "ปิดใช้งาน",
				"switch.on": "เปิดใช้งาน",
				"switch.off": "ปิดใช้งาน",
				"error": "เขียนไม่สำเร็จ",
				"sec.mode": "โหมด",
				"sec.inline": "เครื่องมือแบบ inline",
				"sec.executor": "ตัวรัน",
				"sec.peer": "การเชื่อมต่อปลั๊กอิน",
				"sec.terminal": "เทอร์มินัล",
				"bashmiss.title": "ไม่พบ Git Bash — คำสั่งรันไม่ได้",
				"bashmiss.body": "ปลั๊กอินนี้รับเฉพาะ bash ที่มากับ Git for Windows (ไม่รับ bash ของ WSL, MSYS2 และ Cygwin) และไม่ถอยไปใช้ PowerShell/cmd — จึงรายงานความล้มเหลวแทนการสลับเชลล์ที่รันได้อย่างเงียบ ๆ กรอกพาธเต็มของ bash.exe ด้านล่าง หรือติดตั้ง Git for Windows ก่อน",
				"bashmiss.tried": "ตรวจตามลำดับแล้ว (ถูกปฏิเสธทั้งหมด):",
				"bashmiss.download": "ดาวน์โหลด Git for Windows",
				"bashmiss.where": "กรอกภายหลังได้ที่ «การตั้งค่า → ปลั๊กอิน → dsh-gitbash-shell → พาธ Git Bash» และบันทึกเริ่มต้นของโฮสต์มีรายการเดียวกัน",
				"bashmiss.close": "ปิด",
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
				"sec.diag": "การวินิจฉัย",
				"diag.unknown": "ไม่ทราบ",
				"diag.access": "สิทธิ์",
				"diag.tools": "ลงทะเบียน / มองเห็นที่ระดับรูท (จำนวนเอเจนต์)",
				"diag.jobs": "งาน (กำลังทำ / เสร็จแล้ว)",
				"diag.copy": "คัดลอกรายงานที่ลบข้อมูลสำคัญแล้ว",
				"diag.copied": "คัดลอกแล้ว",
				"diag.failed": "คัดลอกไม่สำเร็จ",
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
			"experimental.label": "การป้องกันการเข้าถึง Git Bash บน Windows",
			"experimental.hint": "เปิดโดยค่าเริ่มต้น Git Bash จะทำงานในโหมด danger-full-access เท่านั้น หากจำกัดการเข้าถึงหรือไม่ทราบโหมด จะปฏิเสธการเริ่มทำงาน เมื่อปิดการป้องกัน Bash จะกลับสู่โหมด UNCONFINED โดยไม่จำกัดการเขียนไฟล์",
			"gptc.label": "PTC SDK ส่วนกลาง (มีผลหลังรีสตาร์ต)",
			"gptc.hint": "ปิดเป็นค่าเริ่มต้น เขียนลงใน profile patch: ปิด native และเปิด ptc เพื่อให้ agent ที่ไม่มี native executor แบบจำกัดขอบเขตอย่างชัดเจนเรียกเครื่องมือผ่าน run_code SDK ซึ่งมี Git Bash และไม่มี pwsh แยกต่างหาก มีผลหลังรีสตาร์ต DSH ไม่รองรับ preset-minimal: complete persona จะลบ SDK ออก โปรดดูแล preset override สำหรับ minimal ด้วยตนเอง เมื่อปิด ปิดใช้งาน หรือถอนการติดตั้ง จะยกเลิกเฉพาะบรรทัดที่สวิตช์นี้เขียนและยังไม่ได้แก้ไข บรรทัดที่เขียนเองหรือแก้ไขภายหลัง รวมถึงความคิดเห็น จะถูกเก็บไว้",
			"gptc.manualHint": "หมายเหตุ: หาก PTC ยังทำงานหลังปิด แสดงว่าบรรทัด executor สองบรรทัดใน profile patch ถูกแก้ไขและเก็บไว้ โปรดตรวจสอบบรรทัดเหล่านั้นหรือ kept-user-choice / lifted-partial ในบันทึกของโฮสต์",
			"pwsh.label": "เครื่องมือ pwsh (PowerShell ทางการ)",
			"pwsh.hint": "ปิดอยู่โดยค่าเริ่มต้น: เมื่อเปิด เครื่องมือ pwsh ทางการของโฮสต์จะปรากฏแก่เซสชัน — เป็น PowerShell แท้ (ตัวแก้ไขทางการเลือก PowerShell 7 ให้โดยอัตโนมัติ) ใช้ได้ทันทีสำหรับงาน Windows แบบเนทีฟ (registry/services/WMI) เมื่อปิด (ค่าเริ่มต้น) เครื่องมือจะถูกซ่อนและโฮสต์ยังให้ bash มาก่อน ไม่ต้องติดตั้งอะไรเพิ่ม; เครื่องมือข้างทาง PowerShell 7 เดิมได้เลิกใช้ไปพร้อมสถาปัตยกรรมใหม่ ส่งคำสั่งผ่านเครื่องมือ bash เป็นอันดับแรกเช่นเดิม",
			},
			/* locale: tr */
			"tr": {
				"title": "Git Bash",
				"cardDesc": "Yürütücü, terminal ve araç ayarları",
				"state.on": "Etkin",
				"state.off": "Devre dışı",
				"switch.on": "Etkinleştir",
				"switch.off": "Devre dışı bırak",
				"error": "yazma başarısız",
				"sec.mode": "Mod",
				"sec.inline": "Satır içi araçlar",
				"sec.executor": "Yürütücü",
				"sec.peer": "Eklenti entegrasyonları",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Git Bash bulunamadı — komutlar çalışamaz",
				"bashmiss.body": "Bu eklenti yalnızca Git for Windows ile gelen bash'i kabul eder (WSL, MSYS2 ve Cygwin bash'i reddedilir) ve asla PowerShell/cmd'ye dönmez — çalışan bir kabuğu sessizce koymak yerine hatayı bildirir. Aşağıya bash.exe'nin tam yolunu yazın veya önce Git for Windows'u kurun.",
				"bashmiss.tried": "Sırayla denenen konumlar (hepsi reddedildi):",
				"bashmiss.download": "Git for Windows indir",
				"bashmiss.where": "Bunu daha sonra «Ayarlar → Eklentiler → dsh-gitbash-shell → Git Bash yolu» altında da girebilirsiniz; host başlangıç günlüğünde aynı liste var.",
				"bashmiss.close": "Kapat",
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
				"sec.diag": "Tanılama",
				"diag.unknown": "Bilinmiyor",
				"diag.access": "Erişim",
				"diag.tools": "Kayıtlı / kökte görünür (ajan sayısı)",
				"diag.jobs": "İşler (çalışan / biten)",
				"diag.copy": "Hassas verileri çıkarılmış raporu kopyala",
				"diag.copied": "Kopyalandı",
				"diag.failed": "Kopyalanamadı",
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
			"experimental.label": "Windows Git Bash erişim koruması",
			"experimental.hint": "Varsayılan olarak açıktır. Git Bash yalnızca danger-full-access modunda çalışır. Erişim kısıtlı veya belirsizse başlatma reddedilir. Kapatıldığında Bash, dosya yazma kısıtlaması olmayan UNCONFINED moduna döner.",
			"gptc.label": "Genel PTC SDK (yeniden başlatma gerekir)",
			"gptc.hint": "Varsayılan olarak kapalı. profile patch içine yazar: native kapalı ve ptc açık; açıkça kapsamlandırılmış native executor bulunmayan agent’lar Git Bash içeren ve ayrı pwsh içermeyen run_code SDK üzerinden araçları çağırır. DSH yeniden başlatıldığında geçerli olur. preset-minimal desteklenMEZ: complete persona SDK’yı siler; minimal için kendi preset geçersiz kılmanızı koruyun. Kapatma, devre dışı bırakma veya kaldırma yalnızca bu anahtarın değiştirilmemiş satırlarını geri alır; el yazısıyla eklenen veya sonradan düzenlenen satırlar, yorumlar dahil, korunur.",
			"gptc.manualHint": "Not: Kapattıktan sonra PTC hâlâ etkinse profile patch içindeki iki executor satırı düzenlenmiş ve korunmuştur; bu satırları veya ana bilgisayar günlüğündeki kept-user-choice / lifted-partial kayıtlarını kontrol edin.",
			"pwsh.label": "pwsh aracı (resmî PowerShell)",
			"pwsh.hint": "Varsayılan olarak kapalı: açıkken ana makinenin resmî pwsh aracı oturumlara görünür olur — GERÇEK PowerShell (resmî çözümleyici otomatik olarak PowerShell 7'yi tercih eder) Windows-yerel işler (kayıt defteri/hizmetler/WMI) için doğrudan kullanılabilir. Kapalı (varsayılan) kaldığında gizli kalır ve ana makine bash-öncelikli kalır. Ekstra bir şey kurmaya gerek yok; eski PowerShell 7 yan kanal aracı yeni mimariyle birlikte emekli edildi. Komutları yine de önce bash aracıyla çalıştırın.",
			},
			/* locale: vi */
			"vi": {
				"title": "Git Bash",
				"cardDesc": "Cài đặt trình thực thi, thiết bị đầu cuối và công cụ",
				"state.on": "Đã bật",
				"state.off": "Đã tắt",
				"switch.on": "Bật",
				"switch.off": "Tắt",
				"error": "ghi thất bại",
				"sec.mode": "Chế độ",
				"sec.inline": "Công cụ nội tuyến",
				"sec.executor": "Trình thực thi",
				"sec.peer": "Tích hợp plugin",
				"sec.terminal": "Terminal",
				"bashmiss.title": "Không tìm thấy Git Bash — không thể chạy lệnh",
				"bashmiss.body": "Plugin này chỉ chấp nhận bash đi kèm Git for Windows (bash của WSL, MSYS2 và Cygwin bị từ chối) và không bao giờ lùi về PowerShell/cmd — nó báo lỗi thay vì âm thầm thay bằng shell chạy được. Hãy nhập đường dẫn đầy đủ tới bash.exe bên dưới, hoặc cài Git for Windows trước.",
				"bashmiss.tried": "Đã dò theo thứ tự (tất cả bị từ chối):",
				"bashmiss.download": "Tải Git for Windows",
				"bashmiss.where": "Cũng có thể điền sau tại «Cài đặt → Plugin → dsh-gitbash-shell → Đường dẫn Git Bash»; nhật ký khởi động host có cùng danh sách.",
				"bashmiss.close": "Đóng",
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
				"sec.diag": "Chẩn đoán",
				"diag.unknown": "Không rõ",
				"diag.access": "Quyền",
				"diag.tools": "Đã đăng ký / hiển thị ở gốc (số tác nhân)",
				"diag.jobs": "Tác vụ (đang chạy / đã xong)",
				"diag.copy": "Sao chép báo cáo đã ẩn dữ liệu nhạy cảm",
				"diag.copied": "Đã sao chép",
				"diag.failed": "Sao chép thất bại",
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
			"experimental.label": "Bảo vệ quyền truy cập Git Bash trên Windows",
			"experimental.hint": "Mặc định bật. Git Bash chỉ chạy ở chế độ danger-full-access và từ chối khởi động khi quyền truy cập bị hạn chế hoặc chưa xác định. Tắt bảo vệ sẽ đưa Bash về chế độ UNCONFINED, không hạn chế ghi tệp.",
			"gptc.label": "PTC SDK toàn cục (áp dụng sau khi khởi động lại)",
			"gptc.hint": "Tắt theo mặc định. Ghi vào profile patch: tắt native và bật ptc, để các agent không có native executor được giới hạn phạm vi rõ ràng gọi công cụ qua run_code SDK với Git Bash và không có pwsh riêng. Có hiệu lực sau khi khởi động lại DSH. KHÔNG hỗ trợ preset-minimal: complete persona của nó xóa SDK; hãy tự duy trì preset override cho minimal. Khi tắt, vô hiệu hóa hoặc gỡ cài đặt, chỉ thu hồi các dòng do công tắc này ghi và chưa bị sửa; các dòng viết tay hoặc sửa sau đó, kể cả chú thích, đều được giữ lại.",
			"gptc.manualHint": "Lưu ý: nếu PTC vẫn hoạt động sau khi tắt, hai dòng executor trong profile patch đã bị sửa và được giữ lại; hãy kiểm tra các dòng đó hoặc kept-user-choice / lifted-partial trong nhật ký máy chủ.",
			"pwsh.label": "Công cụ pwsh (PowerShell chính thức)",
			"pwsh.hint": "Mặc định tắt: khi bật, công cụ pwsh chính thức của host hiển thị cho các phiên — PowerShell THẬT (bộ phân giải chính thức tự ưu tiên PowerShell 7) dùng ngay cho công việc Windows gốc (registry/services/WMI). Tắt (mặc định) thì nó vẫn bị ẩn và host vẫn ưu tiên bash. Không cần cài thêm gì; công cụ rẽ nhánh PowerShell 7 cũ đã nghỉ hưu cùng kiến trúc mới. Vẫn ưu tiên chạy lệnh qua công cụ bash trước.",
			},
			/* locale: zh-hk */
			"zh-hk": {
				"title": "Git Bash",
				"cardDesc": "執行器、終端與工具設定",
				"state.on": "已啟用",
				"state.off": "已關閉",
				"switch.on": "啟用",
				"switch.off": "停用",
				"error": "寫入失敗",
				"sec.mode": "模式",
				"sec.inline": "行內工具",
				"sec.executor": "執行器",
				"sec.peer": "外掛聯動",
				"sec.terminal": "終端機",
				"bashmiss.title": "搵唔到 Git Bash —— 命令行唔到",
				"bashmiss.body": "本插件淨係用 Git for Windows 跟機嘅 bash(WSL、MSYS2、Cygwin 嘅 bash 一律唔收),亦都唔會退返去 PowerShell/cmd —— 所以呢度只會報錯,唔會偷偷換個行得嘅頂上。喺下面填 bash.exe 嘅完整路徑,或者先裝 Git for Windows。",
				"bashmiss.tried": "按次序探過呢啲位置(全部拒絕):",
				"bashmiss.download": "去下載 Git for Windows",
				"bashmiss.where": "之後都可以喺「設定 → 插件 → dsh-gitbash-shell」嘅「Git Bash 路徑」填;host 啟動日誌有同一份清單。",
				"bashmiss.close": "閂咗佢",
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
				"sec.diag": "診斷",
				"diag.unknown": "未知",
				"diag.access": "權限",
				"diag.tools": "註冊數 / 根工具可見數（按 Agent）",
				"diag.jobs": "工作（執行中 / 結束）",
				"diag.copy": "複製已去識別的報告",
				"diag.copied": "已複製",
				"diag.failed": "複製失敗",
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
			"experimental.label": "Windows Git Bash 存取保護",
			"experimental.hint": "預設開啟：僅允許在 danger-full-access 模式下執行 Git Bash。存取受限或模式不明時拒絕啟動。關閉後 Bash 將以 UNCONFINED 模式執行，不限制檔案寫入。",
			"gptc.label": "全域 PTC SDK（重新啟動後生效）",
			"gptc.hint": "預設關閉。寫入 profile patch：root executor 切換為 PTC（native 關、ptc 開），未明確掛載 scoped native executor 的 agent 透過 run_code SDK 呼叫工具；SDK 內含 Git Bash，沒有獨立 pwsh。重新啟動 DSH 後生效。不支援 preset-minimal：其 complete persona 會抹掉 SDK，需要自行維護 preset 覆寫。關閉、停用或解除安裝時，只撤回本開關寫入且未被修改的列；使用者手寫或之後修改（包括註解）的列一律保留。",
			"gptc.manualHint": "注意：關閉後若 PTC 仍生效，表示 profile patch 裡的兩個 executor 列被修改並保留下來；請檢查這兩列，或查看宿主日誌中的 kept-user-choice / lifted-partial。",
			"pwsh.label": "pwsh 工具(官方 PowerShell)",
			"pwsh.hint": "預設關閉:開啟後宿主官方的 pwsh 工具對會話可見——它是真正的 PowerShell(官方解析器自動優先 PowerShell 7),可直接用於 Windows 原生操作(登錄檔/服務/WMI)。關閉(預設)時該工具被隱藏,主機保持 bash 優先。無需安裝任何額外元件;舊版 PowerShell 7 旁路工具已隨新架構退役。命令仍然首選 bash 工具。",
			},
			/* locale: zh-mo */
			"zh-mo": {
				"title": "Git Bash",
				"cardDesc": "執行器、終端與工具設定",
				"state.on": "已啟用",
				"state.off": "已關閉",
				"switch.on": "啟用",
				"switch.off": "停用",
				"error": "寫入失敗",
				"sec.mode": "模式",
				"sec.inline": "行內工具",
				"sec.executor": "執行器",
				"sec.peer": "外掛聯動",
				"sec.terminal": "終端機",
				"bashmiss.title": "搵唔到 Git Bash —— 命令行唔到",
				"bashmiss.body": "本插件淨係用 Git for Windows 跟機嘅 bash(WSL、MSYS2、Cygwin 嘅 bash 一律唔收),亦都唔會退返去 PowerShell/cmd —— 所以呢度只會報錯,唔會偷偷換個行得嘅頂上。喺下面填 bash.exe 嘅完整路徑,或者先裝 Git for Windows。",
				"bashmiss.tried": "按次序探過呢啲位置(全部拒絕):",
				"bashmiss.download": "去下載 Git for Windows",
				"bashmiss.where": "之後都可以喺「設定 → 插件 → dsh-gitbash-shell」嘅「Git Bash 路徑」填;host 啟動日誌有同一份清單。",
				"bashmiss.close": "閂咗佢",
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
				"sec.diag": "診斷",
				"diag.unknown": "未知",
				"diag.access": "權限",
				"diag.tools": "註冊數 / 根工具可見數（按 Agent）",
				"diag.jobs": "工作（執行中 / 結束）",
				"diag.copy": "複製已去識別的報告",
				"diag.copied": "已複製",
				"diag.failed": "複製失敗",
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
			"experimental.label": "Windows Git Bash 存取保護",
			"experimental.hint": "預設開啟：僅允許在 danger-full-access 模式下執行 Git Bash。存取受限或模式不明時拒絕啟動。關閉後 Bash 將以 UNCONFINED 模式執行，不限制檔案寫入。",
			"gptc.label": "全域 PTC SDK（重新啟動後生效）",
			"gptc.hint": "預設關閉。寫入 profile patch：root executor 切換為 PTC（native 關、ptc 開），未明確掛載 scoped native executor 的 agent 透過 run_code SDK 呼叫工具；SDK 內含 Git Bash，沒有獨立 pwsh。重新啟動 DSH 後生效。不支援 preset-minimal：其 complete persona 會抹掉 SDK，需要自行維護 preset 覆寫。關閉、停用或解除安裝時，只撤回本開關寫入且未被修改的列；使用者手寫或之後修改（包括註解）的列一律保留。",
			"gptc.manualHint": "注意：關閉後若 PTC 仍生效，表示 profile patch 裡的兩個 executor 列被修改並保留下來；請檢查這兩列，或查看宿主日誌中的 kept-user-choice / lifted-partial。",
			"pwsh.label": "pwsh 工具(官方 PowerShell)",
			"pwsh.hint": "預設關閉:開啟後宿主官方的 pwsh 工具對會話可見——它是真正的 PowerShell(官方解析器自動優先 PowerShell 7),可直接用於 Windows 原生操作(登錄檔/服務/WMI)。關閉(預設)時該工具被隱藏,主機保持 bash 優先。無需安裝任何額外元件;舊版 PowerShell 7 旁路工具已隨新架構退役。命令仍然首選 bash 工具。",
			},
			/* locale: zh-tw */
			"zh-tw": {
				"title": "Git Bash",
				"cardDesc": "執行器、終端與工具設定",
				"state.on": "已啟用",
				"state.off": "已關閉",
				"switch.on": "啟用",
				"switch.off": "停用",
				"error": "寫入失敗",
				"sec.mode": "模式",
				"sec.inline": "行內工具",
				"sec.executor": "執行器",
				"sec.peer": "外掛聯動",
				"sec.terminal": "終端機",
				"bashmiss.title": "找不到 Git Bash —— 命令無法執行",
				"bashmiss.body": "本外掛只採用 Git for Windows 隨附的 bash(不接受 WSL、MSYS2、Cygwin 的 bash),也不會退回 PowerShell/cmd —— 因此這裡只回報錯誤,不會偷偷換一個能跑的頂上。請在下方填寫 bash.exe 的完整路徑,或先安裝 Git for Windows。",
				"bashmiss.tried": "已依序探測這些位置(全部拒絕):",
				"bashmiss.download": "下載 Git for Windows",
				"bashmiss.where": "也可以稍後到「設定 → 外掛 → dsh-gitbash-shell」的「Git Bash 路徑」填寫;host 啟動日誌有同一份清單。",
				"bashmiss.close": "關閉",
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
				"sec.diag": "診斷",
				"diag.unknown": "未知",
				"diag.access": "權限",
				"diag.tools": "註冊數 / 根工具可見數（按 Agent）",
				"diag.jobs": "工作（執行中 / 結束）",
				"diag.copy": "複製已去識別的報告",
				"diag.copied": "已複製",
				"diag.failed": "複製失敗",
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
			"experimental.label": "Windows Git Bash 存取保護",
			"experimental.hint": "預設開啟：僅允許在 danger-full-access 模式下執行 Git Bash。存取受限或模式不明時拒絕啟動。關閉後 Bash 將以 UNCONFINED 模式執行，不限制檔案寫入。",
			"gptc.label": "全域 PTC SDK（重新啟動後生效）",
			"gptc.hint": "預設關閉。寫入 profile patch：root executor 切換為 PTC（native 關、ptc 開），未明確掛載 scoped native executor 的 agent 透過 run_code SDK 呼叫工具；SDK 內含 Git Bash，沒有獨立 pwsh。重新啟動 DSH 後生效。不支援 preset-minimal：其 complete persona 會抹掉 SDK，需要自行維護 preset 覆寫。關閉、停用或解除安裝時，只撤回本開關寫入且未被修改的列；使用者手寫或之後修改（包括註解）的列一律保留。",
			"gptc.manualHint": "注意：關閉後若 PTC 仍生效，表示 profile patch 裡的兩個 executor 列被修改並保留下來；請檢查這兩列，或查看宿主日誌中的 kept-user-choice / lifted-partial。",
			"pwsh.label": "pwsh 工具(官方 PowerShell)",
			"pwsh.hint": "預設關閉:開啟後宿主官方的 pwsh 工具對工作階段可見——它是真正的 PowerShell(官方解析器自動優先 PowerShell 7),可直接用於 Windows 原生操作(登錄檔/服務/WMI)。關閉(預設)時該工具被隱藏,主機保持 bash 優先。無需安裝任何額外元件;舊版 PowerShell 7 旁路工具已隨新架構退役。命令仍然首選 bash 工具。",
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
			var tools = ["bash"];
			return {
				version: version(data.version), node: version(data.node),
				bashAvailable: typeof data.bashAvailable === "boolean" ? data.bashAvailable : null,
				agents: count(data.agents), ptc: count(data.ptc),
				policy: ["read-only", "workspace-write", "danger-full-access", "mixed"].includes(data.policy) ? data.policy : null,
				registered: counts(data.registered, tools), visible: counts(data.visible, tools.concat("pwsh")),
				jobs: counts(data.jobs, ["running", "finished"]),
			};
		}

		// Only mounted inside the open fold. Request on mount
		// and on explicit refresh, with no timer or background polling.
		function Diagnostics(props) {
			var t = props.t;
			var snapshot = useState(null), refresh = useState(0), notice = useState("");
			var current = React.useRef(null);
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
			}, [refresh[0]]);
			var report = snapshot[0];
			var unknown = t("diag.unknown");
			function show(n) { return n === null ? unknown : String(n); }
			function line(label, text) {
				return E("div", { className: "gb-row", style: { flexWrap: "wrap", justifyContent: "space-between", overflowWrap: "anywhere" } },
					E("span", null, label), E("strong", null, text));
			}
			function summary(d) {
				function tool(name) { return line(name, show(d.registered[name]) + " / " + show(d.visible[name])); }
				return E("div", { className: "gb-stack" },
					line("dsh-gitbash-shell · Node.js", show(d.version) + " · " + show(d.node)),
					line("Git Bash", d.bashAvailable === null ? unknown : d.bashAvailable ? "✓" : "✗"),
					line(t("diag.access"), show(d.policy)),
					line("PTC (run_code) / Agent", show(d.ptc) + " / " + show(d.agents)),
					E("p", { className: "gb-hint" }, t("diag.tools")),
					tool("bash"), line("pwsh", "— / " + show(d.visible.pwsh)),
					line(t("diag.jobs"), show(d.jobs.running) + " / " + show(d.jobs.finished)),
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
			return E("div", { className: "gb-stack" },
				report ? summary(report) : E("p", { className: "gb-hint", role: "status" }, report === null ? t("tools.loading") : unknown),
				E("div", { className: "gb-row", style: { flexWrap: "wrap" } },
					E("button", { type: "button", className: "gb-saveBtn", onClick: function () { refresh[1](refresh[0] + 1); } }, t("tools.refresh")),
					E("button", { type: "button", className: "gb-saveBtn", disabled: !report, onClick: copyReport }, t("diag.copy")),
					E("span", { role: "status" }, notice[0] ? t(notice[0]) : "")),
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

			var winshell = snap.value.autoTerminalShell !== false;
			var eolOn = snap.value.gitAutocrlf !== false;
			var dedupe = snap.value.suppressPeerCordis === true;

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
					E("span", { className: "gb-rowLabel" }, t("pwsh.label") + ":"),
					E("span", { className: "gb-rowValue" }, pwshOn ? t("state.on") : t("state.off")),
				),
				E("div", { className: "gb-seg" },
					E("button", { type: "button", className: "gb-segBtn" + (pwshOn ? " gb-segActive" : ""), onClick: function () { if (!pwshOn) writeField("pwshTool", true); } }, t("switch.on")),
					E("button", { type: "button", className: "gb-segBtn" + (!pwshOn ? " gb-segActive" : ""), onClick: function () { if (pwshOn) writeField("pwshTool", false); } }, t("switch.off")),
				),
				E("p", { className: "gb-hint" }, t("pwsh.hint")),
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

			var diagnosticsSection = fold("sec.diag", E(Diagnostics, { t: t }));
			var bodyContent = E("div", { className: "gb-body" },
				modeSection,
				inlineSection,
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
			var statusState = useState(null);
			var status = statusState[0];
			var setStatus = statusState[1];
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
		};

		return module.exports;
	},
});
