# Windows Git Bash 执行与访问边界

> 本文说明当前 Git Bash 工具、Windows 访问门与终端适配边界。它不构成 Windows 文件隔离或安全认证声明。

关联：[验证范围](<experimental-native-verification.md>)与[变更记录](<../CHANGELOG.md>)。

## 1. 产品目标与工具面

在 Windows 上给模型一个真正运行在 Git for Windows bash 上的 `bash` 工具，同时不替换宿主执行器：

- 官方 `pwsh`（真 PowerShell）保留，由 `pwshTool` 开关控制显示（默认隐藏）；
- 普通模型调用只需要 `bash`；官方文件工具、`run_code` 与其它本机工具直接使用 Windows 原生路径（盘符或 UNC）或 cwd-relative 路径；
- 插件不自动改写提示词、工具参数、结果或 `run_code` 源码，不注入路径/语言方言，也不提供额外 native 工具或路径转换工具。

## 2. 已移除的能力

以下能力不再提供，也不要重新依赖：`posixPaths`、`subagentDialect`、`programPathMode`、`codePaths`、`virtualMounts`、`localTools` 等自动路径/方言开关与翻译层；`DSH_PATH_DIALECT` 环境事实；`gitbash_native`；`gitbash_to_native_path`/`pathTool`；FastCtx `gb_*`/`fastctxTools`；dsh-ops 接管、让位与 `ops_*` 翻译。

`core.autocrlf` 的执行器行为（Git Bash 内 `~`、`/tmp` 等由 Git Bash 自身解析）仍然保留；这属于 bash 自身语义，不是插件的附加强制。

## 3. Windows 受限模式的 fail-closed

- **自有执行器**：自有 `bash` 工具（`src/bash-tool.js` + `src/shell.js`）执行在私有 `GitBashSandboxExecutor` 实例上（继承官方 `@deepseek-ai/dsh-bash-sandbox`），在私有 cordis scope 构造，**永不注册为 `ctx.shell` 服务**；官方 root PowerShell 执行器保持原位。
- **开关**：`experimentalNative`（volatile，默认 ON）是 Windows Git Bash 的 access guard。开启时 `read-only`、`workspace-write` 或缺失/未解析策略在工作目录准备、Jobs admission 与 spawn 前拒绝；只有真实解析为 `danger-full-access` 的调用可以执行。受限请求不登记/启动无围栏进程，不自动回退 pwsh/cmd/WSL，不切换模式，也不绕过文件工具拒绝。
- **关闭语义**：关闭 `experimentalNative` 立即恢复明确标注 `unconfined` 的兼容 Bash 行为（不执行 shell 文件写入限制）；修改作用于现有会话后续调用，无需重启，不终止已开始的任务；执行入口与 spawn 前重验开关。
- **拒绝不是围栏**：拒绝使用宿主真实 `SandboxUnavailableError`，导出缺失仍必须拒绝。当前没有已验证的受限 Git Bash；历史失败为 Win32 error 5 / 0xC0000142；匹配本机 MSYS 源码后发现 signal pipe 显式 SD 缺 restricting SID、现代 cygheap 使用 VirtualAlloc，Core 已补 TokenDefaultDacl。不能宣称“只补默认 DACL 就修好”或“所有未来版本无解”；新的 IPC/OS 方案必须实际正负权限验收。
- **历史记录**：旧 unconfined 记录/渲染保留只读兼容，不授权新调用降级；历史见 CHANGELOG v0.13.2。
- **覆盖范围**：此门控只覆盖本插件自有 bash 工具；侧栏交互终端、minimal 的持久 PTY 和其他插件执行器不因此获得围栏。官方文件工具 policy 另属一层。

## 4. 工具面与生命周期

- 默认（`variantPresets: false`）不注册变体：`src/inline-tools.js` 在 `agent/created` 时按工具面判断“有 pwsh 无 bash”即注册自有 bash 工具。native 根通过 `ctx.tools.getAll(scope)` 观测；PTC 根只暴露 `run_code` 时读取 `agentPresets.inspectCompositions` 的 active modules。
- 开启 `variantPresets` 时以 `ctx.agentPresets.register` 声明式注册 `standard-gitbash`/`minimal-gitbash`/`code-gitbash`/`cordis-gitbash` 四个变体并停止行内补位（两者互斥）；四份行集是 `src/compositions.js` 中已提交的数据，多代宿主差异全部运行时探测。
- 首次运行只补记已绑定的预设时保持原有工具注册；进入 Chat 等受限预设立即撤回插件工具，切回允许 Bash 的预设后第一步即可见，调用会等待本次挂载完成。
- 同名工具的所有权检查覆盖全局、祖先与当前 agent；已有外部同名工具不覆盖，隐藏工具也计入。
- `pwshTool`（默认关）独立控制官方 `pwsh` 的可见性；`variantPresets` 等开关互不耦合。与已停更的 dsh-ptc-cordis-preset 的联动（`suppressPeerCordis`）已于 v0.63.0 删除。

## 5. 持久终端当前事实

- **侧栏「新建终端」**：由官方 `terminal-controller` 行决定 shell。仅 Windows 且解析出通过验证的 Git Bash 时，插件经官方配置编辑器只在该行**没有自己的 shell** 时写入 `{ path, name: 'Git Bash', args: ['-i'] }`；已有用户选择绝不覆盖；显示名固定 `Git Bash` 以区别 WSL 候选。关开关只阻止未来写入，不删除已写入字段；`shellCandidates` 不改。
- **持久终端接管**：按宿主代际分两条——dsh 0.2.3-alpha.3+ 只给官方 `optional-terminal-panel` 的 `config.preferredShells` 补 `['bash']`（已有非 bash 首位、空数组或非字面量均视为用户选择）；面板行不存在时保留旧的 per-backend `shellPath` 路径。两种写法都保留该行其它设置与注释，并与宿主配置编辑器使用同一个 profile 锁；`autoTerminalShell: false` 或官方面板被禁用时只读。旧 `optional-terminal-bash`/`optional-terminal-pwsh` 行只按本插件签名清理。
- **dsh-better-sidebar 通道**：独立于官方终端接管；v0.15.2+ 写运行时 `terminalShell`，v0.21.0+ 在浏览器本地调用终端服务的 `selectShell()`。

## 6. 验证

最小回归入口是 `npm test`。安装宿主的 headless preview 使用 `DSH_PREVIEW_HOST_DIR`，详细限制见[验证文档](<experimental-native-verification.md>)。

未完成的边界包括真实受限 token/ACL/IPC/VM 正负权限、生产 GUI、真实 LLM 自主选路、任意非 CRT/解释器 quoting 矩阵。

**当前结论：Windows 受限策略会 fail-closed，Git Bash 本身没有经过验证的文件围栏。**
