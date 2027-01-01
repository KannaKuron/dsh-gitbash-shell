# AGENTS.md

面向后续在本仓库继续开发的 Agent / 贡献者。读完再动手。

## 当前产品边界（后续规则）

- 本插件提供 Git for Windows Bash 命令工具，不替换 DSH 官方 PowerShell executor；官方 `pwsh` 默认隐藏并可选开启。Windows 受限或策略不明时按 fail-closed 拒绝，用户显式关闭 `experimentalNative` 后是 UNCONFINED Bash。
- 不注册 `DSH_PATH_DIALECT`，不转换工具路径参数、结果或 `run_code` 源码，不注入 `/c/` 或额外路由提示；文件工具和 `run_code` 自行使用其宿主路径语义。
- 不提供 `gitbash_native`、路径转换工具或 FastCtx 文件工具；不接管 dsh-ops preset 行，不提供 dsh-ops 专属兼容。v0.63.0 起与已停更的 dsh-ptc-cordis-preset 的联动（`gitBash`/`ptcCordisPreset` 能力、去重开关与设置卡分栏）已整体删除，终端适配仍保留。
- 下方原有 path-dialect、FastCtx、gitbash_native、dsh-ops 与工具路由章节是历史设计记录，不作为当前实现要求，不得按其恢复已退役能力。改动以源码、测试与当前 README 为准。

## 环境与工具

- 本机已安装 GitHub CLI(gh)与 npm 且均已认证;建仓、推送、tag、release **优先用 gh**;
- 分发**双通道**:GitHub(tag + Release,源码与发布说明)+ npm(公开包 `dsh-gitbash-shell`,用户安装入口);
  GitHub Release 的 published 事件自动触发 npm publish —— **Trusted Publishing (OIDC)**,
  workflow 用 `id-token: write` + 无令牌 `npm publish`(见 .github/workflows/npm-publish.yml,
  npm 包设置里须登记同名 workflow 为 trusted publisher)。

## 适配分支纪律(2026-10-30 起)

- 每轮适配 dsh 新版本,都从最新 `main` 开分支 `alpha适配`;本轮所有适配改动只提交到该分支,不直接推 `main`。
- 在该分支跑完 `npm test` 与隔离实例真机验证,确认没问题后再合并回 `main`、再发版本。
- 下一轮适配重新从 `main` 开同名 `alpha适配` 分支,不复用上一轮的分支;已合并的旧分支可删。
- 本纪律与各仓库的「变更记录纪律」并列:CHANGELOG 记录改了什么,分支记录这一轮改动的边界。

## 宿主基线与多代兼容纪律(2026-12-13 起)

- 运行时服务 `engines.dsh` 声明的下限(当前 `0.2.2-rc.1`),同一份代码兼容**四代宿主**:
  0.2.2-rc.5(与 0.2.3-alpha.4 同代)、0.3.0-rc.1 至 0.3.0-rc.5、0.4.0 代(至 0.4.0-alpha.2)
  与 0.4.1 代(以 0.4.1-alpha.1 验证)。各代差异**一律运行时探测**
  (服务/包/方法形状,`typeof` 与 `ctx.get`),绝不按版本号分支;探测点在 `src/tool-face.js`(工具面 getAll vs
  definitions/schemas、根接口、exec.host 与 exec.environment 绑定)。远端适配从各自的
  ctx.execHosts / ctx.environments 取服务，执行与结果映射共用 `src/remote-bash.js`。
  组合行由 `src/index.js` 的 `probeHostExtras` 探测(PTC 根行 tool-registry-ptc vs tool-executor-ptc、
  tool-document vs tool-office、progress-updates 以及 workflow-ptc/tool-workflow 是否存在)。
 0.4.0 代的根级 subagent 行、persona 文案和工具描述由 `hostExtras.progressUpdates`/`workflow` 选择;
  0.4.1 代由 `hostExtras.toolCua`(`@deepseek-ai/dsh-tool-cua` 包探测)识别:标准模式更名传统模式、
  内置 cordis preset 删除、`tool-cua` 行与 ptc 的 `tool-cordis`/市场行门控随之变化,`availability`
  元数据只在 0.4.1+ 宿主上传给 registry;`cordis-gitbash` 默认后继改为 `standard`。
  Jobs 前台隐藏状态由 `JobRegistry.detach` 探测启用,description author 字段与
  `ESCALATION_SCHEMA_FIELDS.command`/`SandboxPolicyRequest.parent` 按宿主导出或调用方能力传递。
  下限变更时同步 `package.json` / `dsh.plugin.json` / README / AGENTS / CHANGELOG 与测试;
  删除任何旧路径前必须先证明各仍支持的宿主代都不再需要它(仅"新宿主能用"不够)。
- 每次 dsh 大版本或破坏性 rc 适配,重做全仓审计:删除各代宿主都不再需要的设置面、物化资产与测试夹具;旧注释改写成当前契约,不把历史当现状。多代探测本身是当前契约,不得当成"历史探测"清掉。
- 必须保留并写明理由:用户数据迁移(旧物化树、旧 profile 行字段)、当前跨插件契约(better-sidebar / terminal bundle)、平台分支、可选官方能力的按包探测与降级。dsh-ops / FastCtx 与已停更的 dsh-ptc-cordis-preset 不属于当前兼容面。
- 清理不得改变用户数据:只删 marker 判定为 unmodified 的旧物化树;用户手改或外来目录绝不碰。

## 变更记录纪律(2026-09-13 起)

- **所有版本发布、修复、事故复盘、复现/验证记录一律写进本仓库 `CHANGELOG.md`**,不再追加进本文件;
  本文件只保留仍然有效的规则、不变量与当前事实,历史叙事由 CHANGELOG 承载(需引用时写
  「见 CHANGELOG vX.Y.Z」)。
- **发版 checklist 新增强制步骤**:更新 CHANGELOG(写好新版本条目)→ 随版本提交 → 再打 tag /
  发 Release;顺序不能反。
- CHANGELOG 条目格式:倒序排列;`## vX.Y.Z — YYYY-MM-DD` + 类型(feat / fix / docs / chore)+
  要点 bullet + 相关链接(issue / PR / discussion / Release)。

## 项目一句话

`dsh-gitbash-shell`:Windows 上给 dsh 提供 Git Bash 命令通道的插件。
**route B 架构(v0.39.0 起)**:不再替换宿主 `ctx.shell` 执行器(官方 PowerShell 执行器
原样保留,patch 纯新增——DSH STORE 收录合规,见 CHANGELOG v0.39.0),改为:
1) **自有 bash 工具**(`src/bash-tool.js`,对官方 tool-bash 逐调用镜像)执行在**私有
   `GitBashSandboxExecutor` 实例**上(`src/shell.js`,继承官方 `@deepseek-ai/dsh-bash-sandbox`,
   于私有 cordis scope 构造,永不注册为 `ctx.shell` 服务);
2) **行内工具补位(v0.35.0 起,默认)**:`src/inline-tools.js` 在 `agent/created` 时按工具面
   为**官方四个 preset** 注册自有 bash 工具;官方 `pwsh`(真 PowerShell)默认隐藏
   (`pwshTool` 开关显示);`pwsh7` 旁路已随 route B 退役;`gb_*` FastCtx 文件工具
   (`src/fastctx-bridge.js`,与 dsh-ops 自动让位);
3) 声明式 preset 变体(`src/index.js` + `src/compositions.js`,`variantPresets` 开关**默认关**,
  开启时以 `ctx.agentPresets.register` 注册 standard/minimal/ptc/cordis 四个 `* · Git Bash`
  变体;启动时单向清理旧物化残留目录,清理不受开关影响);
4) 不再发布 `gitBash` 协作能力,也不再读取 `ptcCordisPreset`:v0.63.0 起联动代码整体删除。

