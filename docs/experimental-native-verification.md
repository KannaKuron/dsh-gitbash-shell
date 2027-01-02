# Git Bash 回归验证范围与限制

> 这里列出可重复的回归覆盖与尚未验证的 Windows 安全边界。
> 关联：[产品边界](<experimental-native-execution.md>)与[CHANGELOG](<../CHANGELOG.md>)。
> 历史轮次的具体计数与时点记录见 CHANGELOG；以下为当前能力面的验证范围。

## 1. 当前验证范围

- **Windows fail-closed**：`experimentalNative` 开启时，`read-only`、`workspace-write` 或缺失/未解析策略在自有 bash 工具的工作目录准备、Jobs admission 与 spawn 前拒绝，零无围栏进程；只有真实 `danger-full-access` 放行。拒绝不被当作权限拒绝后的换工具许可。
- **开关两态**：`experimentalNative` 关闭立即恢复明确标注 `unconfined` 的兼容 Bash（不执行 shell 文件写入限制），现有会话后续调用生效且不终止已开始的任务；历史 unconfined 记录只读兼容。
- **POSIX 宿主**：自有执行器的受限路径继承官方后端与拒绝分类。
- **PTC 步骤固定绑定（issue #68）**：在 0.4.0-rc.2 与 0.4.1-alpha.2 真实 `PtcToolRegistry` + `ToolStep.capture` + `systemPrompt.assemble` + `run_code` 下，验证 pin 之后 Jobs 卸载/重载、`agent-preset/selected`、pin 前无 Jobs 而 pin 后 Jobs 才激活三类顺序中，pin 住的 `tools.bash` 均命中同一 `ToolDefinition` 并成功执行；便携回归同时锁槽位不二次 register、chat 面同步注销与旧 execute 拒绝。
- **工具面**：官方四个预设的行内补位（“有 pwsh 无 bash”）与撤回；Chat 等受限预设撤下插件工具并在切回后第一步恢复；`variantPresets` 四变体与官方行集跨代对齐；PTC 根只暴露 `run_code` 时通过 `agentPresets.inspectCompositions` 观测；同名外部工具不覆盖。
- **持久终端与侧栏终端**：`optional-terminal-panel.config.preferredShells`（dsh >=0.4.0-rc.2，仅补 `['bash']`，旧 per-backend 行只按签名清理、绝不新写 `shellPath`）与侧栏 `terminal-controller`（`--login -i`）；只写空的、幂等、不覆盖用户选择、保留注释与其它字段、同一 profile 锁；`terminal-controller` 只写空 shell、不覆盖显式选择、不改 `shellCandidates`；dsh-better-sidebar 两条通道互不影响。
- **官方 pwsh**：`pwshTool` 开关只改变官方 `pwsh` 的可见性，不替换官方 root PowerShell 执行器。

## 2. 验证边界

- 拒绝**不是**恢复真实围栏：尚无已验证的受限 Git Bash；真实 restricted-token/ACL/IPC/VM 正负权限与任意非 CRT 解释器 quoting 尚未验收。
- 生产 GUI、真实 LLM 自主选路、会话 replay 尚未验收；单元/受控测试与真实宿主预览不能互相替代。
- 断言覆盖不等于真实用户场景覆盖；新增行为必须补对应负向断言（拒绝、不覆盖、不重复、不越界）。

## 3. 复现方式

安装开发依赖并准备对应宿主后运行：

```bash
npm test
```

需要已安装宿主导出的预览测试：

```bash
DSH_PREVIEW_HOST_DIR='<实际宿主 resources/app 绝对路径>' npm run test:preview
```

测试通过[host loader](<../tests/host-loader.mjs>)解析安装的 Core 导出。预览无需原生执行工具的 evidence 目录设置。

## 4. 历史注记

早先轮次中的 `gitbash_native`、自动路径/方言转换（`posixPaths`/`DSH_PATH_DIALECT` 等）、FastCtx `gb_*` 与 dsh-ops 联动均已移除，相关接口与测试不再属于当前验证面；历史轮次的数字与结论以 CHANGELOG 记录为准。

## 5. 转正式功能前的验收清单

- [x] 维护者裁决默认开启的 volatile 开关 `experimentalNative`，关闭恢复明确 UNCONFINED 的旧行为。
- [x] 持久终端接管只写 `optional-terminal-panel.preferredShells`，只改未配置项并保留注释，旧 per-backend 行仅签名清理。
- [ ] 真实 Windows 受限环境（token/ACL/IPC 等）的实际正负权限验收。
- [ ] 生产 GUI / full plugin apply、真实 Agent 自主选路、会话 replay。
- [ ] SSH/PTY、代表性非 CRT/解释器程序的实际 quoting 与编码边界。
- [ ] 更多真实宿主版本与布局；能力不足不得误 advertise。

**Windows 受限策略会 fail-closed，但 Git Bash 本身尚无经过验证的文件围栏。**
