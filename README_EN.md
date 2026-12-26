# dsh-gitbash-shell

[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

[简体中文](README.md) | English

> **v0.53.0:** adds an independent **Path tool** switch ([issue #45](https://github.com/KannaKuron/dsh-gitbash-shell/issues/45)). Turning it off only hides/disables `gitbash_to_native_path`; `gitbash_native` and the fail-closed safety gate are unaffected. Changes apply to subsequent calls immediately; tool-face visibility updates after a DSH restart. See the [design, interfaces and decisions](<docs/experimental-native-execution.md>), [verification matrix](<docs/experimental-native-verification.md>) and CHANGELOG.

> Run **agent commands on Git Bash by default** on Windows with DeepSeek
> Harness (dsh) — the plugin does NOT replace the host executor (the official
> PowerShell executor stays untouched): it adds its own `bash` tool running
> on a PRIVATE Git Bash executor instance, gives the four OFFICIAL presets
> Git Bash through a per-agent inline tool patch (v0.35.0), keeps the
> official `pwsh` tool (REAL PowerShell) hidden behind a switch (`pwshTool`,
> off by default), keeps the `gb_*` FastCtx file tools behind a switch
> (`fastctxTools`, off by default since v0.39.4 — dsh-ops 0.3.0's native
> `ops_*` tools superseded FastCtx), and keeps the four `· Git Bash` variant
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
in the current step. An existing Bash provider retains its definition. TypeScript
`run_code` still gets the applicable Strict or Legacy guidance. Diagnostics count
mixed roots and `code_run` without inferring SDK bindings or rewriting third-party
programs. Switching an unused session to Chat removes this plugin's Bash, native
and path tools from that session only.

**Jobs and output.** On hosts with `JobRegistry.detach`, foreground Bash and
Native jobs register with `attached: true` and stay out of the model-visible
`job_list`/task list until promoted to the background. Promotion or caller
finish calls `detach` to release the foreground hidden state; terminal jobs are
removed. Older hosts keep their original path. Remote background Bash returns the host's job ID. New native
calls use the current Jobs service; admitted work stays with the original instance.
A missing service or controller rejects a background request instead of running it
in the foreground. When either stream needs a file, both streams are considered
for storage, including a short receipt that ended early. Check per-stream
completeness and the actual exit code after a quota, write or pipe attachment
failure. Never automatically repeat a command.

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
   Toggling `pwshTool` or `experimentalNative` changes the tool face (visibility/
   registration) for NEW sessions or after a DSH restart only: a running session
   keeps the face it was created with, and saving just writes one host-log line
   instead of rebuilding that face. The native tools' execution gate still
   follows the current switch immediately. The `gb_*`
   FastCtx tools (`src/fastctx-bridge.js`) publish alongside — **retired to
   an explicit opt-in from v0.39.4** (dsh-ops 0.3.0 replaced FastCtx with
   native `ops_*` file tools; when dsh-ops is present the bridge stands down
   regardless, and this plugin keeps the `/c/` dialect unified across both
   tool families by translating `ops_*` arguments and echoing their results
   and errors back in MSYS form). With the switch on, it registers the four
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

**Windows bash/native tools fail closed while experimentalNative is ON (default):** read-only, workspace-write or unresolved policy is refused before execution. Only an actually resolved danger-full-access call may run. Restricted requests never admit/start an unconfined process, automatically switch permissions/interpreters, or bypass file-tool denials. This changes the old labelled-bypass behaviour.

- **Refusal is not restored confinement.** No verified confined Git Bash is provided. Historical failures were Win32 error 5 / 0xC0000142. The matched modern MSYS signal pipe uses an explicit SD without a restricting SID; cygheap uses VirtualAlloc, and Core already supplements TokenDefaultDacl. Neither a default-DACL-only fix nor permanent impossibility is established; IPC/OS solutions still require isolated-environment validation.
- **Per-call authority:** a full-access deployment default cannot widen a read-only session. Native preparation, async boundaries and the spawn seam recheck authority. Cancellation, owner disposal and direct kill mark output incomplete instead of claiming natural success.
- **Separate file policy:** official file tools retain their own checks; reads are not necessarily workspace-only. The path helper only converts strings: no existence check or permission grant. A refusal never authorizes another-tool workaround.
- **Scope:** this gate covers this plugin's own bash/native tools. Sidebar interactive terminals, minimal's persistent PTY and other plugins' executors do not acquire confinement from it. The official root PowerShell executor stays untouched.

Historical unconfined records/rendering remain readable; only the user’s explicit experimentalNative opt-out restores the explicitly UNCONFINED route. See CHANGELOG v0.13.2 for history and the changelog for current behaviour/tests.

## Explicit tools

**Runtime switch `experimentalNative` (default true)**  Settings > Plugins > dsh-gitbash-shell > Experimental native execution / fail-closed. ON refuses restricted/unresolved Windows Bash and offers available companions. OFF immediately disables both tools and restores explicitly `unconfined` Bash, which does not enforce shell file-write restrictions. Changes affect subsequent calls in existing sessions without restart. Running jobs continue. Only the user can choose `danger-full-access` in the session access-mode control. Agents must not relax permissions automatically. This switch is independent of path translation settings.

**Path tool switch `pathTool` (default true):** Settings > Plugins > dsh-gitbash-shell > Path tool. It controls `gitbash_to_native_path` only: OFF unregisters the tool from the current session face and immediately refuses execution; `gitbash_native`, the fail-closed safety gate and path dialect are untouched. Changes affect subsequent calls in existing sessions without restart; the new face applies to new sessions or after a restart. It composes with `experimentalNative` — the master switch OFF disables both.

Both companions join the Windows own-bash agent scope without replacing official tools/root providers. Existing names are not overwritten. Missing public native executor/OutputCollector capability skips native without breaking bash/path; minimal's persistent terminal does not use this inline patch.

`gitbash_native` registers a stable slot synchronously at `agent/created`. Preflight resolves the host `defineTool` and native capability. The slot and actual executor share `nativeToolDefinition()`, so the name, description and schema stay identical across steps (issue #38). If the host lacks Jobs or preflight fails, late registration remains available. Turning `experimentalNative` off stops subsequent executions immediately. An existing slot can remain visible until the agent is disposed. A failed mount or a tool set that no longer needs the slot withdraws it.

- **gitbash_to_native_path**: `{ msys_path: completeValue } → { native_path }`, using fresh shared mount facts. Native Windows/cwd-relative values may pass through; unknown MSYS roots/missing facts, URLs, empty/NUL values reject. Independent of automatic dialect/codePaths switches, with no filesystem access or permission grant.
- **gitbash_native**: description, absolute `executable: {kind:'path',value}`, `argv: [{kind:'literal'|'path',value}]`, optional absolute typed cwd. Literals avoid MSYS conversion; only declared paths translate/normalize. No bare command, model env, implicit scripts, .cmd/.bat or escalation. Known interpreters require explicit `entrypoint:'interpreter'`; this is not executable attestation or a guarantee about arbitrary cmd/non-CRT parsers.
- Independent stdoutEncoding/stderrEncoding: utf8 (default), gbk, utf16le or raw; errors defaults to replace, strict is opt-in. Unknown mixed bytes require raw rather than guessing. Decoding/storage failures retain actual exit facts; never blindly rerun side effects because display failed.
- Existing Jobs supports background/promotion when its controller is attached. Missing capability rejects rather than ignoring fields. Without Jobs, foreground uses a kill deadline; preparation also has bounded cancellation. Owner disposal/direct kill marks interrupted output.
- Each operation shares an 8 MiB disk cap across raw and decoded output from both streams, within a 16 MiB adapter payload budget. Process RSS and caller copies are outside this budget. Files use a host-owned temporary directory. Check `sourceComplete`, pipeline `complete`, tail `lossy` and `artifact.complete` separately.

**Diagnostics and temporary output**  Open the diagnostics section of the settings card to load one summary. Refreshing or changing storage settings reloads it. Closing it cancels pending requests. There is no polling. The copy action includes only versions, booleans, permission modes and counters. Paths, commands, content, environment values and credentials are excluded. Tool counts show agents with plugin-owned registrations and agents with same-name root declarations. New hosts expose the live root. Older hosts expose the last request header. Missing observations show as unknown. A PTC root can expose only `run_code` while SDK bindings remain usable. Jobs reflect tracked agents and count shared jobs once.

| Row field | Default | Effect |
|---|---|---|
| `nativeQuotaMiB` | 256 | Disk allowance shared by agents during this activation, integer 0–4096. Zero disables new files. Existing writers keep their reservations when the limit falls. |
| `nativeRetentionHours` | 24 | Advisory expiry after 1–8760 hours. Reclaimable bytes remain zero while reader lifetimes are unknown. |
| `nativeSaveAll` | false | Clean short foreground output stays in memory by default. Enable this to save it too. Raw streams, overflow and decoding errors can require files regardless. |

Background and timeout-promoted `gitbash_native` jobs try to save both streams within the existing quota, even for short receipts.
Jobs shares one buffer across streams and does not expose its capacity. A final read can evict a receipt, so even a small job can use disk space.
Each terminal `job_output` reports the available text and raw files by stream. Check for partial files or missing output before repeating a command with side effects.

Incomplete files are reported separately from the producer's exit status. Never retry a command just because storage failed. Unloading or restarting resets the counters and leaves completed files in place. The plugin never scans previous directories or purges files automatically.

**Agent routing:** descriptions distinguish shell syntax/pipelines/redirection/POSIX scripts (bash), exact native .exe argv/known per-stream encoding (offered gitbash_native), complete MSYS runtime values before Node I/O (offered gitbash_to_native_path), and genuine cmdlets/services/WMI (offered, enabled pwsh). Guidance follows actual visibility and replaces its own block on reassembly. Permission denial means stop, not another-tool/mode retry; display failure never authorizes blindly repeating side effects.

PTC directly calls only `run_code`. Invoke the offered `tools.gitbash_to_native_path` or `tools.gitbash_native` inside it. The plugin's PTC routing section explains SDK selection, and binding descriptions explain their purpose. Tests cover Core native and PTC prompt delivery. Autonomous model selection remains untested. The example assumes a complete `inputPath`.

```typescript
const resolved = await tools.gitbash_to_native_path({ msys_path: inputPath });
const fs = await import('node:fs/promises');
const text = await fs.readFile(resolved.native_path, 'utf8');
inspect(text); // On older function-body runtimes use return text instead.
```

**Migration**　Strict is the default. For Node I/O, replace old literals with native Windows paths, relative paths or the explicit conversion above. If the binding is missing, report that limitation. Choose Legacy explicitly only for programs that require the previous scanner.

| Condition | Declared local path fields | TypeScript strings | Fill missing TEMP/TMP |
|---|---|---|---|
| Dialect off, excluded agent or remote target | Unchanged | Unchanged | Off |
| No mode, old `codePaths` missing or `true` | Translate | Strict, unchanged | On by default |
| No mode, old `codePaths: false` | Translate | Strict, unchanged | Off by default |
| `programPathMode: strict` or unknown mode | Translate | Unchanged | Inherit old setting |
| `programPathMode: legacy` | Translate | Scan literals. Routes and search terms may change | Inherit old setting |

An explicit boolean `programTemp` overrides the old setting. It only fills missing variables in eligible local Windows TypeScript programs when virtual mounts supply a temp directory. Existing values, HOME and PATH are untouched. Select Strict and turn off this option to keep all source unchanged. Old defaults and explicit `true` resolve identically. Neither opts into Legacy. Opening the settings card writes nothing.

## Native Windows and run_code compatibility boundaries

The tool description always warns about these argument, encoding and security
boundaries, independently of the path-dialect switch. The plugin does not
silently rewrite command source, globally disable argument conversion or guess
output encodings.

- **Slash options**: MSYS can treat native Windows `/all` and `/c` as paths.
  Tested alternatives are `ipconfig //all`, `cmd //c`, or a per-command
  `MSYS2_ARG_CONV_EXCL='/all' ipconfig /all`. Exclusions match prefixes: excluding
  `/c` also excludes `/c/...` file paths, so explicitly use native drive-letter
  paths for those arguments. Example: `schtasks /run /tn X` becomes
  `... 'C:/Program Files/Git/run'`; use the per-command
  `MSYS2_ARG_CONV_EXCL='*' schtasks /run /tn X`, or `gitbash_native` to execute
  the native program directly. Do not export `MSYS2_ARG_CONV_EXCL='*'` globally.
  A converted `cmd /c` may exit0 without performing the intended action; verify
  the expected effect, not only the exit code.
- **Output encodings**: the host decodes UTF-8. Native programs may emit CP936/GBK
  or another code page. Prefer a program's UTF-8 option, or explicitly convert
  known-encoding bytes before capture while preserving the original exit state.
  Locale variables do not guarantee native UTF-8. Do not decode all Bash output
  as GBK or infer encoding from replacement-character counts: one call can mix
  UTF-8 and GBK, and an already-corrupted string cannot recover the original bytes.
- **run_code** preserves data like `/c/orders` or `/tmp/cache` by default. Only Legacy attempts literal conversion. Tagged or interpolated templates may remain unchanged. Smart is unavailable because lexical analysis cannot prove filesystem intent. Declared local fields such as `read.file_path` still translate.
- **Native results** show output and exit status on success. Stream errors include reasons and available artifact paths. PTC keeps structured `outputFacts`. Background job details remain available via `job_output` after consuming the output.
- **Preset changes** preserve the existing tools when the host first records an unchanged preset. A restricted preset such as Chat withdraws the plugin tools immediately. Switching back exposes eligible tools on the first step and calls wait for their new implementations.
- **Security**: Experimental native execution refuses restricted calls before execution while experimentalNative is ON; this is not restored confinement. A file-tool policy denial never authorizes a shell/native retry.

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

## Cooperation with dsh-ops: one bash per face (v0.50.0; dsh-ops 0.5.0+ single row)

The host cannot turn "visible but denied" into "hidden": `tools.restrict` filters
only the inherited surface, while dsh-ops registers `ops_bash` in each agent's
OWN layer. dsh-ops 0.5.0 collapsed the old component and preset-mode rows into
one `dsh-ops` row and moved shell publication behind the `bash` key of each
built-in mode section. This plugin writes `bash: false` into `minimal`,
`standard`, `ptc` and `cordis` through the official `configEditor` channel — and,
on dsh-ops 0.5.3+, into `ops-ptc` when that row actually publishes the section —
so `ops_bash` is not registered for those modes while the plugin is enabled. It
never touches `global.bash`, `presets.<custom id>`, the pwsh7 overlay, file
tools or background jobs (`bash` gates `mountSessionBash` only; pwsh uses
`mountBundledPwsh`).

**0.5.0 removed the old `dsh-ops-shell` / `dsh-ops-file` / `dsh-ops-mode-*`
rows, and v0.50.0 removes the matching adoption logic.** An older dsh-ops
profile is no longer deduplicated: upgrade to dsh-ops 0.5.0 (or stay on this
plugin v0.49.0). Disabling or uninstalling lifts only the `bash: false` entries
this plugin wrote (the dispose hook leaves the rest of each section untouched);
re-enabling adopts again.

Three edges: (1) an override left behind by uninstalling while dsh was shut down
can be cleared from the dsh-ops settings card, or by reinstalling and then
disabling this plugin so the restore hook runs; (2) if you manually set the
value back to `true`, that is your choice and this plugin leaves it alone;
(3) 0.5.0+ only affects the built-in modes — 0.5.0–0.5.2 has four; 0.5.3 adds
`ops-ptc` (OPS (PTC)), adopted only when the row carries that section, so an
older row never receives an unknown key. Unlisted custom presets are no longer
integrated globally, and this plugin's `ptc-cordis` plus the `· Git Bash`
variant ids are not built-in, so dsh-ops publishes no `ops_bash` there.
dsh-ptc-cordis-preset v0.26.0 mounts `dsh-ops/integration` for its own file
tools with `shell: false`, so our bash remains the only command tool.

## Cooperation with dsh-ptc-cordis-preset

This plugin publishes a `gitBash` host capability (`{ active, bashPath }`,
active only on Windows). [dsh-ptc-cordis-preset](https://github.com/KannaKuron/dsh-ptc-cordis-preset)
v0.5.0+ detects it while materializing `PTC 创造模式`: with both installed,
the PTC preset is materialized as Git Bash automatically (tool-bash on,
tool-pwsh off) — no extra mode, no manual edits. Without this plugin the PTC
preset stays as its own plugin manages it.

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

## POSIX path dialect (introduced in v0.7.0, gated by the `posixPaths` switch)

While commands default to this plugin's own Git Bash tool on Windows, the
plugin makes every path the
model sees use the MSYS drive-root POSIX form (/c/Users/..., /c/Program Files/...). The switch
is the `posixPaths` boolean on the `gitbash-shell` row Config; it is **on by default**
(since v0.10.0) and can be toggled any time on this plugin's "Git Bash path dialect" card in
**Settings → Plugins**. No preset or composition file is touched, and every mode —
standard/minimal/PTC/creation and user-authored presets — is covered.

Since v0.55.2 that "every" means **every tool that runs on this machine**. A tool-level gate runs before translation in `tools/execute`: only allow-listed tools get their path arguments translated, while tools that forward paths to another machine or container (WSL, SSH, remote and container plugins) receive them unchanged instead of being rewritten to `C:/Program Files/Git/...`. The built-in allow-list covers the official file and shell tools (`read`/`write`/`edit`/`read_image`/`glob`/`grep`/`present`/`bash`/`run_code`/`pwsh`) plus the `ops_*` and `gb_*` bridges; anything else passes through. Add names or `prefix*` wildcards (comma/space separated, e.g. `my_tool`, `team_*`) under **Local tools** on the settings card — Config key `localTools`, a string array, empty by default.

While it is on (Windows only), `posixPaths` gates all of the following:

- **Source-level rewrite**: during assembly (`system-prompt/assemble`) every Windows absolute
  path in the official prompt's sections, contexts, and variables is rewritten in place to the
  /c/... form — nothing is added or removed, and tool schemas stay untouched;
- **One-sentence directive**: a global directive via `systemPrompt.context` (order 126) — the
  shell is Git for Windows bash, paths use MSYS drive roots, and every tool that runs on this machine accepts that form; tools that forward paths elsewhere receive them unchanged
  directly — including the bash-native habits (`~`, `/tmp`, `/dev/null`, `/usr`), which resolve
  exactly as bash itself resolves them (v0.17.0, mirroring the Git Bash mount table);
  directly;
- **Argument translation**: on `tools/execute` the local tools' path arguments (`file_path` / `path` /
  `workdir`, plus present's nested `files[].path`) are translated from /c/... back to C:/... for
  the Node-backed file tools; a bash command's `command` field is left alone — that is Git Bash's
  native form; **bash virtual paths resolve through the Git Bash mount table (v0.17.0)**: /tmp is
  the user TEMP dir, /dev/null the Windows NUL device, ~ the home directory, and /usr /bin /etc
  live under the Git install root — the same physical locations bash itself reads and writes; an
  absolute glob pattern (/c/.../*.md) is split into `path` + a relative `pattern` (it used to
  silently match nothing);
  `path` / `workdir`) are translated from /c/... back to C:/... for the Node-backed file tools;
  a bash command's `command` field is left alone — that is Git Bash's native form;
- **Result round-trip**: path metadata in successful results (`path` of read/read_image/write/edit,
  `paths[]` of glob, `matches[].path` of grep) flows back in the MSYS form; file contents and
  error results are untouched;
- **Runtime fact**: `DSH_PATH_DIALECT=msys` is contributed to the official `dsh-shell-env`
  registry, so the model can verify the dialect at execution time (it follows the live switch).

With the switch off, dsh-native behavior returns: the directive text is empty (dropped at
assembly, so zero prompt noise), path arguments and result metadata are no longer rewritten, and
the file tools receive Windows paths. **Bash stays Git Bash either way** — the switch only
governs the cross-tool path dialect.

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

- Program-literal rewriting and the JavaScript TEMP prelude run only for the
  invoking session's actual TypeScript runtime. Python and unknown runtime source
  stays unchanged; ordinary tool path parameters are translated independently.
- Persistent-terminal shell adoption is generation-aware: dsh 0.2.3-alpha.3+
  gets `config.preferredShells: ['bash']` on the official
  `optional-terminal-panel` row (an existing non-bash first entry, an empty
  array, or a non-literal value is kept as the user's choice), while a profile
  without the panel row keeps the legacy `shellPath` path. Both preserve the
  row's other options and comments and use the same profile lock as Core's
  configuration editor; `autoTerminalShell: false` or a disabled panel makes
  it read-only.
- dsh-ops adoption atomically records original values in the profile-local
  `.gitbash-ops-ownership.json` before editing. Restoration survives a restart,
  changes only owned fields, and preserves pre-existing false and later user
  choices. Unjournalled false values left by older versions are deliberately
  left alone because their ownership cannot be determined.
- Companion ownership checks include hidden global and ancestor tools. Bash
  routing is emitted by its owned definition for native schemas and PTC SDKs;
  PTC program guidance uses a separate prompt section rather than schema copies.
