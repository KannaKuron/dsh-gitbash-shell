import { ERROR_CONTENT_TOOLS, PATH_DIALECT_DESCRIPTION, PATH_DIALECT_KEY, PATH_DIALECT_VALUE,
  POSIX_DIRECTIVE_TEXT, POSIX_DIRECTIVE_TEXT_STRICT, buildTranslateEnv as defaultEnv, programLanguageFor,
  isRemoteExecution, rewriteErrorContent, rewriteFailureMessage, rewriteResultPaths, translateDispatch, windowsToMsys } from './path-dialect.js'
import { debugLog, problemLog } from './log.js'
const TAG = '[gitbash-shell]'

/**
 * Is this agent a DELEGATED one — a subagent, a team member, or a nested child
 * of either? The canonical in-tree signal is the session header pair dsh's own
 * workspace-changes plugin uses
 * (`packages/deliverables/workspace-changes/src/index.ts:59-60`), stamped when
 * the subagent driver creates a child
 * (`packages/subagent/subagent/src/child-agent.ts:139-155`):
 * `origin === 'subagent'` or a non-zero `delegationDepth`.
 *
 * Unknown shapes read as NOT delegated: applying the dialect is the helpful
 * direction, and a diagnostic assembly without an agent must keep it.
 * @param {object|undefined} agent - the assembling/executing agent, when known.
 * @returns {boolean} true only when the agent is provably delegated.
 */
export function isDelegatedAgent(agent) {
  try {
    const header = agent && agent.session ? agent.session.header : undefined
    if (header === null || typeof header !== 'object') return false
    if (header.origin === 'subagent') return true
    return typeof header.delegationDepth === 'number' && header.delegationDepth > 0
  } catch {
    return false
  }
}

/**
 * Does the Git Bash dialect apply to THIS agent (v0.27.0)? The row switch
 * `subagentDialect` (default ON) decides whether delegated agents — subagents,
 * team members, nested children — participate in the dialect at all; the main
 * agent always does. A closed function so every consumer (prompt assembly,
 * dispatch translation, result echo, failure text, the shell-env fact) answers
 * the same way.
 *
 * Note the honest bound: dsh has exactly ONE shell provider per process, so
 * the executor binary stays Git Bash for every agent; this gate governs the
 * dialect/translation layers that this plugin owns.
 * @param {object} dialect - the live dialect switches.
 * @param {object|undefined} agent - the agent that owns this assembly/execution.
 * @returns {boolean} true when the dialect applies to this agent.
 */
export function dialectApplies(dialect, agent) {
  if (!dialect || dialect.subagentDialect !== false) return true
  return !isDelegatedAgent(agent)
}

