# dsh-gitbash-shell

[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

简体中文 | [English](README_EN.md)

> 让 DeepSeek Harness 在 Windows 上用 Git Bash 运行命令。不需要 WSL，也不用换会话模式。

先安装 [Git for Windows](https://git-scm.com/downloads/win)。插件只使用它自带的 Bash。

## 安装

**桌面端**：在「插件」里安装 `dsh-gitbash-shell`。

**Web 端**：运行下面的命令，然后重启 DSH。

```bash
dsh plugin --profile web add dsh-gitbash-shell
```

新建智能体会话，试着问：「用 Git Bash 运行 `git status`，看看哪些文件改过了。」

**如果提示权限不足**：默认只有完全访问（`danger-full-access`）的会话能用这个 Bash 工具。只读、仅工作区写入或权限不明时，命令不会执行。建议保留访问保护；关闭后，Bash 写入文件将不受沙箱限制。

## 常见问题

**找不到 Git Bash？** 在「插件 → Git Bash Shell → Git Bash 路径」里选择 Git 安装目录下的 `bin/bash.exe`。插件不会改用 WSL 或 PowerShell。

**还想用 PowerShell？** 在插件设置打开「pwsh 工具」，再新建会话。

**怎么确认侧栏终端用的是 Git Bash？**

1. 点「新建终端」。如果已有默认终端，插件不会覆盖它。
2. 选择 **Git Bash**。只写着 `bash` 的选项可能是 WSL。
3. 运行 `uname -s`，结果应以 `MINGW64_NT-` 或 `MINGW32_NT-` 开头。

## 恢复默认设置与卸载

- **侧栏终端**：关闭「自动接管侧栏终端」只会阻止后续更改。若要撤回插件设置的默认值，请从当前配置的 `cordis.patch.yml` 中移除插件写入的 `terminal-controller` 下的 `shell` 字段，再重启 DSH。插件默认写入 `args: ['--login', '-i']`（加载 `/etc/profile` 以设置 UTF-8 语言环境，避免中文乱码）；若终端仍是插件早前写入的旧默认 `['-i']` 且显示名为 `Git Bash`，升级后运行时会自动补上 `--login`（新开的终端立即生效，无需重启 DSH）。自定义参数或自起显示名的配置不会被改动。
- **全局 PTC SDK**：默认关闭，不覆盖 `preset-minimal`。如果启用过，**卸载前先关开关**，趁 DSH 仍在运行时检查日志。`lifted-partial` 表示只恢复了部分设置，手动改过的内容会保留。

桌面端从插件页卸载。Web 端运行以下命令并重启 DSH：

```bash
dsh plugin --profile web remove dsh-gitbash-shell
```

---

[更新记录](https://github.com/KannaKuron/dsh-gitbash-shell/releases) · [反馈问题](https://github.com/KannaKuron/dsh-gitbash-shell/issues) · [MIT](LICENSE)
