import { buildPersonaPrompt } from '../../identity/persona.mjs'
import { buildAgentSystemPrompt } from '../agents/prompt-builder.mjs'
import { sanitizeAgentReply } from '../../safety/policy.mjs'
import { normalizeChannelMessage } from '../../platform/message/channel-message.mjs'
import { buildUserContext } from '../context/user-context.mjs'
import { executeToolCall, parseToolCallsFromContent, stripToolBlocks } from '../tools/tool-executors.mjs'

/**
 * Unified Agent execution kernel. All agents share this runtime.
 */
export class AgentRuntime {
  constructor({ modelGateway, memory, store = null, toolRegistry = null }) {
    this.modelGateway = modelGateway
    this.memory = memory
    this.store = store
    this.toolRegistry = toolRegistry
  }

  /**
   * @param {string | null} agentId
   * @param {import('../../platform/message/channel-message.mjs').ChannelMessage} channelMessage
   * @param {{ agent?: object, session?: object, identity?: object }} [context]
   */
  async run(agentId, channelMessage, context = {}) {
    const message = normalizeChannelMessage(channelMessage)
    const agent = context.agent
      || (agentId && this.store?.getAgent?.(agentId))
      || this.store?.getDefaultAgent?.()
      || null
    const systemPrompt = this.buildSystemPrompt(agent)
    const userInput = buildUserContext(message, context)
    const sessionId = context.session?.sessionId
    const maxSteps = Math.max(1, Math.min(agent?.maxAgentSteps ?? 1, 12))

    const conversation = [
      ...this.memory.historyFor(message, sessionId),
      { role: 'user', content: userInput },
    ]

    let webSearchUsed = false
    let finalContent = ''
    let model = agent?.defaultModel

    for (let step = 0; step < maxSteps; step += 1) {
      const result = await this.modelGateway.generate({
        systemPrompt,
        messages: conversation,
        model: agent?.defaultModel,
        maxTokens: agent?.maxTokens,
      })
      model = result.model || model
      webSearchUsed = webSearchUsed || Boolean(result.webSearchUsed)

      const toolCalls = parseToolCallsFromContent(result.content)
      if (toolCalls.length === 0 || step === maxSteps - 1) {
        finalContent = sanitizeAgentReply(stripToolBlocks(result.content) || result.content)
        break
      }

      conversation.push({ role: 'assistant', content: result.content })
      for (const call of toolCalls) {
        const allowed = this.toolRegistry?.resolveForAgent?.(agent?.agentId) || []
        const enabled = allowed.length === 0 || allowed.some((tool) => tool.toolId === call.toolId)
        const toolResult = enabled
          ? await executeToolCall(call.toolId, call.args, { memory: this.memory, message, context })
          : { ok: false, error: 'tool_not_allowed' }
        conversation.push({
          role: 'user',
          content: `[tool_result:${call.toolId}] ${JSON.stringify(toolResult)}`,
        })
      }
    }

    await this.memory.remember(message, context, userInput, finalContent)

    return {
      content: finalContent,
      model,
      agent,
      webSearchUsed,
      steps: conversation.length,
    }
  }

  buildSystemPrompt(agent) {
    const base = buildAgentSystemPrompt(agent) || buildPersonaPrompt()
    const tools = this.toolRegistry?.resolveForAgent?.(agent?.agentId) || []
    if (tools.length === 0) return base
    const toolLines = tools.map((tool) => `- ${tool.toolId}: ${tool.description || tool.name}`).join('\n')
    return `${base}\n\n可用工具（需要时输出 \`\`\`tool\\n{"tool":"tool.id","args":{...}}\\n\`\`\` ）：\n${toolLines}`
  }
}
