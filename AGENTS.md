# AGENTS.md — dsh-gitbash-shell

面向后续在本仓库继续开发的 Agent / 贡献者。读完再动手。
本文件只保留当前仍然有效的规则与不变量；版本变更、修复根因与历史验证数字一律写入 `CHANGELOG.md`，不在本文件堆积历史叙事。

## 1. 当前产品边界

- Windows 上给 agent 提供运行在 Git for Windows Bash 上的自有 `bash` 工具；不替换官方 PowerShell 执行器（`ctx.shell` 保持原样），官方 `pwsh` 工具默认隐藏、可通过 `pwshTool` 开关显示。
- 不注册 `DSH_PATH_DIALECT`，不改写工具路径参数/结果或 `run_code` 源码，不注入 `/c/` 或路径方言提示；模型与工具使用宿主原生路径语义。
- 不提供 `gitbash_native`、`gitbash_to_native_path`/`pathTool`、FastCtx `gb_*` 文件工具，不接管 dsh-ops，不提供 `pwsh7` 旁路，不再与已停更的 `dsh-ptc-cordis-preset` 联动。上述已退役能力不得以「历史兼容」为由恢复；其历史记录只存在于 CHANGELOG。
- Windows 受限访问（`read-only`/`workspace-write`/`policy` 不明）在访问保护开启时 **fail-closed 拒绝启动**；Git Bash 本身没有经过验证的受限围栏，拒绝不等于围栏生效。

## 2. 环境与协作纪律

- GitHub 操作一律用已认证的 `gh`（建仓、PR、issue、release）。git 网络偶发 TLS/超时多为本地代理抽风，先原样重试，不要改代码或重写远端历史。
- 本插件 npm 分发走 GitHub Release published 事件触发的 OIDC Trusted Publishing（`.github/workflows/npm-publish.yml`：Node 24 + `id-token: write`，零 token）。
- **发版等待纪律**：workflow 绿且日志出现 `+ dsh-gitbash-shell@<版本>` 只代表已上传，npm 异步处理需要几十秒到几分钟。先自然等 30–60 秒，再按 15–20 秒间隔轮询 `https://registry.npmjs.org/dsh-gitbash-shell/<版本>` 与 `dist-tags.latest`（耐心等 3–5 分钟）直到 200 且 latest 切到新版；确认 packument 200 后还要确认 `.tgz` 下载 URL 200（tgz 可能比元数据晚到，pnpm 404 失败时 `package.json` 可能已被改成新版）。之后 `curl -X PUT https://registry.npmmirror.com/dsh-gitbash-shell/sync` 同步镜像并轮询镜像 200。**禁止**因刚发完查不到就重打 tag、重发 Release 或手动重发。
- **适配分支纪律**：每轮适配从最新 `main` 重开分支 `alpha适配`（不复用上一轮分支），所有适配改动先提交在该分支，跑完 `npm test`、官方组合对齐 `node tests/align-official.mjs` 与 `npm run test:preview` 及隔离实例验证后再合并回 `main` 并发版本。
- 敏感信息不入库：禁止 token 真值、`_authToken`、`auth/cli/*` URL、代理端点等；临时脚本/解包宿主/测试副本用后清理，`.tgz` 不提交。

## 3. 宿主基线与适配纪律（v0.64.0 起）

