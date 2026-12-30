import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { writeAlias } from './aliases.js'
import { APPEND_PROMPT_SEPARATOR } from './prompts.js'

/** What this invocation applies; appended prompts are already resolved text, in CLI order. */
export interface EnhancementRequest {
  readonly appendPrompts: readonly string[]
  readonly name?: string
  readonly provider?: string
  readonly model?: string
  readonly maxTokens?: number
  readonly effort?: string
}

/** Runs after official Agent setup and before its first step. Never owns the run loop. */
export function installEnhancements(ctx: Context, options: EnhancementRequest, sessionId?: string): void {
  let applied = false
  ctx.on('agent/created', ({ agent }): undefined => {
    if (applied || (sessionId !== undefined ? agent.session.id !== sessionId : agent.session.header.origin === 'subagent')) return
    applied = true
    const current = agent.model.current()
    const defaults = ctx.get('agentDefaultModel')?.currentSelection()
    const effort = options.effort === undefined ? defaults?.reasoningEffort : ReasoningEffortId(options.effort)
    // Official resume can inherit recorded effort. This plugin's CLI overrides
    // are invocation-scoped, so omission restores the configured default.
    if (options.provider !== undefined || options.model !== undefined || options.effort !== undefined
      || (defaults !== undefined && current?.reasoningEffort !== effort)) {
      const provider = options.provider ?? current?.provider
      const model = options.model ?? current?.model
      if (!provider || !model) throw new Error('Model overrides require a provider and model (flags or profile defaults)')
      agent.model.select({
        ...current, provider, model,
        reasoningEffort: effort,
      })
    }
    if (options.maxTokens !== undefined) agent.options.maxTokens = options.maxTokens
    // On resume, omitting a section leaves its committed instructions in force.
    // Empty text lets DSH retract a previous value once, without rewriting history.
    if (options.appendPrompts.length || sessionId !== undefined) {
      const prompt = agent.ctx.get('systemPrompt')
      if (!prompt && options.appendPrompts.length) throw new Error('--append-prompt requires the systemPrompt service')
      prompt?.section({ name: 'cmd-starter-append', order: 900, interpolate: false, text: options.appendPrompts.join(APPEND_PROMPT_SEPARATOR) })
    }
    if (options.name !== undefined) writeAlias(options.name, agent.session.id)
  })
}