## 核心不变量(改代码前必读)
0. **声明式唯一路径(v0.32.0 起)**:宿主下限 `>=0.2.2-rc.1`(兼容 0.2.2-rc.5、0.3.0-rc.*、0.4.0 代(至 0.4.0-alpha.2)与 0.4.1 代(以 0.4.1-alpha.1 验证),差异运行时探测)(兼容门禁 `plugin-compatibility.ts` 优先读 `engines.dsh`,只要存在该字段就忽略 peer,`semver.satisfies` 以 `includePrerelease: true` 求值;peer 同步声明同一 range 并标 `peerDependenciesMeta.optional`,否则 autoInstallPeers 场景下对只有 prerelease 的 `@deepseek-ai/dsh` 解析失败),**era/物化/present/rows/detectPeerCoverage 已全部删除**——`apply()` 直走声明式注册 `runDeclarativeEra`(v0.35.0 起受 `variantPresets` 开关门控,默认关=desired 为空集,见 §4l),各代共走这一条声明式路径,差异只体现在 hostExtras 探测出的行方言。要点:四个变体由 `pluginsFor({ kind, skillsDir, hostExtras })` / `minimalPluginsFor({ bashPath })` 生成行集(`src/compositions.js`,镜像官方 0.3.0-rc.1、0.2.2-rc.5、0.4.0 代(至 0.4.0-alpha.2)与 0.4.1 代适用的 standard/minimal/ptc/cordis 行切分 + Git Bash 增量;0.4.1 代增加 `tool-cua` 行与 `availability` 元数据、官方 cordis preset 已删除;可选行由 `hostExtras` 按包探测(见第 8 条);minimal 变体由 `minimalPluginsFor({ bashPath, hostExtras })` 生成;minimal 的 PTY 行 `bashPath` 由 index.js 经 `minimalPtyBashPath(readBashResolution)` 每次注册时懒解析喂入——解析失败兜底可见默认路径,见 §4h 的两条硬边界与 issue #15);cordis 变体的 skills 直接指向 `@deepseek-ai/dsh-agent-preset` 包旁目录(现场解析,不拷贝);**preset id 永不随官方改名**(`code-gitbash` 保持历史 id——会话钉在 id 上,改名即 preset not found);预设清单沿用行配置 `presets`(Config 的普通字段,改动触发重挂载);reconcile 必须**先退役再注册**(宿主 registry 拒绝重复 id)。`runDeclarativeEra(ctx, presetIds, readBashResolution, readVariants)` 不再接收去重开关或读取 peer 能力;`ctx.use`/`ctx.plugin` 兼容挂载见 `src/cordis-mount.js`(旧版 cordis 子上下文裸读 `ctx.use` 会抛错,必须 try/catch)。**设置面**:host 半**顶层 await 经 `src/schemastery.js` 解析 schemastery** 并导出 `Config`(开关直接 `.volatile()`;拿不到 schemastery 时 `Config = undefined`,插件照常挂载;取哪一份由**语义能力**决定,见 §4k),apply 内 `makeLiveReader(ctx, config)` 供所有翻译层消费点(shellEnv 解析器、prompt 组装、tools/execute、post-execute、posix 指示闭包、adoptSidebar)逐次读取;client 半经 `configForms` 挂详情页设置卡;**挂载行 id `gitbash-shell`**(同时是 configForms key)。**绝不用顶层静态 peer import(v0.24.3 加固)**:`@deepseek-ai/schemastery` 是 peer,普通 Node 从本包位置解析不到它;顶层静态 import 一旦失败,dsh Loader 把插件行的导入失败当**非致命跳过**(`vendor/loader/src/config/entry.ts` `_init()`:logger.error + return,永不建 fiber)⇒ 本插件连 preset 变体、执行器接线与 client 半全部消失,而宿主日志全绿(与 dsh-better-workspace issue #9 同一失败类;已用"除静态 peer import 外完全相同"的夹具插件实证)。冒烟有"不得出现静态导入行"断言。**legacy settings 面已整体删除(v0.32.1)**:宿主侧的 namespace 注册块、makeLiveReader/dialectSettings 的 era 探测、四个 settings.get(ns) 读取器与 client 半的 settingsScope 注入 + settings.plugin.item 旧座位全部移除(宿主 settings 服务只余 describe/update;冒烟守卫「源码不得再出现 settings.register/SETTINGS_NAMESPACE」);设置面只剩行 Config + configForms 详情页卡这一条路。

1. **执行器替换 full-access argv；Windows 未验证受限能力必须 fail-closed**:
   沙箱/生命周期基础设施沿用 `@deepseek-ai/dsh-bash-sandbox`;full-access 必须显式 Git for Windows
   argv（裸 bash 会命中 WSL 占位）。Windows read-only/workspace-write/缺失策略在工作目录准备、
   Jobs admission 与 spawn 前拒绝（`experimentalNative` 默认 true）；不得自动换工具/模式。
   按 PR #26 维护者裁决，用户可实时关闭该 volatile 行 Config 开关，恢复明确标注 unconfined
   的旧 Bash 行为并注销 native/path 两工具；旧 SDK 引用必须拒绝，新 native spawn 必须重验开关。
   独立开关 `pathTool`（默认 true，volatile）只控制 `gitbash_to_native_path`：关闭即注销该工具并拒绝执行，
   `gitbash_native`、fail-closed 与路径方言不受影响；`experimentalNative` 仍是总闸（关时两者都不可用）。
   volatile 刷新同时监听 `experimentalNative` 与 `pathTool`，工具面可见性重启 DSH 后更新。
   拒绝使用实际宿主 SandboxUnavailableError，导出缺失仍必须拒绝；官方 root provider 不变。
   **拒绝不是恢复真围栏**。匹配的现代 MSYS signal pipe 有显式 SD 且缺 restricting SID，
   cygheap 为 VirtualAlloc；实际 Core 已补 TokenDefaultDacl。不得再用“只补默认DACL/所有未来版本
   无解/用户-only cygheap 映射”的历史泛化论断。新 IPC/OS 方案必须实际正负权限验收；文件工具
   policy 另属一层，拒绝不得绕过。侧栏交互终端/minimal PTY不因此获得围栏。
   历史复现见 CHANGELOG v0.13.2；当前实施与独立验证见 CHANGELOG。
   **执行器契约(0.2.2-rc.1 起;issue #6 复盘)**:① `Config` 的六个继承字段
   (`cwd`/`timeoutMs`/`maxTimeoutMs`/`maxOutputBytes`/`maxSpillBytes`/`graceMs`)**必须
   `.volatile()`** —— 基类把它们读成 `Volatile<T>` 并一律 `.get()`,裸值会让**每一次 shell
   调用**抛 `config.timeoutMs.get is not a function`(整个 `ctx.shell` 失效);插件自己的
   `bashPath` 保持裸值。② 抽象面是 `resolve` + `execute(spec)`/`executeArgv(spec,argv)`;
   `run`/`start` 已删除,后台执行 = `onExpiry: 'none'` 的一次 execution,前台/后台由调用方是否
   await `result()` 决定 —— 所以**必须覆盖 `execute`** 才能让"全权访问走 Git Bash argv"
   "win32 未验证受限能力拒绝启动"两条成立;父类的 `decorateResult` 是私有的,就地记忆化投影由
   本插件的 `decorateExecution` 复刻。③ `settings` 只有 `describe()`/`update()`:读插件设置
   用 `describe()` 里本行(行 id `gitbash-shell`)的表单值。
2. **组合数据可审查(v0.32.0 起)**:四个变体的行集是 `src/compositions.js` 里**已提交、可 diff 的
   JS 数据**(新时代的等价物;assets 目录已随物化路径删除),绝不引入运行时读内置 preset 合成行集的
   逻辑——组合要可审查、可对照。对齐纪律见第 9 条(fixture 锁官方行序列)。
3. **旧物化残留只删 marker 判定 unmodified 的(v0.32.0 保留的升级路径)**:`cleanupLegacyTrees()`
   在声明式注册前跑,`.plugin-managed.json`(managedBy + 逐文件 sha256)是唯一判据——
   `unmodified` → 删 + 日志;`user-modified` / `foreign`(marker 不识别)→ 绝不碰。
   这是**单向清理**:声明式 era 本插件再也不写任何目录。
4. **`gitBash` 协作能力已于 v0.63.0 删除**:不再 `ctx.provide('gitBash', ...)`;`tool-cua` 包
   仍是 0.4.1 代判据,`availability` 元数据仅在 0.4.1+ 宿主传递。
 4a. **inspect-registry shim 的安装时机(v0.7.2,对齐 ptc 0.6.3)**:shim 曾在 apply() 里
    一次性 ctx.get('cordisInspect') 采样——宿主 runner 行激活晚于本插件行,服务尚未
    provide,shim 静默未安装,之后第二个 cordis 模式 preset(如内置 cordis + cordis-gitbash)
    挂载即撞 "already registered" 直到重启。修复:ctx.inject(['cordisInspect'], ...) 服务
    就绪那一刻安装,与行激活顺序无关;上游形状不符时仍防御式退化为裸挂。动到 shim 需重跑
    「cordis 先挂 + 选 cordis-gitbash 成功」方向验证。
 4b. **统一 POSIX 路径方言 + MSYS 根翻译层(v0.8.0;实现自 v0.48.1 起集中在 `src/path-dialect.js`,index 仅装配与 re-export)**:指令(order 126)升级为
    「本机工具一律 MSYS 盘根 /c/ 形式」(含改写规则:反斜杠/盘符事实与工具输出
    的 Windows 路径一律转写回 /c/);host 侧全局 tools/execute wrapper 把路径参数
    字段(内建工具按 `LOCAL_PATH_FIELDS` 逐个声明，兼容桥和用户明确指定的本机工具按字段白名单)
    的 /x/ 前缀改写为 X:/(Node 文件工具把 /c/ 解析到当前盘符下的错误路径;bash
    的 command 字段不动——那是 Git Bash 母语)。覆盖模型直调、PTC run_code 子
    分发(sub-calls go through its execute)、动态 Cordis 工具。契约注记:
    tools/execute 官方契约写「只能改 signal」,实现层 mutableExec 同对象透传
    给工具体;wrapper 防御式写入(冻结即吞异常降级),上游收紧时自动退化为
    纯指令模式。指令文本改动需同步复核 smoke 的翻译断言。
    **工具级闸门(v0.55.2,issue #48)**:字段名命中还不够,`translateDispatch` 顶部先判 `isLocalToolName`——只有本机工具(官方文件/shell 工具、`ops_*`、`gb_*`,以及 Config `localTools` 里补的精确名或 `前缀*`)才翻译字段、拆 glob 绝对 pattern、改 run_code 字面量;WSL/SSH/远程/容器/未知工具原样透传,返回同一 arguments 引用。根因是旧实现按字段名无条件命中:`dsh-wsl-tool` 的 `file_path: /home/...` 被改写成 `C:/Program Files/Git/home/...`。新增本机工具时改 `LOCAL_TOOL_NAMES`/`LOCAL_TOOL_PREFIXES` 或让用户填 `localTools`;测试锁在 smoke 的 `issue #48: only tools that run on this machine get the MSYS rewrite`。
    **设置化(v0.9.0;旧 settings.plugin.item 座位已随 v0.32.0 删除,现为 `plugins.bundle.config`
    详情页卡——`configForms` 座位,两段式注册形状不变)**:方言由 `posixPaths` 门控，默认开启。
    host 侧指令 text 闭包读设置(关→空文本,组装期丢弃,零提示噪声),wrapper
    每次分发读同一值(关→原样放行)。设置 schema 必须 schemastery(动态 import,
    冒烟零依赖);读取一律走 makeLiveReader 的行 Config 快照(v0.32.1 起
    settings.get(ns) 读取器已删)。
    **源头替换(v0.10.0,默认开启)**:开关语义升级为「模型看到的官方提示词的路径方言版本」——
    开启时 system-prompt/assemble waterfall 把 assembly 的 sections[].text、
    contexts[].text(跳过自身指令防套娃)与 variables 值里的 Windows 绝对路径
    **原位替换**为 /c/ 盘根(windowsToMsys 纯函数:引号内含空格路径整体翻译、
    裸路径到空白/闭标点截止,lookbehind 排除 URL scheme 与 file://);不删减任何
    官方内容、不动工具 schema(官方工具描述无盘符示例,盲改有 pattern/default
    误伤风险)。指令缩为一句纯事实(源头已统一,无校准规则)。默认 posixPaths=true。
    **ModuleLoader 契约(v0.10.1 事故修复)**:client 半的 factory(require) **必须
    return module.exports**——漏掉 return 时模块物化为 undefined,浏览器插件行报 invalid plugin
    received undefined(0.9.0 埋雷、0.10.0 首启才炸;agent-lang client.js L587 同款 return,smoke 已加防回归断言)。
    **翻译层冻结修复(v0.10.2)**:registry 在构造 exec 时即 deepFreeze(arguments)——
    原地写入严格模式下抛 TypeError 被防御吞掉、静默不翻译(0.10.0/0.10.1 真机 read /c/ 报 C:/c/...);
    改为纯函数返回新对象 + wrapper 替换 exec.arguments 属性(exec 本体到 tools/result 才
    freeze,signal 替换是 registry 自有先例)。smoke 加冻结输入用例锁定。
    **两段式槽注册(v0.10.3)**:slots 卡片的正确形状是
    slots.inject(洞名, 回调),回调体内 return slots.register(options, card)——直接把
    (options, component) 作为 slots.inject 的第二三参会静默不注册、卡片永不出现
    (agent-lang/better-workspace 均两段式;smoke 已加形状断言)。
    **输出侧回流(v0.10.4 起;v0.23.0 换挂点)**:成功结果的路径元数据(read/read_image/write/edit 的
    path、glob paths[]、grep matches[].path、present files[].path)改写回 MSYS 方言;文件内容行与
    错误结果绝不动。**挂点从 v0.23.0 起是 `tools/execute` 的返回包装(自作结果),不再是 post-execute
    的 `value` 决策**——原因见 §4d 的铁律;整值路径统一走 `driveToMsys`/`pathEcho`(带空格目录不再
    混合方言,散文面另有正则规则)。
    **官方 shell-env 事实(v0.11.0)**:方言声明进驻官方 `dsh-shell-env` 注册表(宿主层
    服务,web 组合注入、实测下发 DSH_WEB_URL/DSH_HOME/DSH_SESSION_ID/DSH_SHELL=1,bash 工具
    schema 官方措辞本就指向 $DSH_*「inspect them when needed」)——ctx.inject(['shellEnv'])
    服务就绪即注册贡献者 `gitbash-shell`,键 `DSH_PATH_DIALECT`(值 `msys`);resolver 每次
    执行读活设置(关→返回空对象,免重注册),unregister 经 envCtx.effect 挂插件 fiber 可逆;
    组合里没有该服务时静默无操作。DSH_HOME/DSH_SHELL/DSH_SESSION_ID 为注册表保留键,不可也
    不应覆盖。提示词源头替换(说一次)+ 运行时环境事实(按需核验)互为印证。
    **虚拟挂载表翻译(v0.17.0)**:入参翻译升级为「盘根 + Git Bash mount 表」两级——`/tmp`→用户 TEMP、`/dev/null`→`\\.\NUL`、`/usr` 系→Git 安装根(buildTranslateEnv 进程内一次探测,默认安装 + PATH 候选 bash.exe,以 `<root>/usr/bin` 存在性排除 WSL shim)、`~`→`$HOME`、裸盘根 `/c`→`C:/`;全部段边界 + 大小写敏感(忠实 msys 挂载表,`/Tmp` 不匹配),探测失败即 no-op。**铁律**:`/dev/null` 只能映射 `\\.\NUL` 设备路径——裸 `NUL` 字符串经 libuv 相对路径会在 cwd 创建真实文件(非即焚);harness 文件工具的 realpath 步骤不支持设备路径——文件工具直接 read/write `/dev/null` 报 EINVAL(如实、无副作用),设备语义经 bash 使用;glob 绝对 pattern 按「首个通配符前目录前缀」拆成 `{path, pattern}`(仅 glob 工具、绝对 pattern 覆盖已有 path);present 的嵌套 `files[].path` 入参 + 出参回流均覆盖;出参 TEMP 前缀回显为 `/tmp`。完整设计与实测矩阵见 CHANGELOG v0.17.0。
 4c. **run_code 程序内的路径字面量(`rewriteCodePaths`,v0.20.0 起已翻译;2026-09-19 立)**:翻译层的第三张
    面孔。前两张是「工具入参 / 出参」,而 run_code 交给原生 Node 执行的**程序源码里的路径字符串是程序
    数据**,由 Node 自己解析——`/c/Users/...` 会落到 `<当前盘符>:\c\Users\...`(实测真写出过
    `C:\c\Users\kanna\sandbox\...`)。默认 Strict 保留所有字面量，Node 动态路径用实际可见的 `gitbash_to_native_path` 返回的 `native_path`。只有显式 `programPathMode: legacy` 才在 tools/execute 调用
    `rewriteCodePaths`:逐字节扫描源码(注释 / 单双引号 / 模板字面量 / 正则 / 插值 / 转义),把**整体
    就是一条绝对 MSYS 路径**的字面量按**同一张挂载表**翻译(盘根、`/tmp`、`/dev/null`→NUL 设备并
    转义、`/usr` 等 Git 根、`~/...`)。**铁律**:
    ① **任何不确定 = 整份 no-op**(未闭合字面量、走不到头的模板/正则、翻译结果里出现该字面量的引号、
       反引号语境下出现插值起点),绝不半改——半改的程序比不改更糟;
    ② **只翻「整体是路径」的字面量**:注释里的路径、带 scheme 的串、`$VAR`(JS 字面量是数据,不做
       shell 展开)、已是 Windows 形式、相对路径一律不动;
    ③ **运行时语言门控**:只对调用 agent 的实际 `ptcRuntime.language === "typescript"` 添加 JavaScript prelude 和改写源码;Python/未知语言不改源码,不能用全局 peer 意图推断。
    ④ **开关独立**:设置卡只写 `programPathMode` 和 `programTemp`。后者未指定时继承旧 `codePaths`（默认开）。缺省或显式 true 都不能启用 Legacy。Strict 加关闭 TEMP/TMP 保持源码原样。`posixPaths` 仍是总开关。
    仍**不在覆盖内**:动态拼出来的路径(`'/c/' + name`)与插值模板——只有「整条路径是一个字面量」才
    可判定,其余靠指令表述说清(模型侧纪律:程序里的路径写成实路径)。同源官方事实:run_code 的
    `process.env` 为空是**设计**(「empty model environment」,runtime.spec 断言 `env === []`),
    `os.tmpdir()` 在 Windows 上得到 `undefined\temp`。
    改动这一层必须跑 `tests/smoke.mjs` 的「run_code program literals」矩阵(翻译 / 不动 / 整体 no-op
    三类,含 `/dev/null` 经 `eval` 求值、正则引号与除法不串味)。
 4d. **失败有「两个面」,必须同方言;以及行尾值为什么是 `input`(v0.22.0)**。
     「翻译层」的第四张面孔是**失败文本**:一次失败同时产出 `content`(模型在失败调用上读到的文本、UI
     卡片)与 `error.message`(PTC 桥交给程序的那条 `ToolCallError` 消息)。只翻 content 时,程序里
     `catch (e) { console.log(e.message) }` 会打出 `C:\Users\...`,而同一失败在未捕获面是 `/c/...`
     ——同一错误两种方言。修法:`tools/post-execute` 对同一 result 的 `error.message` **原地改写**
     (注册表在 `normalizeDispatchResult` 按**引用**透传 error,直到 `materializeFinalResult` 才快照,
     故这次写入同时到达 PTC 桥与最终记录)。**铁律**:① 绝不用官方 `block` 决策去改 message——它会重建
     `{ message }` 并**丢掉 `error.info`**(`FS_NOT_FOUND` 等结构化身份,记录/UI 在用),冒烟断言锁死正文
     不得出现 `kind: 'block'`;② 改写函数对冻结/缺字段/非字符串一律 no-op(内容面仍独立生效),
     半改不算改;③ `/tmp` 回显必须覆盖**句子中间内嵌**的路径(`msysEcho` + `mountTempRoot`),
     成功面(`rewriteResultPaths`)与失败面共用同一个 helper,三面同源。
     **行尾值**:执行器注入的是 `core.autocrlf=input` + `core.eol=lf`(**不是 `false`**)。实测:在已经是
     CRLF 工作区的仓库里(Windows 默认 autocrlf=true 检出的仓库),`false` 会让 `git diff` 把工作区 CRLF 与
     索引 LF 逐行比对 → 整文件飘红、`git add` 连行尾差异一起暂存(同仓库实测 4387/4233 行,而 `input`/`true`
     只有真实改动的 198/44 行);input 提交侧归一 CRLF→LF、检出侧永不写 CRLF。**精确措辞(重启后实测)**:
     它让 git diff 在 CRLF 工作区里**没有幻影改动**、真实改动只算自己(scratch 仓库:纯 CRLF 差异 →
     diff --shortstat 为空;再加一行 → 1 file changed, 1 insertion(+)),但被 touch 过的文件**仍会被
     git status --porcelain 列为 modified**(stat 层报告,Linux 遇到 CRLF 工作区同样如此);代价是
     git diff 对将被归一化的文件打一行 stderr 提示(如实告知即可)。
     改这一层必须跑冒烟里的「one dialect on BOTH faces」与「post-execute branch」两例。
     **成功面为什么不能挂 post-execute(v0.23.0,issue #2 的结论)**:注册表禁止同一条决策同时带
     `content` 与 `value`(`postExecute` 抛 `cannot replace both value and content`,且抛在整条瀑布
     收束之后、任何监听者 try/catch 之外 → 调用直接 isError)。所以:①**成功面一律在 `tools/execute`
     里自作结果**(`{ ...result, value }`;宿主 `normalizeDispatchResult` 会用新 value 重渲染 content),
     **任何决策上都不得再出现 `value` 键**;②失败面留在 post-execute,且**只产 `content`**(`value` 对
     失败结果本就非法),两边都不可能撞车;③结果未变时必须返回**原对象**,否则白白触发一次重渲染。
     ④整值路径走 `pathEcho`(盘符前缀 + 分隔符归一 + `/tmp` 挂载),**绝不把整值丢给散文改写器**
     `windowsToMsys`——它遇空格即断(issue #3:带空格目录回流成 `/c/my dir\f.txt`);散文面则只允许
     「空格后那个词自带分隔符」时跨空格,免得把英文吞进路径。
     改这一层必须跑冒烟里的「one dialect on BOTH faces」「post-execute branch」「whole-value path」
     「success echo rides tools/execute」四例。
 4e. **与 dsh-ptc-cordis-preset 的联动已删除(v0.63.0)**:不再发布 `gitBash` 能力、不读取 `ptcCordisPreset`、不再有 `suppressPeerCordis` 配置/设置卡分栏/去重逻辑;`src/cordis-mount.js` 新增 `ctx.use()`(0.4.1+)配合旧宿主 `ctx.plugin()` 的兼容挂载。详见 CHANGELOG v0.63.0。
4f. **Python PTC 后端已随官方删除(v0.56.0)**:dsh 0.2.3-alpha.1 起删除了 `ptc-runtime-python`
     与实验包 `@deepseek-ai/dsh-experimental-ptc-runtime-python`。本仓库因此删除 `pythonRuntime`
     镜像设置卡、`pythonActive` 组合互斥、peer `pythonBackend` 读取与全部「python switch」测试/文案;
     `run_code` 只保留官方 Node/TypeScript 后端。不要再为旧宿主恢复这条路径;`native-executor` 的
     Python 源码原样透传与 `tests/audit-preview.mjs` 的 Python 用例仍属运行时语言判定,不是 PTC
     Python 后端。

4g. **子代理/队员的方言开关(v0.27.0,`subagentDialect` 默认 ON)**:用户要求「专门给个设置是否让子代理/队员也使用 Git Bash」。
     - **语义**:默认 ON = 委托代理(子代理、团队队员、嵌套子代理)与主代理享受**同一条方言链路**;OFF = 方言只对主代理生效,委托请求回退官方 shell 语义。
     - **委托身份的判据(纯函数 `isDelegatedAgent`)**:会话头 `origin === 'subagent' || delegationDepth > 0` —— 与 dsh 自己的
       `packages/deliverables/workspace-changes/src/index.ts:59-60` 同一对字段,由子代理驱动在 `packages/subagent/subagent/src/child-agent.ts:139-155` 打上。
       **未知形状一律 false(不视为委托)**:保留方言是有利方向,`agent` 缺失的诊断组装必须照旧。
     - **唯一判定点 `dialectApplies(dialect, agent)`**,五个消费点共用它:① `system-prompt/assemble` 的源头改写与 run_code 句;
       ② 指令 context 的 `text(context)` provider;③ `tools/execute` 的入参翻译 + 成功面回显;④ `tools/post-execute` 的失败面 content/message;
       ⑤ `shellEnv.resolve(execution)` 的 `DSH_PATH_DIALECT` 事实。**任何新方言消费点都必须接同一个 gate**,否则会出现"半方言"。
     - **能力边界(必须如实写进文档)**:dsh **每进程只有一个 shell 执行器**(`ctx.shell` 是单例服务),所以 Git Bash **二进制本身仍是全局的**;
       这个开关管的是方言/翻译层。关闭后委托代理看到与写出的是 Windows 形式路径,而 Git Bash 同样接受 `C:/...`,行为自洽。
     - **读取**:本行 Config 的 volatile 布尔 `subagentDialect`(默认 true);缺键 = true
       (`v.subagentDialect !== false`)⇒ 老配置行为不变。21 语言文案 `sub.label`/`sub.hint`。
     - 改动必须跑冒烟里的「subagent switch」三例 + 真机两态(见 CHANGELOG v0.27.0 的装置:真 root/child/nested agent + 真 assemble 调用)。

4h. **bashPath 解析链与两条硬边界(v0.28.0,issue #11;懒化与 exec-path 层 v0.33.0,issue #13)**:用户机器上 Git 装在
     `Q:\Git` 而 patch 写死 `C:/Program Files/Git/bin/bash.exe` ⇒ **每条命令 spawn ENOENT**;而 dsh 每进程只允许一个
     `ctx.shell`,**整个会话的命令能力归零且无提示**。本版把解析统一、并把"没有 Git Bash"
     变成可引导的显式失败。**v0.33.0(issue #13)补的另一半:解析结果绝不在 apply() 期冻结** —— 那一刻
     `loader.resolve('gitbash-executor')` 会因行不在 root 树而 throw、settings 服务可能未注入,冻结的空值让
     "配置正确"被误判为"未配置"而跑自动链;同一次启动里执行器(懒解析)正常而日志/弹窗/终端接管(冻结值)失败,
     **两条路径相反结论**。修法:`readConfiguredBashPath()` / `readBashResolution()` 两个懒读取器,**每个消费点
     逐次重读**(capability 全 getter、status 路由 fresh 重读、pathmap/翻译层、两侧终端接管),`gitbash-shell` 行的
     值直接读 apply() 的 `config` 参数(`rowBashPath`,volatile ref 三态,不绕 settings 服务);启动日志 boot +
     settle 两段(失败且显式层为空时轮询 250ms×20 仅 win32,翻转后补打 settled 段;terminal 接管挂 `onBashSettled`
     通知,boot 失败→settled 成功无需重启即可接管)。**防回归断言在冒烟「explicit tier is LAZY」**:源码不得再现
     `const configuredBashPath = effectiveConfiguredBashPath(` / `const bashResolution = resolveGitBashCached(`。
     **executor 行只走 entries()**:bundle-patch insert 的行挂**所属插件 subtree**,
     `loader.resolve('gitbash-executor')` 从 root 树查找**恒 throw**。`executorConfiguredBashPath` 只迭代
     `loader.entries()`(含 subtree)按行自身 `options.id` 匹配;没有 `entries()` 的 loader 读 `''`。
     冒烟「executor row lookup reads entries() only (dsh >=0.2.2-rc.1 subtree layout)」锁死这一形状。
     - **两条硬边界(用户明确表态,高于任何"为了不报错"的降级提议;动这层前先问用户)**:
       ① **永不回退**:找不到 Git Bash 就**只报错 + 引导**,绝不换 pwsh / cmd / WSL bash / MSYS2 bash 顶上,
          也不做"暂时留个能跑的"。理由(用户原话):"人家大可自己卸载插件,既然人家下载了我们插件就是要用。"
       ② **只认 Git for Windows 的 bash**:WSL(`C:\Windows\System32\bash.exe`、WindowsApps 别名)、
          MSYS2、Cygwin 的 bash **一律不算命中**,宁可报错("绝对不能用 wsl")。
     - **解析链(`src/bash-path.js`,唯一实现;执行器与翻译层共用同一 memo)**,顺序即契约:
       1. **设置里填的**:`gitbash-executor` 行 config(翻译层经 `executorConfiguredBashPath`
          的 **entries()** 读到 —— 见上) > `gitbash-shell` 行 `bashPath`(apply() 的
          `config` 参数,`rowBashPath`) > 空(=自动链)。**显式值即答案,失败也不换别的**。
       2. **默认安装位置**:`C:/Program Files/Git/bin/bash.exe`(主)、`%ProgramFiles(x86)%`、`%ProgramW6432%`、
          `%LOCALAPPDATA%/Programs/Git/bin/bash.exe`。
       3. **PATH**(用户+系统,进程级已合并)逐目录 `bash.exe`;**黑名单在这些候选之前生效**。
       4. **PATH 上的 `git.exe` 反推**(`<gitdir>/../bin/bash.exe`、`<gitdir>/../../bin/bash.exe`)。
       5. **`git --exec-path` 反推 + GitForWindows 注册表(v0.33.0,issue #13)**:对 PATH 上第一个 `git.exe`
          (Scoop/choco 的 **shim** 也照常启动真身)跑 `--exec-path`,从输出向上 ≤5 级找「同时含 `cmd/git.exe`
          与 `usr/bin/bash.exe`」的目录 ⇒ `<root>/bin/bash.exe`——兼容 `mingw64`/`ucrt64`/旧 flat `libexec`
          三种布局;MSYS2 的 `usr/libexec/git-core` 根上没有 `cmd/git.exe`,天然不产出候选。随后兜底
          `InstallPath` 注册表(`HKLM\SOFTWARE\GitForWindows`、`HKLM\SOFTWARE\WOW6432Node\GitForWindows`、
          `HKCU\Software\GitForWindows`;官方安装器写的,Scoop/便携通常没有,故列 exec-path 之后)。两者同报
          source `exec-path`;纯函数 `execPathBashCandidates(execPath, exists)` 独立可测;候选仍过下面全套判据。
       6. **注册表 Path**(`HKCU\Environment`、`HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment`,
          覆盖"GUI 启动时 PATH 快照过期");`reg query` 走 **argv 数组**,不拼字符串。
       7. 全落空 ⇒ `{ ok:false, path:'', tried:[…] }` + `bashResolutionReport()` 的 fail-loud 文案。
       (探测子进程一律 **spawnSync + piped stdio**:execFileSync 同步家族在子进程失败时把 stderr 直接泄漏到
       宿主日志 —— reg 的 GBK 错误文本以乱码刷屏,v0.33.0 实测修正。)
     - **判据(缺一不可)**:黑名单(`system32`/`windowsapps`/`msys`/`cygwin`/`wsl`,归一化后逐段匹配,先于探测)
       → 形状 `<root>/bin/bash.exe` → `<root>/cmd/git.exe|bin/git.exe` → `<root>/usr/bin/bash.exe` →
       (`<root>/mingw64` 或 `<root>/usr/bin/msys-2.0.dll`) → `<git> --version` 含 **`.windows`**(`.windows.` 或自定义 `.windows-` 后缀)→
       **一票否决**:实跑候选 `bash -c "uname -s"` 必须是 `MINGW32_NT-*`/`MINGW64_NT-*`。
     - **失败的用户可见面**:① 启动日志打印完整报告(当前值/逐条探测/去哪改/下载链接/"不回退"声明);
       ② win32 注册 `GET /dsh-gitbash-shell/api/status`(可选服务 `ctx.inject(['webServer'])`,绝不硬 inject);
       ③ 客户端半在 `shell.overlay` 上弹一次(仅 win32 且 `ok:false`,同 boot 一次、`sessionStorage` 记关闭),
       内含**探测清单 + 内联 bashPath 编辑(写 `configForms` 的 `bashPath`)+「去下载 Git for Windows」**。
       **`cordis.patch.yml` 纯新增**:只插 `gitbash-shell` 行,不改任何官方行;旧 profile 的
       `gitbash-executor.config.bashPath` 仍经 `entries()` 兼容读取。
     - **深链结论(实测)**:官方设置页**没有**公开 API 能跳到指定插件的设置卡
       (`openSettings`/`openSection` 只发给 `settings.launcher`/`settings.onboarding` 占用者,面板状态是
       `ui-settings-general` 私有 store;`ctx.shortcuts` 也没有按 id 执行命令的入口)⇒ 因此弹窗**自带编辑器**,
       用户不必去找设置页;文字指路作为兜底。上游若开放深链 API,这里可以直接换成按钮跳转。
     - 改这一层必须跑冒烟里的「bash resolution」四例 + 「no-fallback guards」+「missing-bash popup」+ 真机弹窗读数。

4i. **官方侧栏终端(「新建终端」)自动接管(v0.29.0,task-25)**:dsh 自己的终端由 **`terminal-controller`** 行决定 shell
     (未配置 ⇒ `subprocess.terminalEnvironment().defaultShell`),与本插件的执行器是两条独立链路;在 PATH 的 `bash`
     指向 `C:\Windows\System32\bash.EXE`(WSL 启动器)的机器上,新终端就是 Ubuntu。
     - **官方 settings 服务写不了它(实测)**:`SettingsService.write()` 只接受 **volatile** 字段
       (`volatileForm(schema) === undefined` ⇒ `Plugin entry "…" has no volatile fields`),而 `TerminalController.Config.shell`
       是普通字段;探针里 `settings.update('terminal', {shell})` 抛 `No configurable plugin entry "terminal"`。
     - **可行通道 = `configEditor.edit(entry, change)`**(官方设置 UI 的同一个 API,"ordinary fields keep normal lifecycle
       rules")⇒ 写入**无需重启**(运行中的 `ctx.terminalController.config.shell` 立刻是新值),落盘到 profile patch 层,
       由官方 YAML 编辑器保留注释、按 `id` 合并。**不要**改官方包。
     - **硬约束(Lead 裁决 2026-09-26,验收会独立 grep)**:① 只能经 `configEditor.edit()` 写入,**src/ 里绝不能出现**
       对 profile patch(`cordis.patch.yml` / `patchPath`)的 `writeFile`/`writeFileSync`/`appendFile`/`appendFileSync`
       或任何 fs 直写(冒烟有断言);② **只写空的**;③ 同值不写(**幂等**,验收看二次启动 patch 的 md5);
       ④ 异值(用户显式选择)**绝不覆盖**,只记日志;⑤ **写入后必须读回校验**,不符 ⇒ `write-failed` + fail-loud,
       日志必须给出可执行下一步;⑥ **回退语义**:关开关只阻止**以后**的写入,**不会**删除已写入的字段 ——
       要彻底恢复原样需删掉该行 `shell` 字段并重启(README 与 21 语言 hint 都写明);⑦ 未改 `shellCandidates` ⇒
       菜单里仍可能列出解析到 WSL 的候选 `bash`,被改的是**默认项** —— 文档必须如实说明,别让用户以为整条菜单被换掉。
     - **只写空的**:该行没有自己的 shell ⇒ 写 `{path, name:'Git Bash', args:['--login','-i']}`
       (`-i` 与官方 `profile()` 一致;`--login` 自 v0.63.2 起加入,issue #67:`--login` 读 `/etc/profile`
       设置 `LANG`,实测非 login 下 `LANG` 为空回退 C locale 导致中文乱码,`--login -i` 下 `LANG=zh_CN.UTF-8`。
       **仅限交互式侧栏终端**:agent 非交互命令工具 `src/shell.js` 仍严禁 login argv,见 issue #37);
       已指向别处 ⇒ **绝不覆盖**,只记日志并说明怎么交还。
     - **显示名必须是 `Git Bash`(v0.29.1,用户实测)**:官方 `shellCandidates` 里那条 `bash` 在 PATH 命中
       `C:\Windows\System32\bash.exe` 的机器上会解析到 **WSL**,于是「新建终端」菜单里出现**两条 `bash`**,用户分不清
       ("新增的gitbash显示名称得是gitbash,不然回合wsl的混了")。`name` 只是 `TerminalShell.name` **显示名**,不影响
       解析/执行,但**必须**与 WSL 候选区分开;`shellCandidates` 仍不动。
     - **只迁移"我们自己写下的旧默认名/旧默认参数"**:
       - `args` 只有**恰好等于** `LEGACY_TERMINAL_SHELL_ARGS = ['-i']`(v0.29.0–v0.63.1 本插件默认值)才升级为
         `['--login','-i']`;其它任何 `args`(`[]`、`['-l']`、`['-i','--norc']` 等)都是用户配置,**绝不改动**。
       - `name` 恰为 `TERMINAL_SHELL_NAME = 'Git Bash'` 且 `args` 为旧默认 `['-i']` ⇒ `update-args` 动作
         (**只改 `args`**,path/name 不动),返回状态 `args-updated`。
       - `name` 恰为 `LEGACY_TERMINAL_SHELL_NAME = 'bash'`(v0.29.0 的默认值)⇒ `rename` 动作改 `name` 为 `Git Bash`,
         若 `args` 同时是旧默认 `['-i']` 则一并升级(否则 `args` 原样保留),返回状态 `renamed`。
       - 迁移同样**写回后读回校验**(path/name/args 三项都要对),不符 ⇒ `write-failed`(`[path mismatch]`/`[name mismatch]`/`[args mismatch]`);
         迁移后再跑仍是 `unchanged`(**幂等**,patch md5 不变)。
       - **其它任何名字**(`My Bash`、`Git`、用户手改、空名)⇒ 状态 `kept-user-name`,**不写、不动**(即使 args 是 `['-i']` 也不写) ——
         与"path 指向别处"同级:用户显式起的名就是用户选择(Lead 裁决 2026-09-26)。此类用户如需修复可自行加 `--login` 或清空该 shell 字段。
     - **绝不写没验证过的路径**:`resolveShell` 用 `resolveExecutable()` 校验配置路径,失败**没有回退**、直接让「新建终端」启动失败
       ⇒ 只允许写 `src/bash-path.js` 判据全过的 Git Bash。**写入后必须读回校验**,不符 ⇒ `write-failed` + fail-loud。
     - `shellCandidates` 不动(配置的 shell 恒排首位);菜单里可能仍有一条候选 `bash`(解析到 WSL)属预期。
     - 开关 `autoTerminalShell`(volatile,默认 **ON**);文案 21 语言
       `term.label`/`term.hint`。原 `adoptSidebarShell`(dsh-better-sidebar 通道)**保持独立**,两条互不干扰。
     - 改动必须跑冒烟里的「sidebar terminal」九例(含旧默认 `['-i']` args 迁移与自定义 args 保护)+ 真机五态(空→写 `name: Git Bash` / **历史 `bash` 名字→改名迁移** /
       同值→不写且 patch md5 未变 / 异值→不写 / 开关关→不写),并保留 README 的三步复验清单。
     - **better-sidebar 0.21+ 的 `terminalShell` 已删除(issue #47,v0.55.1)**: 对方的终端标签现在用
       `webTerminals` 终端服务的浏览器本地 shell 偏好(`selectShell`),与官方终端菜单同源。宿主半在
       `adoptSidebarShell` 的 `run()` 里先查 `settings.describe()` 目标行的 schema dict:没有
       `terminalShell` 就 debug 日志后停止,**绝不调用 `settings.update`**(否则每 boot 一条 not volatile
       告警);客户端半在 `adoptSidebar` 开启、Windows、状态路由 `ok:true` 时调用
       `webTerminals.selectShell(resolved)`。这条偏好是浏览器本地值,卸载不还原;不要再把它写成宿主设置。

5. **无构建**:发布产物就是 src/*(assets 目录已随物化路径删除);npm test 全绿即可;安装不触发 lifecycle
   脚本(保持零 allowBuilds 摩擦)。
   **`exports` 必须含 `"./package.json": "./package.json"`(v0.24.3 修,与 dsh-better-workspace
   issue #9 同源)**:桌面 Electron renderer 没有 `ctx.loader.internal`,模块发现回退
   `createRequire(baseUrl).resolve('<pkg>/package.json')`(dsh 源码
   `packages/client/modules/src/index.ts` `locatePkgJson()`)——**该调用遵守 exports map**,缺行抛
   `ERR_PACKAGE_PATH_NOT_EXPORTED` 并被紧邻的 `catch {}` 吞掉,该包被**永久缓存为「非 client 包」**:
   client 半永不进桌面启动图、设置卡与侧栏半完全不生效,而**宿主日志全绿**(CLI/web 宿主走
   `loader.internal` 分支,本机自测永远测不出来)。冒烟有字段断言 + `createRequire(...).resolve()`
   运行时断言双保险。另外三个子路径同为宿主解析面,不可删:`.`、`./shell`(执行器行名)、
   `./client`(client 半入口)、`./locale/*.json`(插件管理页元数据)。
6. **`presets` 配置**:声明式变体清单由 `gitbash-shell` 行 Config 的 `presets` 字段配置,默认 4 个
   (standard/minimal/code/cordis 的 `*-gitbash` id);变更经 volatile-update 触发 reconcile 重注册。
7. **preset id 永不随官方改名,组合对齐由 fixture 锁死(v0.32.0 收敛)**:`code-gitbash` 保持历史 id
   (会话钉在 id 上,改名即 preset not found——dsh 0.1.2 把内置 `code` 改名 `ptc` 时本插件变体 id
   就没有跟随)。变体组合与官方内置 preset 的对齐由 `tests/smoke.mjs` 的
   `compositions: current registry shape and profile-context gates` 一项锁住(era 资产/marker 维度
   已随物化路径删除,历史叙事见 CHANGELOG v0.6.0~v0.31.1)。
8. **未来破坏点跟踪**:官方宣布会话持久词汇(`tool/code-dispatch*`、日志插件名 `tools-code-mode`、
   `:code:` 子调用段)将在 SESSION_FORMAT_VERSION v0→v1 迁移时改名(dsh 仓库 notes
   `2026-08-25-rename-code-mode-to-ptc` 的 Deferred 一节)。落地时复查变体组合是否需要第三形态
   (2026-08-29 复核:dsh 0.1.2-alpha.1 仍为 SESSION_FORMAT_VERSION=0,迁移未落地;2026-09-02 复核:
   dsh 0.1.2-alpha.4 仍为 0,Session 重构只到 branded types,消费面无变化);dsh-better-sidebar
   的命名空间(`terminalShell`/`shell`)演化同样需在其升级后复核。
   **shell-env 键声明精简提案(2026-10-04 追记)**:dsh 仓库 notes
   `proposed/simplification/2026-09-19-shell-env-key-declarations`(proposed 状态)计划删除
   `list()`、`BashEnvVariable`/`BashEnvVariableInfo`、描述对象与仅描述性校验,贡献方声明改为
   **显式只读键集合**;`register`/`collect`/保留键/所有权冲突/未声明输出拒绝/确定性输出/effect 释放
   全部保留。本插件 `shellEnv.register` 的 `variables: { DSH_PATH_DIALECT: { description } }` 是描述
   对象形状——**该提案实施的 dsh 升级必须同步把贡献声明改成键集合形状**(描述本就没有消费方,删除
   是纯减法);§4b 的官方 shell-env 事实段随改。
   **dsh 0.2.1 组合增量已探测式接入(v0.34.0;v0.40.2 对齐 alpha.5,rc.1 同码)**:官方全工具 preset 新增
   `time-context`/`tool-schedule` 两行,极简 preset 新增 image-only `tool-fs` 与专属 compaction 组
   (`isolate` 仅 compaction、无 pruner),alpha.4 起全工具 preset 另有 `tool-plugin-market`
   (standard/ptc 关、cordis 随 profileContext);alpha.3 已把 `schedule_*` 从 subagent 的
   `toolFilter.deny` 移除 ⇒ 插件侧**不再产出任何 toolFilter**。0.3.0-rc.1 至 rc.5 的四份 preset 文本与 0.3.0-alpha.4 完全相同(sha256 核对相同;rc.1 只新增 chat 预设与 order 位移)。
    0.4.0 代(0.4.0-alpha.1 起,至 0.4.0-alpha.2 一致)在 persona 后加入 progress-updates、删除 delegation 组与 workflow-ptc/tool-workflow、
    将三个 subagent 行提到根级,并在 cordis persona 追加定制 Harness 的说明;聊天预设新增的
    optional-working-directory-context/tool-registry-native 不属于本插件的四个变体。
   **0.4.1 代(0.4.1-alpha.1)**:官方内置 `cordis` preset 删除(`cordis-gitbash` 以 `availability: hidden` 保留,默认后继改 `standard`),`standard` 更名传统模式并标 `legacy`、`minimal` 标 `hidden`;新增 `tool-cua` 行(`ptc` 用 `cua`、`standard` 用 `cua_run_code`),`ptc` 增加 `tool-cordis` 且市场行跟随 `profileContext`;由 `probeHostExtras` 的 `toolCua` 探测识别,`availability` 只在 0.4.1+ 传递。
   宿主下限已是 `0.2.2-rc.1`,这些行仍由 `probeHostExtras(ctx)` 从 **`ctx.baseUrl`**(行挂载同一解析基准)逐包 `require.resolve`
   探测(time-context、tool-schedule、plugin-market/tools、compaction-basic、tool-document/tool-office、
   tool-registry-ptc/tool-executor-ptc、progress-updates、workflow-ptc 与 tool-workflow),可用才加行
   (`timeContext`/`toolSchedule`/`pluginMarket` 仅 standard/ptc/cordis 三个 kind,`compaction`
   仅 minimal,`document` 仅 standard/ptc)。官方三套 full preset 自 alpha.3 起 `tool-fs` 无 config、
   `apply_patch` 随 `edit` 默认开启,本插件不再写 `applyPatch: false`;minimal 的 `tool-fs` 仍
   `read: false`/`edit: false`,因此 minimal 变体保持不提供 apply_patch。`tool-subagent-control` 现在
   恒写 `interrupt: false`;`modelSelection`/`modelDiscovery` 与 0.4.0 代根级三个 subagent 行的配置一致。
   探测每 boot 一次、reconcile 重注册复用;任何解析异常降级为「不可用」。**不要**把这些行
   写成无条件(包缺失会拒绝整棵挂载)。官方下一版再加行时:先重跑
   `tests/align-official.mjs`(pins 换新 sha)再决定是否新增探测位。
   **官方 mcp-client 的运行时桥接口子(v0.35.0 追记)**:本插件 `src/fastctx-bridge.js` 的
   自写 MCP stdio 客户端,起因是官方 `@deepseek-ai/dsh-mcp-client` 只能作为**静态行**挂载
   (`command` 字面量、`mcp__<server>__<raw>` 名字、无工具过滤)。官方若开放「运行时以编程
   方式挂载/配置 MCP server 并自定义公开名与 allowlist」的 API,gb_* 桥应整体切换到官方
   实现并删除自写客户端(约 120 行 JSON-RPC 一并退场)。
   **applyEntryPatches 的 buildMap 只递归 group 行(2026-10-12 实证)**:bundle patch 按 id
   **够不到** preset 声明 `config.plugins` 内嵌的行(`vendor/include/src/index.ts`);
   「patch 翻转官方 preset 行」这条路线**永不可行**,除非官方把 preset 行改为 group 载体或
   开放行级 restatement 的非冻结形态——届时重评,当前默认形态是 §4l 的运行时补位。
   **FastCtx 上游停滞监控(2026-10-12 核实)**:上游 yc-duan/fastctx 最后 commit
   2026-08-29、release v0.2.6(8-23)后无动静;fork 维护者 T-Auto/dsh-ops 活跃
   (10-11 仍有 push)。本插件锁 `@dsh-ops/fastctx-win32-x64@0.2.1`(构建自上游
   0.2.6),上游停滞不改变已安装行为;升级决策**以 fork 为准**(换版本 = 改
   optionalDependencies 锁 + 跑 provenance 校验 + 重测 gb_* 出参矩阵)。若 fork 也
   停滞且出现安全通告:`fastctxTools` 开关整体关停 gb_* 即可,插件核心不受影响;
   或换任意 MCP stdio 文件工具(桥的 tools/list 是动态的,FASTCTX_FILE_TOOLS
   名单按 rawName 匹配,理论上兼容任何实现同四工具的 server)。

9. **适配新版 dsh 的核对纪律(2026-09-15 立,dsh 0.1.6-alpha.1 教训)**:组合类插件升级 dsh 时,
   **绝不只看 `src/compositions.js` 的自身 diff**——真正的漂移只存在于「本站组合 × 宿主内置 preset」之间。
   每次跟随升级必须完整做一遍:
   ① **结构化行序列对比**:取宿主当前的预设组合文本 ——
      `packages/bundle/web-app/presets/{standard,cordis,ptc,minimal}.patch.yml`(行位于
      `insert[0].config.plugins`),抽出 `- id:` / `name:` / `disabled:` 三行序列,与本插件
      对应变体(`src/compositions.js`)逐条对齐;**提示词**(persona 的 `prefix:`/`suffix:`
      文本)与**工具行**同样要 diff,不要只看 id 名字。smoke 的
      `compositions: current registry shape and profile-context gates` 锁住对齐。
   ② **行改名是致命项**:dsh 0.1.6-alpha.1 把引擎行 `workflow-worker-thread` 改名 `workflow-ptc`
      并**删除**了旧包(`packages/workflow/workflow-worker-thread` 整包消失)。组合里一行 import
      失败会拒绝**整棵 preset 挂载**(agent-presets `mount.ts`),变体直接不可用——
      不是「少个工具」那么轻。
   ③ **默认值变化同样要跟**:同一版把 `tool-ralph` 改成默认 `disabled: true`(内置预设全改);
      不跟就是「我们的变体替部署偷偷打开了一个已被关掉的工具」。
   ④ **工具面/翻译层覆盖核对(2026-09-19 立,v0.17.0 教训)**:翻译层按「顶层字段名白名单
      (`file_path`/`path`/`workdir`)+ present 嵌套形状」工作,dsh 新版本**新增或改动工具的
      路径参数**是独立于 preset 的另一个漂移源(0.1.5 新增 present 的 `files[].path` 嵌套,直到
      v0.17.0 才覆盖)。每次跟随升级必须盘点**所有带路径参数的工具**:对照宿主工具 schema
      (harness 源码 packages/ 或 `cordis_inspect_list`)检查新字段名、嵌套路径形状、出参路径
      元数据字段;有遗漏则补 `TRANSLATABLE_PATH_FIELDS` / 嵌套形状 / `rewriteResultPaths`,
      并在真机跑一遍「虚拟路径 × 工具」矩阵(~、/tmp、/dev/null、/usr、裸盘根、绝对 glob
      pattern、present 嵌套、bash workdir)。
   ⑤ **审计窗口从「上一个已知可用版本」起算(v0.24.4 立,issue #6 教训)**:上一轮 rc.1 复核只 diff
      `alpha.1 → rc.1`,而本插件的基线是 alpha.1 —— 整个 `0.1.6 → 0.1.7-alpha.1` 窗口(#4587 的
      volatile Config 投影 + shell 包大重构)从未被对照,于是"用户装上就每次 shell 调用报错"这种
      最粗的破坏直接漏过。规则:每次跟随升级,diff 的起点必须是**本插件上一个真机验证通过的宿主
      版本**(不是上一个 alpha/rc),并按下面这张**执行器半消费面**清单逐项对照:
      `LocalBashExecutor.Config` 字段与读法(裸值 vs `Volatile.get()`)、`ShellExecutor` 抽象面
      (`run`/`start` ↔ `execute`,`runArgv`/`startArgv` ↔ `executeArgv`)、`ShellExecSpec`/
      `ShellExecution` 类型面、`confine` 签名、`ctx.subprocess` 与 `ctx.sandboxPolicy` 读取面、
      `settings` 服务方法面(`get(ns)` 是否存在)。**这类契约验证不需要 Windows**:用宿主构建里的
      真实类 + 打桩 spawn 驱动即可(`apps/desktop/.desktop-build/targets/*/dsh/node_modules/
      @deepseek-ai/dsh-bash-*`),CHANGELOG v0.24.4 记录的 12 项集成检查就是这么跑的。
   ⑥ **执行器/呈现架构与工具面观测是独立漂移源(0.2.2-alpha.2 立,v0.44.0 / v0.57.0 教训)**:
      dsh 0.2.2-alpha.2 把工具执行模式从 `dsh-tools` 配置改成显式执行器行(`tool-executor-native`
      / `tool-executor-ptc`,`dsh-tools` 的 `mode`/`maxParallelSubCalls` 改 `z.never()` 直接拒绝);
      alpha.3 又把这两行改名为 `tool-registry-native`/`tool-registry-ptc`,并删除 `ToolsService` 的
      `schemas`/`definitions`/`selectExecutor`/`executable`,只余 `register`/`include`/`get`/`getAll`/
      `restrict`/`guard`/`execute`/`setRoot`。native root 的 `getAll(scope)` 列每个可见工具;PTC root
      只回 `run_code`(program bindings 故意不暴露在 `ctx.tools` 上)。
      **各代现状**:0.2.2-rc.5 只有 `tool-executor-native`/`tool-executor-ptc` 与
      `definitions`/`schemas`,0.3.0-rc.1 至 rc.5 与 0.4.0 代(至 0.4.0-alpha.2)只有 `tool-registry-*` 与 `getAll`
      (0.4.0 代删除 `@deepseek-ai/dsh-agent-tool-presentation` 与 workflow 包,新增 `progress-updates`),
      本插件按探测结果产出对应方言(`src/tool-face.js`、`probeHostExtras`)。
      每次跟随升级必须额外核对:①`packages/core/tool-registry-*` / `tool-executor-*` 是否新增/改名
      (PTC 形的行名必须与当前代官方 preset 一致,不能只对最新代);②`packages/bundle/web-app/presets/*.patch.yml`
      里 `!!js` 条件行(如 `!!js "!ctx.get('profileContext')"`)对应的服务是否可从 ctx 读到
      ——声明式组合没有 `!!js`,必须改成注册时求值的 hostExtras 布尔;③工具面观测(native 用
      `getAll(scope)`;PTC 只有 `run_code`,改读 `agentPresets.inspectCompositions` 的 active modules,
      服务缺失必须 fail closed);④工具渲染文案(`renderPromoted` 等)是否又内联了已由 system-prompt
      段落承载的指引。

4j. **原生右侧栏的文件路径救援(v0.31.0,用户报告)**:本插件的方言第一次伸到**浏览器 UI**。
     症状:点开对话里的文件链接(链接文本来自 shell 输出,是 `/c/Users/...`),官方右侧栏
     (`ui-sidebar-documentpreview`)显示「文件不存在,可能已被移动或删除」(错误码 `workspace-file/not-found`)。
     - **这不是 dsh 的 bug**:dsh 只认 POSIX 与 Windows 盘符/UNC 两种拼写(`dsh-util-workspace-path` 的
       `isAbsoluteWorkspacePath`),**核心没有 MSYS 概念**(`DSH_PATH_DIALECT` 是本插件自定义的环境变量名)。
       链路是:宿主 `packages/api/workspace-files` → `ctx.fs.resolve(path,{cwd})` →
       `packages/fs/fs-local/src/fsio.ts:148-150` 在 win32 上就是 `node:path.resolve(cwd,path)`,
       而 `/c/...` 对 node **不是**绝对路径 ⇒ 落到 `<当前盘符>:\c\...` ⇒ not-found。
       之所以没被 `fileAddressFor` 转成工作区相对路径,是因为**session 的 cwd 是 Windows 拼写**
       (本机 session 目录名实测 `--C-Users-kanna-sandbox--`),与 `/c/...` 前缀不匹配。
     - **修法在客户端半,且只有一个挂点**:`ctx.sidebarRight.openResource` / `openResourceIn` ——
       官方文档写明"每一种进入右侧栏的方式都是这两者之一的调用",且**所有调用点都是运行时属性访问**
       (`ctx.sidebarRight.openResource(...)`、文件树经 `tab-domain` 的 `navigator.openResourceIn(...)`),
       所以实例属性覆盖对全部入口生效。**绝不改 dsh 源码、绝不动 profile**。
     - **事实来源 = 宿主**:新增只读路由 `GET /dsh-gitbash-shell/api/pathmap`
       (`{platform, home, tmpDir, gitRoot, mounts}`;mounts 直接从 `GIT_MOUNTS` 生成,**不另抄一份**),
       与工具链路由同款 `fenceToolRequest`(GET 只需 loopback;web 服务器可能绑 `0.0.0.0`)。
       **门是宿主的事实**:`pathRescueActive()` 要求已应答且 `platform === 'win32'` ——
       **不看客户端的 user agent**(路径属于谁的文件系统与浏览器在哪无关);
       fact 未到时**不翻译**(退化为打补丁前,而不是赌一把)。
     - **地址语法照官方 `file-address.ts` 实现**:逐段 `encodeURIComponent`、`:` 保留、UNC 空首段、
       `?`/`#` 后缀保留;**未改变即转发原字符串**(不是"重建后看起来一样");非法转义/非 file 地址原样。
       转换语义与宿主 `translateMsysPath` 逐例对齐(盘根、`~`、`/tmp`、`/dev/null`、`/usr` 系),
       **故意不实现它的 `$VAR` 展开**——对话里的路径是文本,不是 shell 词。两边一致性有冒烟测试锁死
       (23 例跑两个实现比对),改任一侧必须重跑。
     - **可选注入**:`ctx.inject(["sidebarRight"], …)`,**不得**写进 `exports.inject`
       (硬注入不拥有的服务会让 fiber 永久 PENDING,v0.24.0 的 settingsScope 教训);包装经
       `sctx.effect` 随 fiber 卸载并还原。
     - **已知边界**:只有"整体是一条路径"的链接能被救;`gitRoot`/`tmpDir` 探测不到时保持原样(退化即修复前)。
       **未覆盖**:真实 UI 里"点击链接 → tab 显示内容"这最后一跳(需要构造会话)——
       已覆盖的是宿主路由可达(真机 curl 200)、浏览器加载新 client 半、真实浏览器 console 出现
       `right-sidebar path rescue armed`(= apply + inject 成功)、浏览器真实请求 pathmap。
     - 改这层必须跑冒烟里的 `path rescue` 五例 + `path map route` 一例(含真实文件系统断言:
       `path.resolve(cwd, msys)` 指向不存在的路径,而救回后的拼写 `existsSync` 为真)。

4k. **schemastery 选一份能产出 Volatile refs 的副本(v0.31.1,issue #12;v0.49.0 单代重写)**:
     插件**必须**与它继承的执行器基类用**同一套语义**的 schemastery。dsh 0.2.2-rc.1 起的
     `LocalBashExecutor.Config` 把六个字段声明为 `.volatile()` 并一律 `.get()`;用一份
     **没有 `volatile()`** 的 schemastery 构造 Config ⇒ 字段退化成普通值 ⇒ **每次 shell 调用**都
     `TypeError: config.timeoutMs.get is not a function`,整个会话的命令能力归零。
     - **解析**:`loadSchemastery()` 无参数、进程内缓存一次。先解析本包的 peer;再解析
       `@deepseek-ai/dsh-bash-sandbox`,并从它旁边解析同一 peer(仅当入口不同才作为候选)。
       加载后只看**语义能力** `hasVolatile(z)`,不再调用宿主 Config 做行为探测。
     - **chooseCopy({ ownEntry, copies })** 纯函数:自己的副本能产出 Volatile refs ⇒
       `own-volatile`(**能服务就不换**);自己不能而别的候选能 ⇒ `redirected` 并打日志;
       所有候选都不能 ⇒ `no-volatile-anywhere`,保留自己的副本但 `z` 置空、fail-loud;
       没有候选 ⇒ `unresolved`。
     - **两个消费点共用同一份缓存**(src/shell.js 的执行器 Config ↔ src/row-config.js 的行 Config，由 src/index.js 重新导出):
       两处都调用 `loadSchemastery()`,否则设置项与执行器可能各说各话。
     - **不得恢复 schemastery 静态 peer import**(见 §0):解析在 `src/schemastery.js` 内动态进行;
       `src/shell.js` 的 `const schema = await loadSchemastery()` 是唯一顶层 await,冒烟 harness 用
       `stripModule()` 换成桩。`src/shell.js` 顶部对 `@deepseek-ai/dsh-bash-sandbox` 的静态 import
       是另一个依赖面:该文件只被 `src/inline-tools.js` 动态 import 且失败被捕获,不会让主插件行消失;
       若未来主入口也要 import 它,必须改成动态/可选加载。
     - 改这层必须跑冒烟里的 `schemastery:` 四例,判据是「选到的副本能否产出 Volatile refs」,不是版本号。

4l. **行内工具补位 + 私有执行器 + FastCtx 桥(v0.35.0,用户拍板的默认形态)**:官方四个 preset 的
     `tool-bash`/`tool-pwsh` 行嵌在 preset 声明的 `config.plugins` 里,而 `applyEntryPatches`
     的 id 索引**只递归 `group: true` 的行**(`vendor/include` buildMap)——bundle patch 按 id
     **够不到** preset 组合内的行(restatement 会冻结官方行集,禁走)。因此默认路径是运行时补位:
     - **判定纯函数 `inlineNeeds(names, options)`**(`src/inline-tools.js`):`needsBash` = 「有 pwsh
       无 bash」。`hidePwsh` 还看显示开关，调用处检查 `opsPresent` 和本插件的注册结果。变体开启时工具面已有 bash ⇒ 补位天然跳过
       (**按观测互斥,无显式锁**)。接线 `mountInlineTools(ctx, deps)`,时序防御:created 时两工具
       皆无视为「未接线」,250ms×5 有界重试。
     - **v0.35–v0.38 曾激活官方 `@deepseek-ai/dsh-tool-bash` 模块本身;v0.39.0 route B 起改为
       自有 `src/bash-tool.js`**(对官方工具逐调用镜像)执行在私有 `GitBashSandboxExecutor` 上,
       经 `agent.ctx.plugin(mod)` 挂载,scope 随 agent/disposed 回滚;官方 `pwsh` 工具由
       `pwshTool` 开关控制显示/隐藏,`pwsh7` 旁路已退役(见本节 ⑦)。
     - **路由说明只写本插件拥有的定义和提示段**。自有 Bash 描述不枚举工具；可选建议只用本步 `toolStep` 或 `toolSet` 确认，
       不在 getter 中投影 schema，不改宿主 `assembly.tools`。`gitbash-shell:program-routing` 不依赖自有 Bash，
       旧宿主借 `tools:sdk` 确认后复用相同生成器。按实际调用语言提供路径提示，连续刷新不重复也不丢失，
       尊重 complete persona 的抑制。`src/dialect-hooks.js` 管方言监听，终端接线在 `src/terminal-integration.js`。
     - **生命周期**。每个 Agent 的重试、取消和作用域由 `src/agent-mount.js` 管理。卸载只释放自己持有的资源。
       `agent-preset/selected(sessionId, agentPreset)` 只刷新对应会话，不能用全局 `tools/change` 触发重挂。
       Native 预注册定义保持稳定，每次受理锁定当前 Jobs；不可把同一任务转交到新实例或静默改为前台。
       诊断按需汇总注册与根声明，旧宿主读取最近请求头，缺失时报告未知。不得为诊断额外组装提示或记录会话内容。
       `src/native-storage.js` 的预留以本次挂载为界，等待写入与进程都结束再结算。未证明读者全部释放前只预览，不扫描或删除旧目录。
     - **`pwsh7`(历史,v0.39.0 起退役;v0.35.0–0.36.0 间名为 `gitbash_pwsh`)**：原走 `ctx.subprocess`(**绝不经 ctx.shell**),
       spawn **系统 pwsh 7**(`resolveHostPwsh7`:well-known > PATH,绝不 5.1、绝不自带);
       `command/script_path` 严格二选一、未声明键硬拒(学 dsh-ops #10:宿主工具收
       `run_in_background`,本工具必须显式拒绝而非静默前台);输入路径经挂载表 MSYS→Windows,
       输出回显 gated by `posixPaths`;仅 danger-full-access 会话放行。
     - **`gb_*` FastCtx 桥**(`src/fastctx-bridge.js`):**自写薄 MCP stdio 客户端**(官方
       `@deepseek-ai/dsh-mcp-client` 是静态行配置:无 `!!js` 载荷解析、无工具过滤、名字锁
       `mcp__` 前缀——不满足「运行时桥接+让位+方言」;官方若开放运行时桥接 API,此模块
       **第一个退役**,见 §8);只发布 `FASTCTX_FILE_TOOLS` 四件,`serve` **不带
       `--enable-shell`**(FastCtx 的命令/后台工具在本部署不存在);载荷 optionalDependencies
       `@dsh-ops/fastctx-win32-x64` 锁版本(上游 `@fastctx/win32-x64` 在场优先),缺失即不发布
       (一行日志);入参(path/file_path/files[].path/绝对 pattern)与出参文本全走同一挂载表;
       `agent/created` 时见 `ops_*` 即整体撤下(dsh-ops 让位)。**gb_* 无 workspace
       confinement——每个 description 必须保留官方工具是沙箱默认的声明**,绝不替换官方工具。
       **dsh-ops 0.4.0 渐进加载(v0.42.2)**:ops 的 PTC 面首 face 只常驻
       `ops_read_files`/`ops_result`/`ops_load_sdk`(T-Auto/dsh-ops #261),高级 API 次步才到;
       退避名单因此提取为 `OPS_PRESENCE_MARKERS` 六名(三个经典标记 + 三个渐进常驻),
       任一在场即撤下——**新增 ops 常驻工具名时必须同步扩这份名单**,否则首 face 会多挂一轮 gb_*。
     - 改这一层必须跑冒烟的「inline tools:」五例 + 「fastctx bridge:」三例 + 「v0.35.0 card
       copy/package」两例;Windows 真机验证(补位激活/假 pwsh 遮蔽/pwsh7 路由/gb_* 出参)
       在 CHANGELOG v0.35.0 标注待做。
     - **v0.37–v0.38.5 演进追记(2026-10-13,Windows 真机连环定位后收敛为当前事实)**:
       ① **pwsh 工具名为 `pwsh7`、`pwshTool` 默认 false**(v0.37.0,用户拍板)——`gitbash_pwsh`
       旧名像 bash/pwsh 混合工具易误解;`pwsh` 名属于宿主假工具,恒定拒绝(pre-execute 无条件
       deny,理由句指路 pwsh7 与设置卡);pwsh7 提供时走 per-agent scope 注册(纯加法,不遮蔽)。
       路由句分两版:`GITBASH_ROUTE_ADDENDUM`(开,提 pwsh7)/`GITBASH_ROUTE_ADDENDUM_NO_PWSH`
       (关,不提任何 PowerShell 工具——给模型指一条到不了的路只会教它调用被拒的名字)。
       ② **官方 tool-bash 的挂载必须走 cordis 官方插件通道** `agent.ctx.plugin(mod)`(v0.38.4
       终态):模块对象自带 `inject: [tools, shell, systemPrompt, shellEnv, workingDirectory]`,
       手动 `mod.apply(ctx)` 被拒(`cannot get property "shell" without inject`);且 `ctx.plugin()`
       **异步启动 fiber**——`createScope` 返回时 childCtx 未赋值,必须 `await fiber`(thenable)再用
       (v0.38.2/0.38.3 两课)。**解析**走 `ctx.loader.internal.import(name, baseUrl, {})`
       (宿主挂载行包的同一条调用,tree.ts:122;桌面版 asar/源码树可达),裸 createRequire 仅兜底。
       ③ **真机验证纪律(高于一切"逻辑自洽")**:这条链此前从未真机验过,v0.35.3→0.38.4 连环翻出
       五层(exists 注入缺失/output 契约/根 ctx restrict/解析通道/fiber 时序+服务授权)——
       **win32 门控的链路,真机跑通之前一律标注「待验证」,不得标完成**。
       ④ **设置卡折叠为自绘**(v0.38.4):官方 DisclosureRow 在插件受限 require 形状下拿不到
       (icon 查找 null,静默退化平铺——v0.38.0–0.38.3 真机实锤),自绘 button 头 + 条件体,
       不要再试官方组件;fold 调用约定 = `fold("sec.xxx", 行...)`(签名与调用点必须一致,
       v0.38.2 曾因吞首行翻车)。四个家族插件(ptc-cordis/agent-lang/better-workspace/ide-git)
       已跟进同款自绘折叠(v0.18.0/v0.11.0/v0.29.0/v0.17.0)。
       ⑤ **FastCtx 桥加两道**(v0.38.5):glob/replace 的 pattern 前置校验(上游对非字符串
       静默当「全部文件」,桥侧响亮报错);gb_glob/gb_grep 的 description 声明各自忽略规则
       (官方 glob 不忽略任何 / gb_grep 尊重 .gitignore 跳 .git / gb_glob 只认裸 .ignore)。
       ⑥ 真机复验已由用户完成(bash 全链路 + 27 工具全量冒烟,见 CHANGELOG v0.38.5),
       v0.35.0 标注的「待做」就此销账。
       ⑦ **route B(v0.39.0,DSH STORE 收录合规后的架构终态)**:AI-Scarlett/DSH-Store #1396
       以 `SUBMISSION_PATCH_PROTECTED` 拒收(patch 同时含 `@deepseek-ai/` 字样与字面
       `disabled: true`,扫描器双正则 AND)——「替换 ctx.shell」架构与市场「不禁用官方组件」
       契约本质冲突,用户裁决改造架构而非钻字面。新事实:**patch 纯新增**(不再撤
       `pwsh-sandbox`、不再插执行器行;冒烟有「市场门禁自检」断言锁死);**自有 bash 工具**
       (`src/bash-tool.js`,对官方 tool-bash 逐调用镜像)执行在**私有执行器实例**上
       (inline-tools 经 `mountPrivateExecutor` 在 `ctx.isolate('shell')` 隔离后的 scope 构造,
       `static inject` 走 cordis 官方链,§4k schemastery 语义自动满足,**永不注册为根
       `ctx.shell`**);官方 `pwsh` 重新为真(官方解析器自动优先 PowerShell 7),`pwshTool`
       开关语义 = 「显示 pwsh 工具」(默认关 = `tools.restrict` 隐藏 + pre-execute 兜底拒,
       理由句 `hiddenPwshDenyReason()` 指路设置卡),`pwsh7` 旁路整体退役;
       `resolveHostModule`(inline-tools 导出)是宿主包解析的唯一通道(loader 优先 +
       createRequire 兜底)。bashPath 显式配置只认 `gitbash-shell` 行;旧 profile 的 executor 行字段
       仍经 `executorConfiguredBashPath` 的 `entries()` 读取作兼容层(不再有 resolve 首路径)。
       ⑨ **dsh-ops 0.3.0 互通:gb_* 退役 + 跨工具家族方言统一(v0.39.4,用户拍板)**:T-Auto/dsh-ops
       0.3.0 以原生 Rust `ops_*` 文件工具取代 FastCtx 上游(走 DSH 原生 policy/sandbox 通道)并新增
       PTC 批量能力与三平台支持。用户裁决:**bash 不让位**(ops_bash 仅 full-access + 裸 subprocess
       无沙箱;受限会话只有本插件的 bash),**gb_* 退役**(`fastctxTools` 默认 false,四处 reader 同步,
       显式 true 可恢复;opsPresent 让位仍兜底),**方言由本插件统一**——ops_* 的入参(root 顶层 +
       operations[].path/to + protect[] 嵌套)翻译成 Windows 形式,返回(items[].path/matches[].path/root)
       与失败(content/message)回流 `/c/`。**方法论**:互通适配前先读对方源码定事实(工具名/参数形状/
       返回结构/提示挂点),对方提示走 systemPrompt.section 即被 windowsToMsys 源头替换天然覆盖,无需
       改人家文案;宿主 patch 引擎对缺失行的 warn-and-skip 是固有噪音,文档说明而非硬修。
       ⑧ **模块 inject 面是兼容契约(issue #27,v0.39.3)**:route B 镜像新版宿主 tool-bash 时把
       `workingDirectory` 一起抄进了自有模块的硬 `inject`——而兼容矩阵声明兼容的 `0.2.0-rc.2`
       **没有该服务**,cordis 对无法满足的 inject 让 fiber **永久 INACTIVE**(apply 不执行、零日志),
       激活日志还照打(「await 一个 INACTIVE fiber 会正常 resolve」)——假阳性成功,用户 bash 全灭
       且无任何线索。修复(三件套,缺一不可):inject 收敛为服务最小面(`tools/systemPrompt/shellEnv`),
       宿主可选服务一律**使用点 `ctx.get()` 可选读取**;cwd 接缝双向兼容(有服务走 `ensure()` 与新版
       官方一致,没有的退回 rc.2 官方 `resolveWorkdir` 的 `policy.workspaceRoot ?? header.cwd`);
       激活成功必须经自有模块在 `apply()` 内调用 `onRegistered`、由 `waitRegistered` 确认后才继续(alpha.3 起 `tools.schemas(agent)` 已删除,注册表回读不再是可用通道)。**铁律:镜像宿主模块
       时,inject/服务消费面必须取兼容矩阵内最老宿主的形状或可选化——「宿主新版本有」不等于
       「矩阵内都有」;激活/注册类日志必须回读验证,成功日志本身不是证据**(与 §0 静态 import、
       §4j 硬注入、v0.38.2 fiber 时序同一失败家族的第无数课)。
       实验 native 与 Bash 的 cwd 消费共用 `src/session-workdir.js`；native 同样不得硬 inject
       workingDirectory。服务存在时 ensure 错误不得吞掉，只有缺服务才走旧接缝。
       companion 激活必须确认 apply 已执行；scope 就绪与实际注册成功分别记录。初始挂载、volatile 开关和 Jobs 刷新必须共用按 agent 检查所有权的注册入口：注销自身注册后，外部全局/同 agent 同名工具均让位，通过当前宿主公开 `scopeChainOf` 逐层检查 global/祖先/当前 scope 的 `getAll()`（alpha.3 起没有 schemas），包含在子 scope 隐藏的工具；检查失败或注册异常记录日志，不阻断其他 companion。让位后保留待命 scope，下一次刷新可恢复。

4m. **native 工具首步稳定(v0.47.1,issue #38)**:任何模型可见工具都不允许在 `agent/created`
     之后才异步注册——step 1 少一个、step 2 补上会重写 provider 前缀,把整段会话缓存打掉
     (issue #38 实测 215/215 次 removal 在 step1、229/229 次 addition 在 step2,额外约
     79.4M 未缓存 tokens)。现行契约:
     - win32 挂载前预解析 `@deepseek-ai/dsh-tools` 的 `defineTool`、`@deepseek-ai/dsh-bash-local`
       的 `LocalBashExecutor`、`@deepseek-ai/dsh-subprocess-local/output` 的 `OutputCollector`;
       缺任何一项就不宣告槽位(不留幽灵工具),真实模块继续走旧晚挂载路径。
     - `agent/created` 在 `reconcile` 内同步调用 `agent.ctx.tools.register(definition)`;槽位
       schema **固定** `run_in_background`(真实模块用 `slot.background` 而不是到达时的 jobs
       状态重新推导)。槽位与真实 executor 必须共用 `src/native-tool.js` 的
       `nativeToolDefinition()`,name/description/parameters/output/presentCall 逐字节一致。
     - 真实模块只允许 `slot.install(definition)` 换实现,绝不二次 register;槽位在
       agent dispose、face 不再需要 bash 时 `dispose`。运行中 agent 的 eager schema 按 toolFace 快照保持稳定，`experimentalNative` 关闭仍立即拒绝其执行；新会话应用新工具面。调用早于
       真实 executor 时等待就绪(15s 上限 + 可取消),不把未初始化调用当成功。
     - 回归:smoke 的 #38 源码断言 + native-executor 的定义一致性;真实 ToolRuntime 预览
       `tests/runtime-preview.mjs` 的 eager-slot 用例需要已安装宿主(host-loader),不在
       `npm test` 内。本机无 Windows 时不得声称真机通过,CHANGELOG 必须写明该边界。

4n. **全局 PTC SDK 开关与所有权(`globalPtcSdk`,默认关)**:该开关只写 profile patch 的两个 root registry 行
     (`tool-registry-native: disabled true`、`tool-registry-ptc: disabled false`)。该字段必须 `.volatile()` 才能被
     设置卡写入(宿主 settings 拒绝落盘非 volatile 字段,否则报 `Config field ... is not volatile`),但 volatile
     只代表**可写**,不是实时切换:apply() 仍只读一次,patch 行在重启 DSH 后生效。alpha.3 之前的行名 `tool-executor-native`/`tool-executor-ptc` 已无对应注册表:
     `LEGACY_EXECUTOR_NATIVE_ROW`/`LEGACY_EXECUTOR_PTC_ROW`(src/global-ptc.js:58-59)仍被 `OWNED_ROWS` 接受,
     adopt 时把指纹匹配的旧行迁移认领到新行,OFF 时旧行一并 lift;否则 v0.56.0 留下的 receipt 会因
     `unexpected owned row`(src/global-ptc-ownership.js:119)直接失败,旧行则永远留在 patch 里被引擎 warn-and-skip。**绝不复述 `preset-minimal`**:它的 `persona.complete: true` 会抹掉 SDK,minimal 不在
     本开关支持范围内;需要 minimal + PTC 的部署必须自己维护 preset 覆盖,README/设置卡必须明说。
     - 所有权由 patch 旁 `.gitbash-global-ptc-ownership.json` 记录:只登记本次实际新增的行 id 与指纹;
       用户原先手写的同值行不认领。指纹 = 规范化数据 + YAML AST 上全部 `comment/commentBefore`
       (含嵌套 key/value),因为 `toJSON()` 会丢注释;只改注释同样视为用户编辑。
     - OFF / 禁用 / 卸载按 receipt 逐行 lift:只有 receipt 认领且当前指纹仍相同的行才可删;splice 前必须按
       base 默认(native 开、PTC 关)+ 将保留的行模拟最终组合,**无法证明恰好一个 enabled executor 就不删**
       (含 opaque)。一行被改不阻断另一行「组合安全」的撤回,`lifted-partial` 必须列出需人工处理的行;
       会造成双 executor / 无 executor 时对应行与 receipt 保留并返回 `kept-user-choice`。无 receipt、
       指纹不符、receipt 损坏均不得猜测删除。卸载 dispose 先等正在进行的 adopt,再用同一把 profile 文件锁
       lift,失败只 log。
     - **CLI 停服卸载是 dispose 的盲区**:先停宿主再从命令行卸载/禁用插件时,插件代码不会加载,上面的 lift
       不会执行,行会留在 patch。设置卡在 OFF 时必须给可见提示(21 语言 `gptc.manualHint`);文档写明先关开关
       (volatile 仅为可写;关闭意图落盘后**下次启动**归还,卸载时 dispose 归还)或按 receipt 手工删两行。
       **不要**声称 dispose 能覆盖这条路径。
     - 回归必须覆盖:用户手写同值、后续改值、只加注释、部分 lift、adopt→lift 字节回滚、receipt 生命周期、
       禁用/卸载接线。改 `agent/created` 的 PTC readiness 时另跑 `tests/global-ptc-created.mjs` 的空 face、
       取消与 dispose 用例;supersede 清 timer 后旧 Promise 必须链到替代 reconcile / Bash mount,dispose 才可
       直接 settle;正常 firing 不得提前 settle 下一 attempt。

4o. **工具面观测的 alpha.3 形态(v0.57.0,官方删除 schemas 之后)**:观测仍只有一处实现
     `observeToolFace(ctx, registry, agent, { onUnavailable })`(`src/inline-tools.js`),但通道换了:
     - 先 `registry.getAll(agent)`。**不是**恰好一条 `run_code` ⇒ native root,结果原样返回(等价于旧
       `schemas(agent)` 的工具名面)。
     - 恰是 `run_code` ⇒ PTC root,program bindings 故意不暴露在 `ctx.tools` 上;改读
       `ctx.get('agentPresets').inspectCompositions(agent.ctx)` 的 ACTIVE 非 group modules
       (`{ moduleName, ... }[]`,不含 entryId/config):`@deepseek-ai/dsh-tool-bash`→`bash`、
       `@deepseek-ai/dsh-tool-pwsh`→`pwsh`、`dsh-ops`/`dsh-ops/*`→`bash` + 四个 ops 名
       (`ops_inspect_local_file`/`ops_grep`/`ops_bash`/`ops_run`)。
     - `agentPresets` 服务缺失、抛错或清单为空 ⇒ 调 `onUnavailable`(problemLog)并只返回 `[run_code]`,
       **fail closed**:不知道有没有 pwsh 就不补 bash,绝不猜。
     - `provideBash` 不再回读注册表(alpha.3 没有 `schemas`):自有模块在 `apply()` 内调
       `src/bash-tool.js` 的 `onRegistered?.()`,由 `waitRegistered` 有界等待确认;超时才抛
       `bash tool did not register for this agent`。extraModules 的 `applied` 标志保持。
     - **description getter 重入**。第三方 `getAll` 包装可在返回前投影工具 schema（`dsh-tool-manager` 的 `beforeRead` → `schemas`），投影又读取 `description`。自有 Bash getter 只读设置和本工具描述，禁止枚举注册表。改 getter 或 routing 时跑 `tests/compatibility-regressions.mjs` 的 issue #53 用例，验证直接读取及 `getAll` 内投影均不增加枚举次数。
     - 可选工具提示由 `src/tool-routing.js` 的 `stepRoutingHintFor` 组装。新宿主取当前 agent 的 `toolStep.declarations` 与 `getAll(agent)` 中相同的定义，旧宿主取 `toolSet.view(agent)`。各代都须确认本插件的 Bash 在场。工具重名检查由 `src/tool-ownership.js` 负责。
     - 客户端设置卡不再有「插件联动」fold(v0.63.0 起随联动整体删除);`props.ctx` 仍供 locale/configForms 使用。

10. **日志策略(issue #46)**:健康启动必须静默——preset 注册/退役、工具面接线、侧栏终端接管等成功路径只走 `src/log.js` 的 `debugLog`,仅当 `DSH_GITBASH_DEBUG` 为 `1`/`true`/`yes` 时输出。真正的降级与失败(不可解析的 schemastery、注册/接线失败、拒绝执行)走 `problemLog`(`console.warn`,始终可见),并通过 inline mount 的 `warn` 回调传给各模块。`src/**` 中除 `log.js` 外不得出现 `console.log`;新增生命周期文案时先判断它是否属于“健康启动”,属于就绝不能写进 `console.log`/`problemLog`。smoke 有静态守卫。

## 当前宿主测试与配置所有权

- 宿主预览使用真实 Native/Ptc executor，`tools.execute({calls,...})` 返回 `results`；不得用旧单调用签名或给 registry 打兼容补丁。
- 0.4.0 代 Bash 与 Native 前台作业在启动前以 `attached: true` 注册,模型可见任务列表忽略这些行,插件诊断的 Jobs 计数也跳过它们。超时或调用方结束时,未终结作业先 `detach` 再读输出,终态一律 `remove`;旧宿主没有这些方法时不传新字段。前台受理在 producer 未启动时拒绝才可回退原前台执行,已启动后受理失败不得重放。
- 0.4.0 代的 Bash `description` author 参数可省略,展示块仅在存在时携带;最终工具 schema 仍要求非空 `description` 与 `command`。升级参数 schema 先读官方 `ESCALATION_SCHEMA_FIELDS.command`,策略解析传递调用方与 `parent.token`。
- 路由文案由自有 Bash definition 与 PTC prompt section 提供；`system-prompt/assemble` 不拥有工具声明，修改 `getAll()` 返回对象的副本不会进入模型请求。
- 持久终端补全按宿主代际分两条：alpha.3+ 只给 `optional-terminal-panel` 的 `config.preferredShells` 补 `['bash']`（已有非 bash 首位/空数组/非字面量一律 `kept-user-choice`）；旧代际仍写 `shellPath`。旧 `optional-terminal-bash`/`optional-terminal-pwsh` 行只按本插件签名清理（bash disabled:false 且 shellPath 等于已验证 Git Bash、pwsh disabled:true 无 shellPath），任何额外字段都不动。整个读改写使用与 configEditor 相同的 profile 锁；`autoTerminalShell` 关闭或面板被禁用时一律只读。
- dsh-ops 只恢复 `.gitbash-ops-ownership.json` 记录的实际修改字段；原有 false、不明来源的历史 false 和后续用户选择不得认领。恢复的是**原形状**：原本没有 override 的模式删除该字段，不写成显式 `bash: true`。重试计时器、正在进行的接管与恢复都由注入 scope 管理。

## 上游追踪纪律:dsh 终端面与 dsh-ops(2026-10-19 用户要求)

本插件的三个接管面都锚在**别人的包结构**上,上游任何一侧发新版都必须主动核对并做出适配决断,
不能等用户报障。核对触发时机:dsh 宿主发新版、dsh-ops 发新版、本插件每次发版前。

### 1. dsh 宿主 — 终端/持久终端面

- **experimental-terminal-bundle(持久终端)**:核对 `cordis.patch.yml` 的子行形状。alpha.3 起是
  `optional-persistent-terminals` 组下的 `optional-terminal-registry`/`optional-terminal-panel`/
  `optional-tool-terminal`;shell 选择走 `optional-terminal-panel` 的 `preferredShells`(executable 名，
  `findShell` 忽略大小写与 `.exe`)。旧的 `optional-terminal-bash`/`optional-terminal-pwsh` 已不再挂载，
  只按本插件签名清理。仍要核对 `dsh-tool-terminal` 六工具(open/close/read/send/signal/list)签名与
  terminalDialect 常量。
- **terminal-controller(侧栏终端)**:官方行的 `config.shell` 形状(path/name/args)与
  `LEGACY_TERMINAL_SHELL_NAME` 改写许可是否仍成立(terminal-shell.js 的接管假设)。
- **工具 face 形状**:route B 补位判定(`inlineNeeds`:has pwsh && !has bash)依赖的官方 preset
  win32 工具面若被上游重构(如官方直接提供 Git Bash face),补位条件与 addendum 注入要重审。

### 2. dsh-ops — 并存边界

- **剔除清单边界(守卫测试锁死)**:`OPS_SHELL_TOOLS` 必须恰好 `ops_bash` + `ops_run`;
  `ops_run_background`/`ops_job_*`(后台四件套)与 `ops_*` 文件工具**永不剔除**(2026-10-19 用户决策)。
  dsh-ops 新增 shell 类工具时,是否纳入剔除清单属用户决断——守卫测试会拦住顺手扩展,先问用户。
- **ops-adopt 假设(0.5.0 实证,2026-11-06;0.5.3 更新,2026-11-12)**:单行 `dsh-ops` 的内置模式 section 各写
  `bash:false`(0.5.0 的新键;`publishBashTool` 只是模式内 legacy alias),经官方 configEditor
  嵌套 edit + 逐模式回读;不动 `global.bash`、不动 `presets.<id>`。0.5.3 起第五个内置模式
  `ops-ptc`(OPS (PTC))只在 editor row 的 `inherited`/`override` 实际带该 section 时纳入
  (`modesOf(row)`);0.5.0–0.5.2 绝不能写这个未知键。ownership receipt 的合法模式集同样含 `ops-ptc`。
  `mountSessionBash` 首行门、configEditor 的 edit 语义(整键替换+回读自检)若变化,接管/还原生命周期要重验。
- **行集/门控(0.5.0 实证,2026-11-06)**:只认 id/name 都是 `dsh-ops` 的单行;`OPS_ROW_ID='dsh-ops'`,
  `OPS_MODES=['minimal','standard','ptc','cordis']`(核心四项),`OPS_OPTIONAL_MODES=['ops-ptc']`,
  `OPS_ALL_MODES` 为五项。旧 `dsh-ops-shell`/`dsh-ops-file`/`dsh-ops-mode-*` 在 0.5.0 已移除,
  本插件支持 0.5.0+,旧版 profile 不再接管(升级 dsh-ops 或留在 v0.49.0)。0.5.0+ 内置模式默认发布
  `ops_bash`;写 `bash:false` 后这些模式不再注册。未列出的自定义 preset(含 `ptc-cordis`/变体 id)
  不受 dsh-ops 影响,逐 agent 的 `OPS_SHELL_TOOLS` deny 仍是兜底。
- **0.5.0 迁移**:旧 profile patch 里 `dsh-ops-shell`/`dsh-ops-mode-*` 的覆盖会留下
  `patch: entry ... not found` 警告(官方升级须知要求手动删),与 ops-adopt 无关——它只认单行。
- **翻译桥(fastctx bridge)**:dsh-ops 的 FastCtx 工具入参形状(文件工具 path 数组、issue #21 的
  PRIMARY 数组形)若变,参数翻译的覆盖面要重审;后台四件套的 command 参数是 bash 语义,不经
  MSYS 翻译(dsh-ops 自带 bundled bash 执行),勿越界翻译。
- **发布面变化**:dsh-ops 若给 background 组件外的组件发布新 shell 类工具,或 bundled bash/pwsh
  pin 变化,核对与我们 face 的可见性交互。

### 3. 决断输出

- 变化**破坏接管/翻译桥** → 适配发版(测试先行,fake 与真机双验)。
- 变化**新增 shell 类工具/边界模糊** → 先向用户呈现事实与选项,由用户决断(不擅自扩清单)。
- 变化**仅内部实现** → 零动作,在 CHANGELOG 或本文件记录核对结论与日期。
- 每次本插件发版前,把「上游最新版已核对」作为 checklist 项(gitbash 对 dsh 终端面 + dsh-ops)。

## 验证清单(改动后)

1. `npm test` 全绿;
2. 真机验证(隔离 `DSH_HOME` + 含 `@deepseek-ai/dsh-web-app` 的 profile):默认 `variantPresets: false` 不注册变体;
   在隔离 profile 的行配置打开 `variantPresets: true` 后启动 →
   `registered 4 preset(s) declaratively (standard-gitbash, minimal-gitbash, code-gitbash, cordis-gitbash)`
   → 模式选择器出现四个 `* · Git Bash` 变体且可切换挂载、无 pageerror;Windows 上另验:新会话 bash 工具存在、
   `command -v bash` 指向 Git 安装目录(mac 上 shell 解析失败日志为设计内行为,客户端状态路由只报既有 404 网络日志)。
3. 组合改动后:用 cordis 会话跑 `agentPresets.standingKeyFor('<variant>')` 挂载校验;
4. 旧物化残留清理改动:手造带 marker 的 unmodified 树 → 启动被删 + 日志;篡改文件成
   user-modified → 保留 + 提示;无 marker 的 foreign 目录 → 绝不碰。
5. **升级 dsh 后**(v0.14.0 起强制):按第 9 条把四个内置 preset 各核对一遍——行序列 + 提示词 +
   disabled 默认值;smoke 的 `compositions: full variants mirror the current host row split`
   锁住对齐;真机确认声明式注册日志出现四个变体且模式选择器里都能挂载。
6. **与 dsh-ptc-cordis-preset 的联动已删除(v0.63.0)**:源码、测试与设置卡均不再有 `gitBash`/`ptcCordisPreset`/`suppressPeerCordis`/`effectivePresetIds`;冒烟断言 capability 不再被提供且联动测试已移除。
7. **Python PTC 已删除(§4f,v0.56.0)**:本仓库不再有 `pythonRuntime` 卡片与 peer 后端三态。
   验证只需确认设置卡只剩 6 个 fold、21 门词典无 `python.*`/`sec.python`、源码与 package 不含
   `pythonRuntime|pythonBackend|PEER_PYTHON|CPython|experimental-ptc-runtime-python`,且
   `native-executor` 仍保留 Python 源码原样透传。
8. **子代理开关改动(§4g,v0.27.0 起)**:隔离实例 + **真** root/child/nested agent(`ctx.agents.create({ parentAgent, meta: { origin: 'subagent', delegationDepth } })`),
   再对每个 agent 调**真的** `systemPrompt.assemble({ agent, scope: agent })`,断言:开关 ON 时三态都拿到方言指令;OFF 时**只有 root** 拿到,
   child/nested 均无(`directive=no`)。macOS 上需把插件副本的两处 `process.platform === 'win32'` 组装门强制打开(执行器/请求面同理),
   并在报告里标注"平台门被强制";win32 真机仍未覆盖。

9. **bashPath/解析链改动(§4h,v0.28.0 起)**:`npm test` 里的解析链矩阵(fake fs + fake exec)必须全绿;
   真机验证用**隔离 DSH_HOME + 插件副本**:把副本里 6 处 `process.platform === 'win32'` 强制打开、
   把 `/dsh-gitbash-shell/api/status` 的 `platform` 伪装成 `win32`,然后无头浏览器(CDP)断言:
   弹窗渲染(标题/按钮/探测清单条数)、「去下载」点击后 `window.open` 收到 `https://git-scm.com/download/win`、
   内联编辑 + 保存后**宿主侧落盘**(`profiles/<p>/cordis.patch.yml` 的 `bashPath`)、关闭后刷新不再出现。
   **副本改动绝不能落在本仓**(用 `[ "$(pwd)" = "/tmp/..." ]` 之类守卫);Windows 真机部分如实标注未验证。

10. **官方侧栏终端接管改动(§4i,v0.29.0 起)**:隔离实例里用**副本**强制 win32 门 + 伪装"已验证的 Git Bash",
    **只看 profile patch 的字节变化**证明五态:空值→新增 `- id: terminal-controller` 行且 `shell.name: Git Bash`、用户手写行/注释原样保留;
    **历史 `name: bash`(我们自己写的默认名)→只改这一行 name 的迁移**、**`name: My Bash`(用户自起)→零写入且 md5 未变**;再跑一次同值→patch **md5 未变**(幂等);异值→patch 未变且日志含"explicit choice is never overwritten";开关关→patch 未变。
    另用 `--dump-config` 读 `terminal-controller.config.shell.path`、无头浏览器确认零 pageerror。
    Windows 真机(菜单项、终端里 `uname -s` 是否 `MINGW64_NT-10.0-<build>` 或 `$MSYSTEM` 是否 `MINGW64`)如实标注未验证,
    并在 README 给用户三步复验清单。**判据不要写成 `uname -r`(v0.29.2 更正)**:Git Bash/MSYS2 的 `uname -r` 是
    **MSYS 运行时版本**(形如 `3.6.9-b4195d69.x86_64`),WSL 的才是 `…-microsoft-standard-WSL2` —— 两者都不能单独判定;
    代码里的"一票否决"用的是 `bash -c "uname -s"`(`MINGW(32|64)_NT-*`),那个**一直是对的**。

## 发布 checklist(GitHub + npm)

1. `npm test` 全绿;
2. **更新 `CHANGELOG.md`**(新版本条目,随版本提交——见「变更记录纪律」);
3. `npm version minor|patch`(能力变化 minor,修复 patch);
4. `git push --tags`;
5. `gh release create <tag>`(notes 带安装命令与变更摘要)——published 事件自动触发 npm publish。**发版后先等再查(2027-01-01 纪律)**:workflow 绿(`+ dsh-gitbash-shell@<版本>`)后 npm 官方源仍需几十秒到几分钟异步处理才可见,先自然等 30–60 秒再查 `https://registry.npmjs.org/dsh-gitbash-shell/<版本>`,404/旧版就每 15–20 秒轮询耐心等满 3–5 分钟,**禁止一查不到就以为没发出去而重发**;官网 200 后才做下一步 npmmirror 同步;
6. **触发 npmmirror 同步**(机器默认 registry 是 npmmirror,不触发要等它自行同步,
   期间 `dshmarket`/pnpm 对新版本号解析会报 ERR_PNPM_NO_MATCHING_VERSION):
   `curl -X PUT https://registry.npmmirror.com/dsh-gitbash-shell/sync`;
   注意:`minimumReleaseAge` 冷却已全局关闭(0),不需要再等年龄窗口;PUT 同步后镜像本身有数秒到数十秒延迟,隔 5–10 秒轮询镜像版本 URL 直到 200 再执行 `dsh plugin add`。
7. 用户侧更新 = `dsh plugin --profile <name> add dsh-gitbash-shell`(npm 包名);host 半变更需重启 DSH。