- **宿主下限**：`engines.dsh`、`dsh.plugin.json` 的 `engines.dsh`、`dsh.compatibility.dsh` 与 `peerDependencies["@deepseek-ai/dsh"]` 统一为 `>=0.4.0-rc.2`（`peerDependenciesMeta` 里 `dsh` 保持 `optional: true`）。
- **只支持两代布局**：`0.4.0-rc.2` 与 `0.4.1`（`0.4.1-alpha.1`/`0.4.1-alpha.2` 已验证）。**0.2、0.3、0.4.0-alpha/rc.1 一概不支持**，不得再为旧代新增 `definitions`/`schemas`、`tool-executor-*`、`exec.environment`/`ctx.environments`、`tool-office`、workflow `delegation` 组或 per-backend `shellPath` 写入分支。
- **用户 profile 数据的签名安全迁移/清理保留**：旧插件写过的 profile 行/receipt（如 legacy `tool-executor-*` 按 receipt 指纹迁移、per-backend 终端行按精确签名 lift、`gitbash-executor` 行 `entries()` 里的旧 `bashPath` 配置读取）属于用户数据迁移，不是宿主 API 兼容分支；只动指纹/签名完全匹配的记录，用户手改一律不碰。
- **差异一律运行时探测，绝不按版本号字符串分支**：可选包用 `ctx.baseUrl` 的 `createRequire` 探测（`probeHostExtras`：`time-context`、`tool-schedule`、`plugin-market/tools`、`compaction-basic`、`tool-document`、`progress-updates`、`tool-cua`）；`profileContext` 用 `ctx.get` 服务探测；`toolCua`（`@deepseek-ai/dsh-tool-cua` 存在）区分 0.4.1 布局与 0.4.0-rc.2 布局。
- `dsh.compatibility.dshReleases` 只是仓库自记台账（只登记实测过的宿主版本，当前 `0.4.0-rc.2`、`0.4.1-alpha.1`、`0.4.1-alpha.2`），宿主门禁只读 `engines.dsh`；改台账同步 `tests/smoke.mjs` 断言。
- **组合对齐审计**：四份声明式行集在 `src/compositions.js`（可 diff 数据，不运行时读官方 preset 合成）。跟随新宿主时，以**上一个真机验证通过的版本**为审计起点，核对 `dsh-web-app/presets/{standard,ptc,minimal,cordis}.patch.yml` 行序列、persona/提示文本与工具 schema 变化，跑 `DSH_PRESET_DIR=<...>/presets node tests/align-official.mjs`（pin 的 sha256 变了必须先人工 diff 再改 pin）。
- **preset id 永不改名**：`code-gitbash` 保持历史 id（会话钉在 id 上）。`variantPresets` 默认 false（默认走行内补位）；开启时以 `ctx.agentPresets.register` 注册四个 `*-gitbash` 变体，reconcile 必须**先退役再注册**。`cordis-gitbash` 在 `toolCua` 宿主上 `availability: hidden`、默认后继 `standard`；`availability` 只在 `toolCua` 宿主上传。

## 4. 执行器、bash 工具与稳定绑定不变量

- **route B 架构**：自有 `bash` 定义在 `src/bash-tool.js`（镜像官方 `tool-bash`），执行在私有 `GitBashSandboxExecutor`（`src/shell.js`，继承 `@deepseek-ai/dsh-bash-sandbox`）。私有执行器经 `ctx.isolate('shell')` + `createScope` 在私有 scope 构造，**绝不注册为根 `ctx.shell`**；官方 `SandboxPwshExecutor` 保持唯一 root shell 服务（冒烟与 preview 断言锁死）。
- **执行器契约**：继承字段（`cwd`/`timeoutMs`/`maxTimeoutMs`/`maxOutputBytes`/`maxSpillBytes`/`graceMs`）必须 `.volatile()` 并 `.get()` 读取；覆盖 `execute(spec)`/`executeArgv`（抽象面无 `run`/`start`）；非交互 argv 严禁加 `-l`/`--login`（issue #37：`cd $HOME`、重排 PATH、混入 profile 输出）。full-access 用显式 Git Bash argv，裸 `bash` 会命中 WSL 占位。
- **schemastery 同源**：行 Config 与执行器 Config 共用 `src/schemastery.js` 的 `loadSchemastery()`（按 `hasVolatile(z)` 选与执行器基类兼容的同一份副本，无静态 peer import——顶层静态 import 失败会让 Loader 静默跳过整行插件）。
- **访问保护**：`experimentalNative`（volatile，默认 true）开启时，Windows 非 `danger-full-access` 在工作目录准备、Jobs admission、spawn 前抛宿主 `SandboxUnavailableError`（`SANDBOX_UNAVAILABLE`）。关闭后立即走明确标注 `unconfined` 的 Git Bash。用户运行中改 `pwshTool`/`experimentalNative` 时，存活 agent 的工具面保持创建时冻结快照（下次会话生效），`experimentalNative` 的执行开关在调用入口与 spawn 前重验。
- **bashPath 解析与两条硬边界**（`src/bash-path.js` 唯一实现，逐次懒解析，**绝不**在 apply 期冻结解析结果）：
  1. **永不回退**：解析失败只报错+引导（日志、`/dsh-gitbash-shell/api/status`、客户端弹窗），绝不换 `pwsh`/`cmd`/WSL/MSYS2。
  2. **只认 Git for Windows bash**：`system32`/`windowsapps`/`msys`/`cygwin`/`wsl` 黑名单先排除，形状 `<root>/bin/bash.exe`、`.windows` 版本指纹、`bash -c "uname -s"` 必须 `MINGW32_NT-*`/`MINGW64_NT-*` 全过才算命中；显式 `bashPath` 失败也不换自动链。
  解析顺序：显式配置（旧 `gitbash-executor` 行从 `entries()` 读，`gitbash-shell` 行 `bashPath`）→ 默认安装位置 → PATH（黑名单过滤）→ `git.exe` 反推 → `git --exec-path`/注册表 `InstallPath` → 注册表 `Path`。子进程探测用 `spawnSync` + piped stdio（避免 stderr 泄漏刷屏）。
