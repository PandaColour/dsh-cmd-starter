import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type { ExtraOptions } from './options.js'
import { writeAlias } from './aliases.js'

/** Runs after official Agent setup and before its first step. Never owns the run loop. */
export function installEnhancements(ctx: Context, options: ExtraOptions, sessionId?: string): void {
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
    if (options.appendPrompts.length) {
      const prompt = agent.ctx.get('systemPrompt')
      if (!prompt) throw new Error('--append-prompt requires the systemPrompt service')
      prompt.section({ name: 'cmd-starter-append', order: 900, interpolate: false, text: options.appendPrompts.join('\n\n') })
    }
    if (options.name !== undefined) writeAlias(options.name, agent.session.id)
  })
}
