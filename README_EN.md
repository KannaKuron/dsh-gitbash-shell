# dsh-gitbash-shell

[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

[简体中文](README.md) | English

> Run **agent commands on Git Bash by default** on Windows with DeepSeek
> Harness (dsh) — the plugin does NOT replace the host executor (the official
> PowerShell executor stays untouched): it adds its own `bash` tool running
> on a PRIVATE Git Bash executor instance, gives the four OFFICIAL presets
> Git Bash through a per-agent inline tool patch (v0.35.0), keeps the
> official `pwsh` tool (REAL PowerShell) hidden behind a switch (`pwshTool`,
> off by default), and keeps the four `· Git Bash` variant
> presets behind a switch (`variantPresets`, off by default).

### Host requirement & preset alignment

Since v0.59.0 the host floor is **dsh >= 0.2.2-rc.1**, and one build serves
three host generations: **0.2.2-rc.5** (same generation as 0.2.3-alpha.4),
**0.3.0-rc.1 through 0.3.0-rc.5**, and the **0.4.0 generation (through 0.4.0-alpha.2)**. The gate reads `engines.dsh` (ignoring the peer whenever that
field exists; `semver` evaluates with `includePrerelease: true`).
`peerDependencies` mirrors the same range and stays `optional`.
Generation differences are always detected at RUNTIME, never by version
branch: tool-face observation (`getAll` vs `definitions`/`schemas`,
`src/tool-face.js`), the remote execution surface (`exec.host`+`ctx.execHosts`
vs `exec.environment`+`ctx.environments`, `src/exec-host-bash.js`), the PTC
root row (`tool-registry-ptc` vs `tool-executor-ptc`), the office tool
(`tool-document` vs `tool-office`), whether standard carries `tool-cordis`,
whether `progress-updates` is available, whether the `workflow-ptc` and
`tool-workflow` packages remain, and whether PTC hard-disables the manager. Host composition selects the modern or legacy row layout from those packages rather than a version number. The four variants are committed JS
row sets in `src/compositions.js`, mirroring the official
standard/minimal/ptc/cordis split plus the Git Bash delta;
`tests/align-official.mjs` audits each host generation's preset texts row by row (rc.1, rc.5, and
0.4.0-generation checkouts, or `DSH_PRESET_DIR` pointing at an installed
`@deepseek-ai/dsh-web-app/presets`). **Preset ids
never change** (`code-gitbash` kept its historical id when dsh 0.1.2 renamed
the built-in `code` to `ptc` — sessions are pinned to ids, and a rename would
orphan them).

Optional official rows are package-probed from `ctx.baseUrl`: `time-context`,
`tool-schedule`, `tool-plugin-market`, `tool-document`/`tool-office`, and the
minimal-only compaction group. A missing package only drops that row. On the
newer generation standard and ptc carry `customSkillDirs` on
`skill-filesystem` plus `tool-skill`; cordis carries `tool-skill` with
`excludedSkills: ['official-plugins', 'personalized-pages']`. Standard also gains
`tool-cordis` (ptc does not). Every full preset pins
`config: { interrupt: false }` on `tool-subagent-control`, gates the manager
row on `profileContext`, and ships a market row that only cordis gates on
`profileContext` (standard/ptc keep it off). The official `tool-fs` row no
longer carries `config: { applyPatch: false }`: `apply_patch` follows `edit` and
is on by default; our standard/cordis/ptc variants follow, while the minimal
image-only `tool-fs` keeps `edit` off and therefore `apply_patch` off too. The
newer PTC root row is `tool-registry-ptc`; the older generation keeps
`tool-executor-ptc`, `tool-office`, no `tool-cordis` on standard and a
hard-disabled PTC manager — the probe switches automatically and composition
tests lock each dialect. On the 0.4.0 generation, `progress-updates` follows
`persona`, the delegation group and workflow rows are removed, and the three
subagent rows move to the root after compaction and before `tool-ask-user`.
Cordis adds the Harness-customization sentence to its persona. The native and
PTC registry rows remain, and no retired tool-presentation package is used.
Tool copy describes progress updates and subagents rather than a workflow.
`dsh.compatibility.dshReleases` records 0.2.2-rc.5 / 0.2.3-alpha.4 /
0.3.0-rc.1 / 0.3.0-rc.2 / 0.4.0-alpha.1 / 0.4.0-alpha.2 (a repository ledger
not read by the host gate). The rc.2 through rc.5 variants use the rc.1 layout
(the four official preset texts are byte-identical from rc.1 through rc.5,
sha256 checked), and 0.4.0-alpha.2 has the same four preset sha256 values and
row layout as 0.4.0-alpha.1. Per-release isolated-host and real-machine
verification records live in CHANGELOG.