- **自有 bash 定义与槽位绝对稳定（issue #68，PTC 硬约束）**：
  - `dsh >=0.4.0-rc.2` 的 `PtcToolRegistry` 按 `ToolDefinition` **对象引用**固定一个模型步骤的 `declaredBindings`；步骤 pin 后把注册对象换成新对象会让 `tools.bash` 报 `unknown tool "bash"`（`UNKNOWN_TOOL`）。
  - `src/bash-tool.js` 每次模块挂载只注册一个定义对象，**绝不**因 `jobs` 增减/重载注销或重注册（禁止 `ctx.inject(['jobs'])` 重注册与 `foregroundOnly` 切换）。schema 在 `enableRunInBackground !== false` 时恒含 `run_in_background`；`executeBody`/`executeRemote` 每次调用用 `ctx.get('jobs')`（缺失回退 `exec.agent.ctx.get('jobs')`）解析 Jobs，无 Jobs 时明确拒绝 `run_in_background`，有 Jobs 时支持后台与超时提升（`attached: true` 注册、`JobRegistry.detach` 探测、`PRODUCER_NOT_STARTED` 未启动拒绝才允许回退前台，已启动绝不重放）。
  - `src/inline-tools.js` 同一 agent 工具面共用一个槽位：槽位 definition 注册在 `agent.ctx` 上；`slot.install` 只替换 `slot.impl`（每次安装独立 `generationExecute` 包装，卸载器只在 `slot.impl` 仍属本代时才清空，旧 scope 迟到 dispose 绝不清新 impl），**永不**回落到 `registerForMount` 二次注册，模块卸载也不 dispose 槽位。
  - `agent-preset/selected` 在 `previous.dispose()` 前把存活槽位移交给新 `AgentMount`；`reconcile` 决策时把来自本插件槽位的 `bash` 从观测面剔除（`getRegistration`/`listedTools` 比对）得到 `decisionNames` 再判 `inlineNeeds`，仅当 `decisionNames` 非空且 `!needsBash` 且确有本插件资源时才**同步**注销槽位与释放 scope（chat 等受限预设零泄漏）。挂载失败注销槽位回退 `pwsh` 面。
  - 模块硬 `inject` 恒为 `['tools', 'systemPrompt', 'shellEnv']`（绝不加 `shell`/`workingDirectory`），`workingDirectory` 等可选服务经 `src/session-workdir.js` 在调用点 `ctx.get`（缺服务回退 `policy.workspaceRoot ?? header.cwd`）。激活成功以 `apply()` 内 `onRegistered()` + `waitRegistered` 为准，不靠 `getAll` 回读证明。