export function mountDialect(ctx, { liveSettings, readConfiguredBashPath, buildTranslateEnv = defaultEnv, platform = process.platform }) {
  if (platform !== 'win32') return
  // ── official shell-env fact: DSH_PATH_DIALECT (Windows only, gated; v0.11.0) ──
  // dsh-shell-env owns the model-visible $DSH_* facts (host-plane service;
  // the web composition injects it and publishes DSH_WEB_URL beside the
  // built-ins), and the bash tool's schema points the model straight at them
  // ("inspect them when needed"). While posixPaths is on, every shell call
  // therefore also carries a runtime-verifiable dialect declaration: the
  // prompt rewrite states the dialect once at the source, the environment
  // answers on demand. The resolver reads the live switch per execution, so
  // toggling the setting empties the variable without re-registration; the
  // disposer rides the plugin fiber. ctx.inject keeps the wiring independent
  // of row activation order and a silent no-op where the registry is absent.
  try {
    ctx.inject(['shellEnv'], (envCtx) => {
      try {
        const shellEnv = envCtx && envCtx.shellEnv
        if (!shellEnv || typeof shellEnv.register !== 'function') return
        const unregister = shellEnv.register({
          name: 'gitbash-shell',
          // The registry accepts DSH_* FACTS ONLY (a non-DSH key makes the
          // whole contribution throw — learned in v0.21.0, see CHANGELOG):
          // git line endings and anything else non-DSH_* ride the executor's
          // own env layer (src/shell.js), not this registry.
          variables: { [PATH_DIALECT_KEY]: { description: PATH_DIALECT_DESCRIPTION } },
          resolve(execution) {
            try {
              const dialect = liveSettings.dialect()
              if (dialect.posixPaths !== true) return {}
              // The environment fact is per execution, so a delegated agent
              // the user excluded sees no DSH_PATH_DIALECT at all.
              if (!dialectApplies(dialect, execution && execution.agent)) return {}
              return { [PATH_DIALECT_KEY]: PATH_DIALECT_VALUE }
            } catch {
              return {}
            }
          },
        })
        envCtx.effect(() => unregister, 'dsh-gitbash-shell: shellEnv path-dialect fact')
        debugLog(`${TAG} shellEnv fact registered: ${PATH_DIALECT_KEY} (gated by the posixPaths setting)`)
      } catch (error) {
        problemLog(`${TAG} shellEnv fact registration failed: ${error?.message ?? error}`)
      }
    })
  } catch (error) {
    problemLog(`${TAG} shellEnv wiring failed: ${error?.message ?? error}`)
  }

  // ── prompt-assembly path dialect (Windows only, gated; v0.10.0) ────────
  // While posixPaths is on, EVERY Windows absolute path the model would
  // see — section text, context text, and prompt variables — is rewritten
  // IN PLACE to the MSYS drive-root form. Nothing is added or removed: the
  // official prompt keeps its exact shape and only the path examples
  // change dialect, so the model meets a /c/ world at the source instead
  // of being asked to translate Windows forms it sees. Our own directive
  // context is skipped (self-reference), and tool schemas stay untouched
  // (they carry no drive-letter examples today, and blind string rewriting
  // could corrupt pattern/default fields).
  try {
    ctx.on('system-prompt/assemble', (assembly, assembleContext, next) => {
      try {
        /* v0.27.0: the main agent always participates; a DELEGATED agent
           (subagent / team member / nested child) only while the
           `subagentDialect` switch is on. Turning it off leaves the official
           prompt text untouched for those agents — no source replacement and
           no run_code hint — so they meet the shell they were composed for. */
        const dialect = liveSettings.dialect()
        const applies = dialectApplies(dialect, assembleContext && assembleContext.agent)
        // Path spelling only. refreshContext reruns context providers, so
        // program advice belongs to the per-agent program-routing section.
        if (applies && dialect.posixPaths === true && assembly && typeof assembly === 'object') {
          for (const section of Array.isArray(assembly.sections) ? assembly.sections : []) {
            if (section && typeof section.text === 'string') section.text = windowsToMsys(section.text)
          }
          for (const assembled of Array.isArray(assembly.contexts) ? assembly.contexts : []) {
            if (!assembled || assembled.name === 'gitbash-shell:posix-paths') continue
            if (typeof assembled.text === 'string') assembled.text = windowsToMsys(assembled.text)
          }
          const variables = assembly.variables
          if (variables && typeof variables === 'object') {
            for (const key of Object.keys(variables)) {
              if (typeof variables[key] === 'string') variables[key] = windowsToMsys(variables[key])
            }
          }
        }
      } catch { /* never block assembly */ }
      return next()
    })
    debugLog(TAG + ' prompt-assembly path dialect active (gated by the posixPaths setting)')
  } catch (error) {
    problemLog(TAG + ' system-prompt/assemble wiring failed: ' + (error?.message ?? error))
  }

  // ── MSYS path translation on every tool dispatch (Windows only) ─────────
  // Covers every preset and mode: the wrapper sits on the global
  // tools/execute waterfall, through which model-direct calls, PTC run_code
  // sub-dispatches, and dynamic-tool calls all pass. It carries BOTH dialect
  // faces of one call — the path-bearing ARGUMENTS on the way in, and the
  // path-bearing RESULT metadata on the way out.
  //
  // The result face rides HERE, not tools/post-execute (v0.23.0, issue #2).
  // The registry rejects a post-execute decision that replaces `value` while
  // any listener on that waterfall replaced `content` —
  // "tools/post-execute accept decision cannot replace both value and content",
  // raised after the waterfall settles and outside every listener try/catch,
  // so the call ended as an isError and the model lost the result. An
  // around-dispatch wrapper may author the result instead: the registry re-runs
  // the owning output contract on what we return (normalizeDispatchResult ->
  // createSuccessResult -> render), so the content the model reads is rendered
  // FROM the dialect value handed back, and this plugin never projects a
  // `value` on a decision at all — the collision cannot happen. An unchanged
  // value returns the ORIGINAL result object, so the registry re-renders
  // nothing. Only a SUCCESSFUL result is touched; failures keep their value
  // (and their dialect rides the post-execute listener below).
  try {
    ctx.on('tools/execute', (exec, next) => {
      if (isRemoteExecution(exec)) return next()
      let echo = false
      let echoEnv = null
      try {
        // Read the LIVE row Config (v0.25.1, issue #8). A snapshot taken at
        // apply() time can still carry defaults before volatile updates land,
        // so this wrapper translated NOTHING while the directive and the
        // shell env kept working: `/c/...` reached the file tools untranslated,
        // `~` was never expanded, `glob.path` and `bash.workdir` went through
        // raw, and an in-workspace `/c/...` write fell outside the sandbox.
        // One stale read site, five symptoms.
        const dialect = liveSettings.dialect()
        // v0.27.0: a delegated agent the user excluded keeps the official
        // semantics for BOTH faces of its calls — arguments go through
        // untouched and the result metadata is not echoed back in MSYS form.
        if (dialect.posixPaths && dialectApplies(dialect, exec && exec.agent)) {
          echo = true
          const env = dialect.virtualMounts ? buildTranslateEnv(readConfiguredBashPath()) : null
          echoEnv = env
          if (exec && exec.arguments && typeof exec.arguments === 'object') {
            const translated = translateDispatch(exec, dialect, env, programLanguageFor(ctx, exec?.agent))
            if (translated !== exec.arguments) exec.arguments = translated
          }
        }
      } catch { /* never block a call on translation */ }
      if (!echo) return next()
      return next().then((result) => {
        try {
          if (!result || typeof result !== 'object' || result.isError !== false) return result
          if (!result.value || typeof result.value !== 'object') return result
          const value = rewriteResultPaths(exec && exec.name, result.value, echoEnv)
          return value === result.value ? result : { ...result, value }
        } catch { return result }
      })
    })
    debugLog(TAG + ' MSYS path translation active on tool dispatch (arguments and result metadata)')
  } catch (error) {
    problemLog(TAG + ' tools/execute wiring failed: ' + (error?.message ?? error))
  }

  // ── failure dialect on tools/post-execute (Windows only, gated; v0.17.1) ─
  // A FAILURE has two faces: `content` (the text the model reads on the failed
  // call, and what the UI card shows) and `error.message` (what the PTC bridge
  // hands a running program as its caught ToolCallError, while the durable
  // record keeps the structured identity). Rewriting only the content left a
  // program that printed a caught error holding the Windows form while every
  // other face said MSYS (v0.22.0).
  //
  // This listener projects CONTENT ONLY, and that is deliberate (v0.23.0,
  // issue #2): a decision carrying both `content` and `value` makes the
  // registry throw, and a replacement value is illegal on a failed result
  // anyway. The SUCCESS face therefore lives on the tools/execute wrapper
  // above, and this listener can never collide with any other plugin.
  //
  // error.message is rewritten IN PLACE on the result the waterfall was handed:
  // the registry keeps `result.error` by reference until the final
  // materialization, so this write reaches the PTC bridge and the record.
  // A post-execute `block` decision would rebuild the error as a bare message
  // and drop its structured identity — never do that.
  try {
    ctx.on('tools/post-execute', (exec, result, next) => {
      if (isRemoteExecution(exec)) return next()
      let contentPatch
      try {
        const dialect = liveSettings.dialect()
        // Same agent gate as the dispatch wrapper: one call, one dialect.
        // RETURN the downstream promise: a waterfall listener that swallows
        // it would hand the caller `undefined` instead of the decision.
        if (!dialectApplies(dialect, exec && exec.agent)) return next()
        if (dialect.posixPaths && dialect.errorDialect && exec && result && typeof result === 'object'
          && result.isError === true && Array.isArray(result.content)) {
          const env = dialect.virtualMounts ? buildTranslateEnv(readConfiguredBashPath()) : null
          if (exec.name === 'run_code') {
            // paths only — the /dev/null hint is for file tools
            const content = rewriteErrorContent(result.content, { nulHint: false, env })
            if (content !== result.content) contentPatch = content
            rewriteFailureMessage(result, env)
          } else if (ERROR_CONTENT_TOOLS.has(exec.name)) {
            const content = rewriteErrorContent(result.content, { env })
            if (content !== result.content) contentPatch = content
            rewriteFailureMessage(result, env)
          }
        }
      } catch { /* never block a result */ }
      const chain = next()
      if (contentPatch === undefined) return chain
      return chain.then((decision) => {
        try {
          if (decision && decision.kind === 'accept') return { ...decision, content: contentPatch }
        } catch { /* keep the downstream decision */ }
        return decision
      })
    })
    debugLog(TAG + ' failure dialect active on tools/post-execute (content + error.message)')
  } catch (error) {
    problemLog(TAG + ' tools/post-execute wiring failed: ' + (error?.message ?? error))
  }

  // ── Unified POSIX path directive (Windows Git Bash, EVERY session) ─────
  // ONE path style for every tool: MSYS drive roots (/c/Users/...). Bash
  // digests them natively; the file tools receive the drive-letter form
  // through the translation wrapper above, so the model never has to switch
  // dialects. The directive also pins the rewrite rules that neutralize the
  // Windows-form facts the harness injects elsewhere (backslash cwd strings,
  // tool results printing drive-letter paths). Same channel as dsh-agent-lang;
  // order 126 sits after the official CONTEXT_ORDERS 110/115/120 and beside
  // the 125 free slot. Non-Windows mounts inject nothing.
  try {
    ctx.inject(['systemPrompt'], (pctx) => {
      try {
        pctx.effect(() => pctx.systemPrompt.context({
          name: 'gitbash-shell:posix-paths',
          order: 126,
          text: (assembleContext) => {
            try {
              const dialect = liveSettings.dialect()
              if (dialect.posixPaths !== true) return ''
              // A delegated agent whose dialect the user turned off meets the
              // official shell semantics: no directive, the same way no
              // translation happens for its calls.
              if (!dialectApplies(dialect, assembleContext && assembleContext.agent)) return ''
              return dialect.virtualMounts === false ? POSIX_DIRECTIVE_TEXT_STRICT : POSIX_DIRECTIVE_TEXT
            } catch {
              return ''
            }
          },
        }), 'dsh-gitbash-shell: posix-path context')
        debugLog(TAG + ' unified POSIX-path directive context active (win32, gated by the posixPaths setting)')
      } catch (error) {
        problemLog(TAG + ' context registration failed: ' + (error?.message ?? error))
      }
    })
  } catch (error) {
    problemLog(TAG + ' systemPrompt inject wiring failed: ' + (error?.message ?? error))
  }
}