**Guidance and preset selection.** Optional recommendations require a tool visible
in the current step. An existing Bash provider retains its definition. Diagnostics
do not infer SDK bindings or rewrite third-party programs. Switching an unused
session to Chat removes this plugin's Bash tool from that session only.

**Jobs and output.** On hosts with `JobRegistry.detach`, foreground Bash jobs
register with `attached: true` and stay out of the model-visible
`job_list`/task list until promoted to the background. Promotion or caller
finish calls `detach` to release the foreground hidden state; terminal jobs are
removed. Older hosts keep their original path. Remote background Bash returns the host's job ID.
A missing Jobs service or controller rejects a background request instead of running it
in the foreground. Incomplete output is reported per stream; never automatically
repeat a command with side effects.

## Install (public npm package)

```sh
dsh plugin --profile web add dsh-gitbash-shell
```

`dsh plugin add` installs the dependency via pnpm and, seeing the
`dsh.bundle` declaration, appends the package to `dsh.profile.bundles`.
**Restart the profile's host to activate.**

## Logging

A healthy start is silent: lifecycle notes such as preset registration/retirement, tool-face wiring, and sidebar-terminal adoption are omitted by default. Start the host with `DSH_GITBASH_DEBUG=1` to see those debug lines when troubleshooting. Real degradations and failures (schemastery unresolvable, registration or wiring failures, refused execution) always go to stderr regardless of the flag and are never silenced ([issue #46](https://github.com/KannaKuron/dsh-gitbash-shell/issues/46)).

## What it does

The bundle patch (`cordis.patch.yml`) is ADDITIVE ONLY (v0.39.0): it inserts
this plugin's row (`gitbash-shell`) and nothing else — no official row is
disabled or replaced, and the host's own PowerShell executor keeps its place.
The old "replace the executor" three-step patch became runtime work:

1. **`pwsh-sandbox` is NOT withdrawn and no executor row is inserted**: the
   plugin no longer replaces the host executor, so the official `pwsh` tool
   is REAL PowerShell again;
2. **the own bash tool runs on a PRIVATE executor instance**
   (`src/bash-tool.js` + `src/shell.js`): `GitBashSandboxExecutor` — a
   subclass of the shipped `@deepseek-ai/dsh-bash-sandbox` whose inner argv
   is `<git-bash.exe> -c <command>` — is constructed in a private cordis
   scope and is NEVER registered as the `ctx.shell` service (sandbox policy,
   denial classification, background jobs, and settings behavior all
   inherited; **one Windows exception for confined modes — see the next
   section**);
3. **the `gitbash-shell` row**. **v0.35.0 dual form** — by default
   (`variantPresets: false`) it registers NO variants: the inline tool patch
   (`src/inline-tools.js`) registers the own bash tool per agent whenever the
   tool face says "pwsh yes / bash no". A native root lists that face through
   `ctx.tools.getAll(scope)`; a PTC root exposes only `run_code` and hides its
   program bindings, so the plugin reads the live preset's ACTIVE modules
   (`agentPresets.inspectCompositions`) and looks for the `tool-pwsh` and
   `tool-bash` rows instead. The official `pwsh` tool (REAL PowerShell) stays
   hidden behind the `pwshTool` switch (off by default).
   Toggling `pwshTool` changes the tool face (visibility/
   registration) for NEW sessions or after a DSH restart only: a running session
   keeps the face it was created with, and saving just writes one host-log line
   instead of rebuilding that face. With the switch on, it registers the four
   preset variants **declaratively** (`ctx.agentPresets.register`,
   v0.32.0+) — the row sets are committed, diffable JS data
   (`src/compositions.js`) and **no directory is ever materialized**;
   materialized trees left by pre-declarative versions are cleaned one-way at
   boot only when the marker proves the user never edited them (the cleanup
   ignores the switch).

Environment: `bash.exe` is a direct child of the host's managed subprocess provider, not a login launcher. Parent environment values pass through credential scrubbing before the protected `DSH_*` overlay; this does not expose an unfiltered host environment.

### Upgrading from 0.34.x

The variants are OFF by default. **The deployment default preset migrates
automatically**: if you had set a variant (`*-gitbash`) as the default, the
first boot after upgrading switches it to the official successor through the
official settings seam (`standard-gitbash→standard`, `minimal-gitbash→minimal`,
`code-gitbash→ptc`, `cordis-gitbash→cordis`) — idempotent, roster-checked
before writing, and verified by read-back; with `variantPresets` ON nothing
migrates. **Pinned SESSIONS cannot be migrated** (the official
`agent-preset/locked` rule blocks a mid-session switch) — open a new session;
to bring old sessions back as-is, turn `variantPresets` on.

## Security semantics: confined modes on Windows

**POSIX hosts:** the executor's restricted path still inherits the official backend and denial classification. This section concerns Windows.

**Windows own-bash tool fails closed while experimentalNative is ON (default):** read-only, workspace-write or unresolved policy is refused before execution. Only an actually resolved danger-full-access call may run. Restricted requests never admit/start an unconfined process, automatically switch permissions/interpreters, or bypass file-tool denials. This changes the old labelled-bypass behaviour.

- **Refusal is not restored confinement.** No verified confined Git Bash is provided. Historical failures were Win32 error 5 / 0xC0000142. The matched modern MSYS signal pipe uses an explicit SD without a restricting SID; cygheap uses VirtualAlloc, and Core already supplements TokenDefaultDacl. Neither a default-DACL-only fix nor permanent impossibility is established; IPC/OS solutions still require isolated-environment validation.
- **Per-call authority:** a full-access deployment default cannot widen a read-only session. The executor rechecks authority during preparation, at async boundaries and before spawn. Cancellation, owner disposal and direct kill mark output incomplete instead of claiming natural success.
- **Separate file policy:** official file tools retain their own checks; reads are not necessarily workspace-only. The plugin does not rewrite file-tool paths and grants no read/write permission. A refusal never authorizes another-tool workaround.
- **Scope:** this gate covers this plugin's own bash tool. Sidebar interactive terminals, minimal's persistent PTY and other plugins' executors do not acquire confinement from it. The official root PowerShell executor stays untouched.

Historical unconfined records/rendering remain readable; only the user’s explicit experimentalNative opt-out restores the explicitly UNCONFINED route. See CHANGELOG v0.13.2 for history and the changelog for current behaviour/tests.

## Experimental native execution / fail-closed

**Runtime switch `experimentalNative` (default true)**  Settings > Plugins > dsh-gitbash-shell > Windows Git Bash access guard. ON refuses the plugin's `bash` tool before execution in restricted/unresolved Windows access modes. OFF immediately restores explicitly `unconfined` Bash, which does not enforce shell file-write restrictions. Changes affect subsequent calls in existing sessions without restart. Running jobs continue. Only the user can choose `danger-full-access` in the session access-mode control. Agents must not relax permissions automatically. `experimentalNative` only controls this safety gate and offers no extra native tool; `pwshTool` and `variantPresets` remain independent.

When the host first records an unchanged preset, the existing tool registrations stay. A restricted preset such as Chat withdraws the plugin tools immediately. Switching back exposes eligible tools on the first step and calls wait for their new implementations.

## Git Bash and Windows command boundaries

These differences come from Git Bash/MSYS itself. The plugin does not rewrite
commands or guess output encodings.

- **Slash options**: MSYS can treat native Windows `/all` and `/c` as paths.
  Tested alternatives are `ipconfig //all`, `cmd //c`, or a per-command
  `MSYS2_ARG_CONV_EXCL='/all' ipconfig /all`. Exclusions match prefixes: excluding
  `/c` also excludes `/c/...` file paths, so explicitly use native drive-letter
  paths for those arguments. Example: `schtasks /run /tn X` becomes
  `... 'C:/Program Files/Git/run'`; use the per-command
  `MSYS2_ARG_CONV_EXCL='*' schtasks /run /tn X`. Do not export `MSYS2_ARG_CONV_EXCL='*'` globally.
  A converted `cmd /c` may exit0 without performing the intended action; verify
  the expected effect, not only the exit code.
- **Output encodings**: the host decodes UTF-8. Native programs may emit CP936/GBK
  or another code page. Prefer a program's UTF-8 option, or explicitly convert
  known-encoding bytes before capture while preserving the original exit state.
  Locale variables do not guarantee native UTF-8. Do not decode all Bash output
  as GBK or infer encoding from replacement-character counts: one call can mix
  UTF-8 and GBK, and an already-corrupted string cannot recover the original bytes.
- **run_code**  Node fs/path calls inside programs use Windows native paths (drive-letter or UNC) or cwd-relative paths. The plugin does not rewrite source or translate path arguments.
- **Output** shows text and exit status on success. Stream errors include reasons and available output locations. Background job details remain available via `job_output` after consuming the output.
- **Preset changes** preserve the existing tools when the host first records an unchanged preset. A restricted preset such as Chat withdraws the plugin tools immediately. Switching back exposes eligible tools on the first step and calls wait for their new implementations.
- **Security**: `experimentalNative` ON refuses restricted calls before execution; this does not create a file sandbox. A file-tool policy denial never authorizes a shell retry.

## Config

The `gitbash-shell` row (also the configForms key) takes the `presets` list and
the cooperation switch:

```yaml
- id: gitbash-shell
  config:
    presets: [standard-gitbash, minimal-gitbash]   # all four by default
    suppressPeerCordis: false                       # dedupe against dsh-ptc-cordis-preset, off by default
```

`suppressPeerCordis` (boolean, **off by default**) drops `创造模式 · Git Bash` (`cordis-gitbash`)
from the roster only while two facts hold **at the same time**: the switch is `true` **and**
dsh-ptc-cordis-preset reports that its `PTC 创造模式` is the Git Bash variant. Off by default means
the four-variant default roster is unchanged; see
[Cooperation with dsh-ptc-cordis-preset](#cooperation-with-dsh-ptc-cordis-preset) for the decision
rule, the timing, and how both sides share one state.

Own-bash-tool config: `bashPath` lives on the settings card (= the `bashPath`
field of the `gitbash-shell` row config); a pre-v0.39 legacy profile's
`gitbash-executor` row config is still read first (compatibility):

```yaml
- id: gitbash-shell
  config:
    bashPath: "D:/Tools/Git/bin/bash.exe"   # default '' (empty) = automatic chain
```

The automatic chain (empty `bashPath`) probes, in order: explicit settings → default
install locations → PATH → `git.exe` reverse lookup → `git --exec-path` (covers
Scoop/choco shim layouts and the `ucrt64` runtime, v0.33.0) + the GitForWindows
registry `InstallPath` → the registry `Path`. Resolution is re-read live per
consumer (never frozen at boot, v0.33.0), and only Git for Windows' own bash
counts — WSL / MSYS2 / Cygwin are refused with guidance, never substituted.

### Bash init script: `initScript` (empty = off, v0.45.0, issue #37)

```yaml
- id: gitbash-shell
  config:
    initScript: "~/.dsh/bash-env.sh"   # default ""; point it at a script
```

When set, every bash command this plugin runs gets it as `BASH_ENV` — bash's own hook
for **non-interactive** shells, so `bash -c` sources it first with none of `-l`'s side
effects (no `cd $HOME`, no PATH reordering, no profile output in stdout). The reported
use case is fnm / nvm-style node managers: put `eval "$(fnm env)"` in that file and
`node` / `npm` become visible to every tool call.

Two boundaries: whatever the script prints lands in the command's output (do not `echo`
in it), and the file must exist — bash silently ignores a missing `BASH_ENV`, so a typo
behaves exactly like "not set". `~` expands to the home directory.

## Upgrade note: dsh-ops compatibility removed

This version no longer adopts dsh-ops rows, translates `ops_*` arguments, or ships the FastCtx `gb_*` tools, and it no longer reads or writes a dsh-ops row or `.gitbash-ops-ownership.json`. If an older version changed a built-in dsh-ops mode to `bash: false`, **disable the Git Bash plugin on the old version first so its restore hook returns the adopted fields, then upgrade**. After upgrading, old overrides are not restored automatically: reset them from the dsh-ops settings card or clear the override manually. The plugin never edits user files on its own.

All automatic path/dialect translation is also removed (prompt path rewrite, path-argument and result rewriting, `run_code` path-literal rewriting, the `DSH_PATH_DIALECT` environment fact, and switches such as `posixPaths`/`subagentDialect`/`programPathMode`/`codePaths`/`virtualMounts`/`localTools`), along with `gitbash_native`, `gitbash_to_native_path`, `pathTool` and `fastctxTools`. Ordinary model calls need only the Git Bash `bash` tool; file tools and `run_code` programs use Windows native or cwd-relative paths; official `pwsh` stays opt-in. See [execution and access boundaries](<docs/experimental-native-execution.md>) and [validation scope](<docs/experimental-native-verification.md>).

## Cooperation with dsh-ptc-cordis-preset

This plugin publishes a `gitBash` host capability (`{ active, bashPath }`, plus
`pwshToolEnabled` and the Windows `inlinePatched` shape; active only on Windows).
[dsh-ptc-cordis-preset](https://github.com/KannaKuron/dsh-ptc-cordis-preset)
v0.5.0+ detects it: with the current inline-patch shape (`inlinePatched: true`)
it keeps the official win32 shape (`tool-pwsh` on, `tool-bash` off) and this
plugin's inline patch supplies the private Git Bash tool; older peers register
the Git Bash shape. Without this plugin the PTC preset stays as its own plugin
manages it.

### Dedupe switch: `suppressPeerCordis` (off by default, v0.25.0)

Once the cooperation is active, `创造模式 · Git Bash` (this plugin's `cordis-gitbash`) and the
peer's Git Bash-materialized `PTC 创造模式` describe the same mode, and with both plugins installed
they are listed side by side by default. Turning on `suppressPeerCordis` in this plugin's row
Config is what retires this plugin's variant (request and tradeoffs:
[issue #7](https://github.com/KannaKuron/dsh-gitbash-shell/issues/7)).

**Two facts must BOTH hold — neither alone is enough:**

- the switch is `true`;
- and the peer reports `gitBashActive: true` through the `ptcCordisPreset` host capability (that
  is, its `PTC 创造模式` really is the Git Bash variant).

A peer that is **absent / not mounted yet / not active / older than 0.14.0** ⇒ nothing is dropped:
we would rather show one extra roster entry than cost the user a mode because the peer could not be
seen. The switch is off by default, so nothing changes unless you ask for it.

**When it takes effect:**

The switch is **live**: it rides the row Config's volatile channel and the peer
capability is watched through `ctx.inject(['ptcCordisPreset'])` (**independent
of plugin row activation order**); either change reconciles on the spot —
retiring logs `preset 'cordis-gitbash' retired (dsh-ptc-cordis-preset covers
Creation mode on Git Bash)`, restoring logs `preset 'cordis-gitbash'
registered declaratively`. Sessions already mounted keep their own composition
snapshot and are never rewritten; the roster change shows up for new sessions.

**Both settings cards show one and the same state**: the single authoritative value lives in this
plugin's own row Config; the peer's card binds that same row through
`ctx.configForms.get('gitbash-shell')` and writes the same field (DSH officially supports editing a
namespace another plugin owns), so a change on either side shows up on the other immediately —
there is no second copy and no sync logic.

The settings card's own **Plugin cooperation** fold detects the peer through the keyed
`plugins.bundle.config` slot (`dsh-ptc-cordis-preset`) instead of the `configForms` namespace:
since dsh-ptc-cordis-preset v0.29.0 an empty Config no longer opens that namespace, and the old
probe would report an installed peer as missing.

**Versions**: the switch itself ships in **this plugin ≥ 0.25.0**; the peer's cooperation
capability ships in **dsh-ptc-cordis-preset ≥ 0.14.0**.

### Global PTC SDK: `globalPtcSdk` (off by default)

The settings card's **Global PTC SDK** row controls the profile's root executor. OFF adopts no overrides.
ON writes `tool-registry-native: { disabled: true }` and `tool-registry-ptc: { disabled: false }`, so agents
without an explicitly scoped native registry reach their tools through the `run_code` SDK. The SDK carries
this plugin's Git Bash and no separate `pwsh`. **This writes the profile patch and takes effect after a DSH restart.**

From v0.57.0 the row ids follow dsh 0.2.3-alpha.3 and are `tool-registry-*`. Rows written by older
versions (`tool-executor-native`/`tool-executor-ptc`) do not break the host (the patch engine warns
and skips missing ids), but the switch no longer affects a new host. The first adopt migrates
receipt-owned legacy rows whose fingerprints still match into the new rows; turning the switch off
lifts them as well, leaving no dead rows behind.

- **`preset-minimal` is not covered**: its `persona.complete: true` erases the PTC SDK during prompt assembly,
  leaving `run_code` without a usable SDK. This switch does not support minimal and deliberately does not restate
  that preset (which would freeze the official rows). Own a deployment-specific preset override for minimal,
  or use standard/ptc/cordis instead.
- **Only unchanged rows written by this switch are lifted**: `.gitbash-global-ptc-ownership.json` beside the patch
  records the written row ids and their data-plus-YAML-comment fingerprints. Turning the switch off, disabling,
  or uninstalling the plugin lifts only receipted rows whose fingerprints still match. Handwritten same-value rows,
  later value/config edits, and added comments are preserved.
- **Per-row recovery is composition-safe**: before splicing, the writer simulates the base defaults (native ON, PTC OFF)
  plus every retained row and requires exactly one enabled executor. An untouched sibling is lifted only when that
  invariant still holds; partial recovery logs `lifted-partial`. If a removal would leave two executors or none
  (including an opaque `!!js` row), the row and its receipt stay in place and the log says `kept-user-choice`
  with manual review required.
- **Failure boundaries**: a malformed receipt fails closed. Patch writes and rereads use the host atomic writer and
  the same profile lock; a verification failure restores the previous patch bytes. Disposal logs lift failures without
  blocking host shutdown.
- **Turn the switch off before uninstalling**: `dispose` runs only while the host is up and the plugin fiber is
  destroyed. Stopping the host first and then removing or disabling the plugin from the CLI never loads the plugin,
  so the written executor rows stay in the patch. Turn `globalPtcSdk` off in the settings card first (the field is
  volatile because the host refuses to persist a non-volatile Config field; the off intent is saved immediately but
  the lift runs on the **next start or at uninstall disposal**, never at click time), confirm the log, and only then
  stop the host; if the host is already stopped, remove the two rows manually using the receipt.

## Sidebar terminal (v0.29.0+): the official "new terminal" runs Git Bash

dsh's own terminal is resolved by the official `terminal-controller` row, not by this plugin's executor. On a machine
whose PATH `bash` is the WSL launcher, that terminal used to start Ubuntu. This plugin now writes the verified Git Bash
into that row (only when the row has no shell of its own — an explicit choice is never overwritten; the display name is
`Git Bash` so it cannot be confused with the WSL candidate, which is left in the menu). `shellCandidates` is untouched.

**Three-step check (Windows)**

1. Install Git for Windows, restart dsh, open this plugin's settings card: the "adopt the sidebar terminal" switch is on
   and the host log shows `official sidebar terminal switched to Git Bash: …`.
2. Open a new terminal and confirm it really is Git Bash (either check works; **`uname -s` is the hardest**):
   - `uname -s` ⇒ `MINGW64_NT-10.0-<build>` (Git Bash's system name; WSL prints `Linux`);
   - `echo $MSYSTEM` ⇒ `MINGW64` (simplest).
   ⚠️ **Do not judge by `uname -r`**: under Git Bash / MSYS2 it is the **MSYS runtime version** (e.g.
   `3.6.9-b4195d69.x86_64`), whereas WSL prints `6.x.y.z-microsoft-standard-WSL2` — neither can decide this alone.
3. **Revert**: turning the switch off only stops FUTURE writes; it does not remove the `shell` field already written to
   the profile config. To restore the original exactly, delete that field from the `terminal-controller` row in the
   profile patch and restart dsh.

## Cooperation with dsh-better-sidebar

When [dsh-better-sidebar](https://github.com/omdsh-dev/DSH-better-sidebar) (v0.15.2+) is installed, on Windows this plugin points its terminal shell at Git Bash — both the sidebar's UI terminal tabs and the model-facing `terminal_*` tools, with no upstream change and no restart. The seam depends on the sidebar version:

- **v0.15.2–v0.19.1**: adopt the runtime `terminalShell` setting; every Windows boot writes Git Bash unconditionally. The bundle patch also sets `config.shell` on the sidebar row for boot-time resolution (so the tab label reads `bash` too; harmless-skipped when the sidebar is absent).
- **v0.21.0+**: `terminalShell` is gone from the sidebar's row Config (issue #47 reports the failure on 0.32.1). The host half detects the missing field and stops writing it (no more per-boot warning). On Windows, once a verified Git Bash is resolved, the client half calls the terminal service's `selectShell()`, which sets this browser's terminal preference — the same preference the Side card and official terminal menu use. It is browser-local: another browser or a cleared localStorage needs one more selection. `adoptSidebar: false` still disables it.
- **Removing this plugin**: v0.31 and earlier restore the previous value; the v0.32+ browser-local preference is not restored automatically — pick another shell in the terminal menu.
- Disable the adoption with `adoptSidebar: false` in this plugin's row config.

## License

MIT © KannaKuron. Inspired by
[dsh-ptc-cordis-preset](https://github.com/KannaKuron/dsh-ptc-cordis-preset).

### Runtime compatibility and configuration preservation

- Persistent-terminal shell adoption is generation-aware: dsh 0.2.3-alpha.3+
  gets `config.preferredShells: ['bash']` on the official
  `optional-terminal-panel` row (an existing non-bash first entry, an empty
  array, or a non-literal value is kept as the user's choice), while a profile
  without the panel row keeps the legacy `shellPath` path. Both preserve the
  row's other options and comments and use the same profile lock as Core's
  configuration editor; `autoTerminalShell: false` or a disabled panel makes
  it read-only.
- dsh-ops compatibility is removed: the plugin no longer reads or writes
  dsh-ops rows or the profile-local `.gitbash-ops-ownership.json`. Adopted
  values left by older versions are not restored automatically; see the upgrade
  note above for resetting them from the dsh-ops settings card or manually.
- Companion ownership checks include hidden global and ancestor tools. The PTC
  plugin receives Git Bash availability through the `gitBash` capability service.