- **远端绑定**：仅 `exec.host`（`ctx.execHosts` runner 在 `src/exec-host-bash.js` / `src/remote-bash.js`），远端调用绕开本机私有执行器，审批字段用 `host`。
- **所有权与观测**：`observeToolFace` 先读 `getAll(agent)`（唯一工具面接口）；PTC 根只回 `run_code` 时读 `ctx.get('agentPresets').inspectCompositions` 的 ACTIVE 模块（`tool-pwsh`→`pwsh`、`tool-bash`→`bash`），读不到清单 fail-closed 不补 bash。同名检查经 `scopeChainOf` 查 global/祖先/agent 可见与隐藏工具；外来 `bash` 在场不覆盖。
- **Jobs / schema / 文案细节**：`description` 参数描述在 schema 中非必填但 `parameters.required = ['description', 'command']` 面向模型必填（沿用宿主契约）；`ESCALATION_SCHEMA_FIELDS.command` 有导出则用宿主字段；promoted 文案只渲染事实标记，后续引导留给宿主 `tool:jobs` section。

## 5. 终端与 globalPtcSdk 不变量

- **侧栏「新建终端」（`terminal-controller`）**：只经官方 `configEditor.edit()` 写入（`src/` 严禁直接 fs 写 `cordis.patch.yml`/`patchPath`，冒烟断言）。只写**空**的 `shell` 为 `{ path, name: 'Git Bash', args: ['--login', '-i'] }`（显示名必须 `Git Bash` 区分 WSL；`--login` 仅为交互式侧栏终端设 `LANG`，issue #67）。写前校验路径过 `bashPath` 判据、写后读回 `path`/`name`/`args` 校验；幂等（同值不写，patch md5 不变）；`shellCandidates` 不动。
  - **只迁移插件自己写出的旧默认**：`args` 恰为 `['-i']` 且名恰为 `'Git Bash'` → 仅升级 `args`；名恰为历史 `'bash'` → 改 `'Git Bash'`（`args` 仅恰为 `['-i']` 时一并升级）；任何其它名字（含用户自起名）或自定义 `args` 一律零写入。关 `autoTerminalShell` 只阻止未来写入，不删已写字段。
- **持久终端面板（`src/terminal-bundle.js`）**：只处理 `optional-terminal-panel` 的 `config.preferredShells`（缺失/无该键时写 `['bash']`；非 bash 首位、空数组、非字面量一律视为用户选择保留）。**绝不**再写旧 per-backend `shellPath` 行。旧 `optional-terminal-bash`/`optional-terminal-pwsh` 只在 `autoTerminalShell` 开启且面板 `active` 时按精确签名 lift；写入保留注释与其它字段，走与 `configEditor` 相同的 profile 文件锁，原子写+读回校验+失败回滚。
- **better-sidebar 通道**：客户端在 `webTerminals.selectShell(resolved)` 设浏览器本地 shell 偏好（不卸载还原）；宿主侧不再写 `terminalShell`。
- **`globalPtcSdk`（默认关）**：只把 profile patch 的 `tool-registry-native`（`disabled: true`）与 `tool-registry-ptc`（`disabled: false`）两行做覆盖，不再产 `tool-executor-*` 行（旧 `tool-executor-*` 行仅在插件 receipt 指纹匹配时迁移到 registry 行或 OFF lift）。`Config` 字段必须 `.volatile()` 才可写，但切换**重启 DSH 后生效**（apply 只读一次），设置卡必须写明。
  - **绝不复述 `preset-minimal`**：它的 `persona.complete: true` 会抹掉 SDK，不在本开关支持范围内；README/设置卡须写明。
  - 所有权记录在同目录 `.gitbash-global-ptc-ownership.json`（只记本次实际写入的行 id 与指纹，指纹 = 规范化数据 + YAML AST 全部 comment/commentBefore）。OFF/禁用/卸载只 lift receipt 认领且当前指纹一致的行；模拟 lift 后无法证明恰好一个 enabled 根执行器时保留对应行并返回 `kept-user-choice`（部分可 lift 报 `lifted-partial`）。
  - **CLI 停服卸载是 dispose 的盲区**：停宿主后命令行卸载不会运行插件 dispose，行会留在 patch；OFF 提示必须写明先关开关或按 receipt 手工删行。

