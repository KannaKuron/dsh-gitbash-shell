# dsh-gitbash-shell

[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

[简体中文](README.md) | English

> Run commands with Git Bash in DeepSeek Harness on Windows. No WSL or separate session mode required.

Install [Git for Windows](https://git-scm.com/downloads/win) first. The plugin uses only the Bash that comes with it.

## Install

**Desktop:** Open Plugins and install `dsh-gitbash-shell`.

**Web:** Run the following command, then restart DSH:

```bash
dsh plugin --profile web add dsh-gitbash-shell
```

Start a new agent session and try: “Run `git status` in Git Bash and tell me which files changed.”

**Permission denied?** By default, the Bash tool requires full access (`danger-full-access`). It won’t run in read-only or workspace-write sessions, or when permissions are unknown. Keep the access guard on: turning it off leaves Bash file writes outside the sandbox.

## Common questions

**Git Bash not found?** Under **Plugins → Git Bash Shell → Git Bash path**, choose `bin/bash.exe` in your Git installation. The plugin won’t fall back to WSL or PowerShell.

**Need PowerShell too?** Enable the **pwsh** tool in plugin settings and start a new session.

**How do I check the sidebar terminal?**

1. Open a new terminal. The plugin respects an existing default shell.
2. Select **Git Bash**. An entry labeled just `bash` might start WSL.
3. Run `uname -s`. Look for `MINGW64_NT-` or `MINGW32_NT-` at the start of the output.

## Restore defaults and uninstall

- **Sidebar terminal:** Turning off automatic setup prevents future changes. To undo a default set by this plugin, remove only the `shell` field it added under `terminal-controller` in your profile’s `cordis.patch.yml`, then restart DSH. The plugin writes `args: ['--login', '-i']` by default so `/etc/profile` sets a UTF-8 locale for proper Chinese output. If your terminal still has our earlier default `['-i']` under the name `Git Bash`, runtime adoption automatically adds `--login` after updating (new terminals pick it up immediately, no DSH restart needed). Custom args or custom display names are never changed.
- **Global PTC SDK:** Off by default. `preset-minimal` is not covered. **Turn the switch off before uninstalling** and check the log while DSH is still running. `lifted-partial` means only some settings were restored. Your edits are kept.

On desktop, uninstall from Plugins. On Web, run this command and restart DSH:

```bash
dsh plugin --profile web remove dsh-gitbash-shell
```

---

[Release notes](https://github.com/KannaKuron/dsh-gitbash-shell/releases) · [Report an issue](https://github.com/KannaKuron/dsh-gitbash-shell/issues) · [MIT](LICENSE)
