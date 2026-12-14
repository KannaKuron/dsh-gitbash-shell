// Current Core contract: register a provider and dispatch raw call batches.
// These helpers call the real host; they never replace ToolRuntime methods.
import { ToolRuntime } from '@deepseek-ai/dsh-tools'
import { listedTools } from '../src/tool-face.js'
import { SystemPrompt as Prompt } from '@deepseek-ai/dsh-system-prompt'

const registry = typeof ToolRuntime.prototype.getAll === 'function'
export const nativeExecutor = await import(registry ? '@deepseek-ai/dsh-tool-registry-native' : '@deepseek-ai/dsh-tool-executor-native')
export const ptcExecutor = await import(registry ? '@deepseek-ai/dsh-tool-registry-ptc' : '@deepseek-ai/dsh-tool-executor-ptc')

// Newer SystemPrompt needs the real projection registry. Keep it scoped to
// the fixture so disposing the parent cleans up all three providers together.
export async function SystemPrompt(ctx) {
  if (Prompt.inject?.includes('sessionProjections')) {
    const { SessionDataService } = await import('@deepseek-ai/dsh-session-data')
    const { SessionProjectionRegistry } = await import('@deepseek-ai/dsh-session-projection')
    await ctx.plugin(SessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
  }
  await ctx.plugin(Prompt)
  if (!ctx.get('systemPrompt')) throw Error('SystemPrompt fixture did not activate')
}
export async function executeTool(tools, { name, callId, arguments: args, ...input }) {
  const batch = await tools.execute({ ...input, calls: [{
    type: 'tool_use', id: callId, name, arguments: JSON.stringify(args),
  }] })
  return batch.results[0].result
}
export function sdkSchemas(tools, scope) {
  return listedTools(tools, scope).map(tool => ({ name: tool.name, output: tool.output.schema }))
}

export async function captureContext(tools, agent) {
  const { ToolStep } = await import('@deepseek-ai/dsh-tools/pipeline')
  const context = { agent, scope: agent }
  if (ToolStep) context.toolStep = ToolStep.capture(tools, agent)
  else context.toolSet = await tools.resolve({ agent, signal: new AbortController().signal })
  return context
}

export function bashAdvice(prompt) {
  return [prompt.tools.find(tool => tool.name === 'bash')?.description,
    ...prompt.contexts.filter(row => row.name === 'gitbash-shell:step-routing').map(row => row.text)].join('\n')
}
