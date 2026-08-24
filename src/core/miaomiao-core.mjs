import { randomUUID } from 'node:crypto'
import { buildPersonaPrompt, MIAOMIAO_IDENTITY } from '../identity/persona.mjs'
import { validateChannelMessage } from '../safety/policy.mjs'
import { legacyChannelFromType, normalizeChannelMessage } from '../platform/message/channel-message.mjs'
import { AgentRuntime } from '../agent-center/runtime/agent-runtime.mjs'

function legacyChannelMessageToV3(message) {
  validateChannelMessage(message)
  const channelType = message.channel === 'web' ? 'web' : 'wechat_clawbot'
  const conversationId = message.conversation?.id || message.conversation?.name || 'unknown'
  const senderId = message.sender?.id || message.sender?.name || conversationId
  return normalizeChannelMessage({
    id: message.id,
    channelType,
    accountId: message.metadata?.accountId || 'legacy',
    conversationType: message.conversation?.type || 'private',
    conversationId,
    senderId,
    senderName: message.sender?.name,
    text: message.content.text,
    timestamp: message.occurredAt || Date.now(),
  })
}

/**
 * @deprecated Prefer AgentRuntime via AgentRouter. Kept for legacy ChannelRouter/tests.
 */
export class MiaoMiaoCore {
  constructor({ modelGateway, memory, agentRuntime = null, store = null }) {
    this.runtime = agentRuntime || new AgentRuntime({ modelGateway, memory, store })
    this.identity = MIAOMIAO_IDENTITY
  }

  async respond(channelMessage, context = {}) {
    const v3Message = legacyChannelMessageToV3(channelMessage)
    const runResult = await this.runtime.run(context.agent?.agentId || null, v3Message, context)
    const channel = legacyChannelFromType(v3Message.channelType)
    return {
      type: 'channel.reply',
      id: `reply_${randomUUID()}`,
      correlationId: channelMessage.id,
      agent: runResult.agent?.agentId || this.identity.id,
      channel,
      conversation: { ...channelMessage.conversation },
      action: 'reply',
      content: { type: 'text', text: runResult.content },
      model: runResult.model,
      createdAt: Date.now(),
      metadata: {
        sessionId: channelMessage.metadata?.sessionId || null,
        userId: channelMessage.metadata?.userId || null,
        webSearchUsed: runResult.webSearchUsed,
      },
    }
  }
}
