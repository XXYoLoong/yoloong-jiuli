import { channelMessageFromPersonalObserverBatch } from './channel-message-adapter.mjs'
import { evaluateReplyPolicy } from './reply-policy.mjs'

/**
 * Processes PersonalWeChat observer events through AgentRouter and Executor.
 */
export class PersonalWechatWorkerManager {
  constructor({ runtime, executor, logger = console }) {
    this.runtime = runtime
    this.executor = executor
    this.logger = logger
    this.queues = new Map()
  }

  async handleObserverEvent(accountId, event) {
    const key = `${accountId}:${event.conversationId || event.senderId || 'default'}`
    const previous = this.queues.get(key) || Promise.resolve()
    const next = previous
      .catch(() => {})
      .then(() => this.processEvent(accountId, event))
    this.queues.set(key, next)
    try {
      return await next
    } finally {
      if (this.queues.get(key) === next) this.queues.delete(key)
    }
  }

  async handleObserverEvents(accountId, events) {
    const ordered = Array.isArray(events) ? events.filter(Boolean) : []
    if (ordered.length === 0) {
      return { processedMessageIds: [], transientMessageIds: [], results: [] }
    }

    const batches = []
    const byConversation = new Map()
    for (const event of ordered) {
      const conversationId = event.conversationId || event.senderId || 'default'
      const key = `${accountId}:${conversationId}`
      let batch = byConversation.get(key)
      if (!batch) {
        batch = { key, events: [] }
        byConversation.set(key, batch)
        batches.push(batch)
      }
      batch.events.push(event)
    }

    const results = []
    for (const batch of batches) {
      results.push(await this.enqueueBatch(accountId, batch.key, batch.events))
    }
    return {
      results,
      processedMessageIds: results.flatMap((result) => result.processedMessageIds || []),
      transientMessageIds: results.flatMap((result) => result.transientMessageIds || []),
    }
  }

  async enqueueBatch(accountId, key, events) {
    const previous = this.queues.get(key) || Promise.resolve()
    const next = previous
      .catch(() => {})
      .then(() => this.processBatch(accountId, events))
    this.queues.set(key, next)
    try {
      return await next
    } finally {
      if (this.queues.get(key) === next) this.queues.delete(key)
    }
  }

  async processEvent(accountId, event) {
    return this.processBatch(accountId, [event])
  }

  async processBatch(accountId, events) {
    const ordered = Array.isArray(events) ? events.filter(Boolean) : []
    const messageIds = ordered.map((event) => event.messageId).filter(Boolean)
    if (ordered.length === 0) {
      return { skipped: true, reason: 'empty_batch', processedMessageIds: [] }
    }
    const account = this.runtime.platformStore.getPersonalWechatAccount(accountId)
    if (!account || account.loginStatus !== 'online') {
      return {
        skipped: true,
        reason: 'account_not_online',
        processedMessageIds: [],
        transientMessageIds: messageIds,
      }
    }

    const conversationId = ordered[0].conversationId
    const binding = this.runtime.platformStore.getConversationAgentBinding(
      accountId,
      conversationId,
    )
    const decisions = ordered.map((event) => ({
      event,
      policy: evaluateReplyPolicy({ account, event, conversationBinding: binding }),
    }))
    const replyable = decisions.filter(({ policy }) => policy.action === 'reply')

    if (replyable.length === 0) {
      for (const { event, policy } of decisions) this.logger.info('personal_wechat_message_skipped', {
        accountId,
        messageId: event.messageId,
        reason: policy.reason,
      })
      return {
        skipped: true,
        reason: decisions.at(-1).policy.reason,
        processedMessageIds: messageIds,
        transientMessageIds: [],
      }
    }

    try {
      if (!(await this.ensureWechatReadyForReply(account))) {
        this.logger.info('personal_wechat_batch_deferred', {
          accountId,
          conversationId,
          messageIds,
          reason: 'wechat_not_ready',
        })
        return {
          skipped: true,
          reason: 'wechat_not_ready',
          processedMessageIds: [],
          transientMessageIds: messageIds,
        }
      }

      const trigger = replyable.at(-1).event
      const channelMessage = channelMessageFromPersonalObserverBatch(ordered, accountId, trigger)
      const agentRouter = this.runtime.agentRouter
      if (!agentRouter) throw new Error('AgentRouter 未初始化')

      const { response } = await agentRouter.handle(channelMessage)
      await this.executor.send(channelMessage, response)
      await this.runtime.platformStore.updatePersonalWechatAccount(accountId, {
        lastSeenAt: Date.now(),
      })
      return {
        replied: true,
        batchSize: ordered.length,
        processedMessageIds: messageIds,
        transientMessageIds: [],
      }
    } catch (error) {
      if (error.code === 'agent_not_bound') {
        this.logger.info('personal_wechat_no_agent', { accountId, messageIds })
        return {
          skipped: true,
          reason: 'agent_not_bound',
          processedMessageIds: messageIds,
          transientMessageIds: [],
        }
      }
      if (error.code === 'delivery_unverified') {
        this.logger.error('personal_wechat_delivery_unverified', {
          accountId,
          conversationId,
          messageIds,
        })
        return {
          failed: true,
          error: error.message,
          code: error.code,
          processedMessageIds: messageIds,
          transientMessageIds: [],
        }
      }
      this.logger.error('personal_wechat_batch_failed', {
        accountId,
        conversationId,
        messageIds,
        error: error.message,
        code: error.code || null,
      })
      return {
        failed: true,
        error: error.message,
        code: error.code || null,
        processedMessageIds: [],
        transientMessageIds: messageIds,
      }
    }
  }

  async ensureWechatReadyForReply(account) {
    const service = this.runtime.personalWechat
    if (!service?.isWechatUiReadyForAccount) return true
    if (await service.isV2RuntimeReadyForReply?.(account)) return true
    service.wechatReadyCache?.delete?.(account.id)
    const deadline = Date.now() + 45_000
    while (Date.now() < deadline) {
      if (await service.isWechatUiReadyForAccount(account)) return true
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
    if (!service.resumeLoginSession) return false
    try {
      await service.resumeLoginSession(account.id)
    } catch (error) {
      this.logger.warn('personal_wechat_revive_before_reply_failed', {
        accountId: account.id,
        error: error.message,
      })
    }
    const retryDeadline = Date.now() + 25_000
    while (Date.now() < retryDeadline) {
      if (await service.isWechatUiReadyForAccount(account)) return true
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
    return false
  }
}
