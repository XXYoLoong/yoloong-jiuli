import { IdentityResolver } from '../../core/identity/identity-resolver.mjs'
import { SessionRouter } from '../../core/session/session-router.mjs'
import { AppError } from '../../shared/validation.mjs'
import {
  channelResponseFromAgentResult,
  legacyChannelFromType,
  normalizeChannelMessage,
} from '../../platform/message/channel-message.mjs'
import { AgentBindingResolver } from './agent-binding.mjs'

/**
 * Routes ChannelMessage to AgentRuntime.
 * Binding priority:
 *   explicit agentId → Conversation Binding → Account Binding → System Default
 */
export class AgentRouter {
  constructor({ store, runtime, logger = console }) {
    this.store = store
    this.runtime = runtime
    this.logger = logger
    this.agentBinding = new AgentBindingResolver({ store })
    this.identity = new IdentityResolver({ store })
    this.sessions = new SessionRouter({ store })
  }

  /**
   * @param {import('../../platform/message/channel-message.mjs').ChannelMessage} channelMessage
   * @param {{ agentId?: string | null }} [options]
   */
  async handle(channelMessage, options = {}) {
    const message = normalizeChannelMessage(channelMessage)
    const agent = this.resolveAgent(message, options)
    if (!agent) {
      throw new AppError('未绑定可用 Agent', 400, 'agent_not_bound')
    }

    const channel = legacyChannelFromType(message.channelType)
    const identity = await this.identity.resolve({
      channel,
      accountId: message.accountId,
      channelUserId: message.senderId,
      nickname: message.senderName,
    })
    const sessionChannelUserId = message.channelType === 'wechat_personal'
      && message.conversationType === 'group'
      ? `group:${message.conversationId}`
      : message.senderId
    const session = await this.sessions.resolve({
      channel,
      accountId: message.accountId,
      channelUserId: sessionChannelUserId,
      userId: identity.userId,
      agentId: agent.agentId,
    })

    this.logger.info('agent_router_dispatch', {
      channelType: message.channelType,
      accountId: message.accountId,
      conversationId: message.conversationId,
      agentId: agent.agentId,
      messageId: message.id,
    })

    const runResult = await this.runtime.run(agent.agentId, message, { agent, session, identity })

    await this.store.appendSessionMessage(session.sessionId)
    await this.store.appendMessageLog({
      sessionId: session.sessionId,
      channel,
      accountId: message.accountId,
      channelUserId: sessionChannelUserId,
      userId: identity.userId,
      agentId: agent.agentId,
      role: 'user',
      content: message.text,
      conversationType: message.conversationType,
    })
    await this.store.appendMessageLog({
      sessionId: session.sessionId,
      channel,
      accountId: message.accountId,
      channelUserId: sessionChannelUserId,
      userId: identity.userId,
      agentId: agent.agentId,
      role: 'assistant',
      content: runResult.content,
      model: runResult.model,
      conversationType: message.conversationType,
    })

    const reply = {
      type: 'channel.reply',
      id: `reply_${message.id}`,
      correlationId: message.id,
      agent: agent.agentId,
      channel,
      conversation: {
        id: message.conversationId,
        name: message.senderName || message.conversationId,
        type: message.conversationType,
      },
      action: 'reply',
      content: { type: 'text', text: runResult.content },
      model: runResult.model,
      createdAt: Date.now(),
      metadata: {
        sessionId: session.sessionId,
        userId: identity.userId,
        webSearchUsed: runResult.webSearchUsed,
      },
    }

    const response = channelResponseFromAgentResult(message, {
      reply,
      session,
      agent,
      identity,
    })

    return {
      response,
      reply,
      session,
      agent,
      identity,
    }
  }

  resolveAgent(channelMessage, options = {}) {
    if (options.agentId) {
      const agent = this.store.getAgent(options.agentId)
      if (agent?.enabled) return agent
    }

    const conversationBinding = this.store.getConversationAgentBinding(
      channelMessage.accountId,
      channelMessage.conversationId,
    )
    if (conversationBinding?.agentId) {
      if (conversationBinding.agentId === 'disabled') return null
      const agent = this.store.getAgent(conversationBinding.agentId)
      if (agent?.enabled) return agent
    }

    if (channelMessage.channelType === 'wechat_personal') {
      const personal = this.store.getPersonalWechatAccount(channelMessage.accountId)
      if (personal?.agentId) {
        const agent = this.store.getAgent(personal.agentId)
        if (agent?.enabled) return agent
      }
      return this.store.getDefaultAgent()
    }

    return this.agentBinding.resolve(channelMessage.accountId)
  }
}
