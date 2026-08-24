import { channelMessageFromPersonalObserver } from './channel-message-adapter.mjs'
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

  async processEvent(accountId, event) {
    const account = this.runtime.platformStore.getPersonalWechatAccount(accountId)
    if (!account || account.loginStatus !== 'online') return

    const binding = this.runtime.platformStore.getConversationAgentBinding(
      accountId,
      event.conversationId,
    )
    const policy = evaluateReplyPolicy({ account, event, conversationBinding: binding })

    if (policy.action !== 'reply') {
      this.logger.info('personal_wechat_message_skipped', {
        accountId,
        messageId: event.messageId,
        reason: policy.reason,
      })
      return { skipped: true, reason: policy.reason }
    }

    try {
      if (!(await this.ensureWechatReadyForReply(account))) {
        this.logger.info('personal_wechat_message_skipped', {
          accountId,
          messageId: event.messageId,
          reason: 'wechat_not_ready',
        })
        return { skipped: true, reason: 'wechat_not_ready' }
      }

      const channelMessage = channelMessageFromPersonalObserver(event, accountId)
      const agentRouter = this.runtime.agentRouter
      if (!agentRouter) throw new Error('AgentRouter 未初始化')

      const { response } = await agentRouter.handle(channelMessage)
      await this.executor.send(channelMessage, response)
      await this.runtime.platformStore.updatePersonalWechatAccount(accountId, {
        lastSeenAt: Date.now(),
      })
      return { replied: true }
    } catch (error) {
      if (error.code === 'agent_not_bound') {
        this.logger.info('personal_wechat_no_agent', { accountId, messageId: event.messageId })
        return { skipped: true, reason: 'agent_not_bound' }
      }
      this.logger.error('personal_wechat_message_failed', {
        accountId,
        messageId: event.messageId,
        error: error.message,
        code: error.code || null,
      })
      return { failed: true, error: error.message, code: error.code || null }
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