## 6. 包结构、版本与发布 checklist

- **无构建**：发布产物即 `src/*`（无生命周期脚本）；`files` 含 `src`/`docs`/`cordis.patch.yml`/`dsh.plugin.json`/`CHANGELOG.md`/`README*`/`LICENSE`/`locale`/`icon.svg`。
- **`exports` 必含**：`"."`、`"./shell"`、`"./client"`、`"./locale/*.json"`、以及 `"./package.json": "./package.json"`（桌面 Electron renderer 靠 `createRequire().resolve('<pkg>/package.json')` 发现 client 半，缺此项会被静默缓存为非 client 包）。
- **版本一致性**：`package.json` 与 `dsh.plugin.json` 的 `version` 必须一致（冒烟强制，改版本两处一起改）。`cordis.patch.yml` **纯新增**行（严禁 `disabled: true` 配 `@deepseek-ai/` 的 DSH-Store 门禁组合），只插 `gitbash-shell` 行。
- **CHANGELOG 纪律**：每次修复/发版/事故复盘先写 `CHANGELOG.md` 倒序条目（`## vX.Y.Z — YYYY-MM-DD` + 类型 + 要点 + issue/Release 链接）→ 随版本提交 → 再打 tag、发 Release（顺序不可反）。
- 发版前：跑 `npm test`、`npm run test:preview`（`DSH_PREVIEW_HOST_DIR` 指向夹具）、`DSH_PRESET_DIR=<...>/presets node tests/align-official.mjs`、`npm pack --dry-run --ignore-scripts`、敏感信息 grep，解包核对相对 import 齐全且无 `.ts` 残留；发版后按第 2 节等 npm 传播并核对 tgz 与 npmmirror 同步。
- 发版公开仓库必须配 topics（核心 `dsh`、`dsh-plugin`、`deepseek`、`deepseek-harness`、`cordis` + `git-bash`/`shell`/`windows` 等）。

## 7. 日志与测试纪律

- **健康启动静默**：`src/` 中除 `src/log.js` 外不得出现 `console.log`；常规生命周期与诊断日志走 `log`（由 `index.js` 接到 `debugLog`，仅 `DSH_GITBASH_DEBUG=1`/`true`/`yes` 输出），真正的问题/降级走 `warn`（`problemLog`）。
- **预览测试夹具禁止直接 `return fiber`**：dsh 0.4.1-alpha.2 的 Cordis `Fiber` 是 thenable（`Fiber.then` resolve 实例或 `undefined`），`async` 函数返回 Fiber 会被 Promise 解包成 `undefined` 使后续 `.dispose()` 崩。`mount`/`startPatch` 一律返回非 thenable 普通句柄 `{ fiber, dispose: () => fiber.dispose() }`。
- **宿主工具执行契约**：`tools.execute({ calls: [...], agent, signal, ... })` 返回 `{ results }`（`results[i].result`），不打兼容补丁、不直接调私有 registry 方法绕过公开管线；PTC 回归通过 `ToolStep.capture` + `systemPrompt.assemble` 触发真实 pin，再经 `run_code` 调用 `tools.bash`。
- **多代 preview 矩阵**（`npm run test:preview`，`windows-latest` CI）：`tests/host-fixtures/040rc2`（下限 `0.4.0-rc.2`）与 `041a2`（`0.4.1-alpha.2`），两夹具均须**零跳过**跑完整 preview（含 PTC pinned 定义回归与真实 Git Bash / pwsh 子进程）。本机解包桌面 ASAR 跑 preview 时，复制整个 `app.asar` 内的 `dsh` 目录到临时目录（普通 Node 不能读 asar，不要只指 `app.asar.unpacked/dsh`），验证完清理。
- 桌面/正式 profile 纪律：绝不替用户重启其正在运行的 DSH 实例；联调只用隔离 `DSH_HOME`、独立 loopback 端口（不碰 3080）与临时目录，收尾杀干净测试进程并删除临时环境。
