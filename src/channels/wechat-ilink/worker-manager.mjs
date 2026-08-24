import { ILinkClient } from './ilink-client.mjs'
import {
  channelMessageFromClawbotInbound,
  clawbotSendParamsFromChannelResponse,
} from './channel-message-adapter.mjs'

export class WechatWorkerManager {
  constructor({ runtime, accountService, logger }) {
    this.runtime = runtime
    this.accountService = accountService
    this.logger = logger
    this.workers = new Map()
    this.queues = new Map()
    this.running = false
  }

  createILinkClient(baseUrl) {
    if (typeof this.runtime.ilinkClientFactory === 'function') {
      return this.runtime.ilinkClientFactory(baseUrl)
    }
    return new ILinkClient({ baseUrl, logger: this.logger })
  }

  start() {
    if (this.running) return
    this.running = true
    for (const account of this.runtime.platformStore.listAccounts('wechat')) {
      if (account.status === 'connected') this.ensureWorker(account.accountId)
    }
  }

  stop() {
    this.running = false
    for (const worker of this.workers.values()) worker.stop = true
    this.workers.clear()
  }

  stopWorker(accountId) {
    const worker = this.workers.get(accountId)
    if (worker) worker.stop = true
    this.workers.delete(accountId)
  }

  ensureWorker(accountId) {
    if (this.workers.has(accountId)) return
    const worker = { stop: false }
    this.workers.set(accountId, worker)
    this.loopAccount(accountId, worker).catch((error) => {
      this.logger.error('wechat_worker_crashed', { accountId, error: error.message })
      this.workers.delete(accountId)
    })
  }

  async loopAccount(accountId, worker) {
    while (!worker.stop && this.running) {
      try {
        await this.pollOnce(accountId)
      } catch (error) {
        if (error.code === 'ilink_session_expired') {
          await this.runtime.platformStore.updateAccount(accountId, { status: 'error' })
          worker.stop = true
          break
        }
        this.logger.warn('wechat_poll_failed', { accountId, error: error.message })
        await sleep(2000)
      }
    }
    this.workers.delete(accountId)
  }

  async pollOnce(accountId) {
    const credentials = this.accountService.getCredentials(accountId)
    if (!credentials) return
    const client = this.createILinkClient(credentials.baseUrl)
    const cursor = this.runtime.platformStore.getCursor(accountId)
    const result = await client.getUpdates(credentials, cursor)
    if (result.cursor) await this.runtime.platformStore.setCursor(accountId, result.cursor)
    await this.runtime.platformStore.updateAccount(accountId, { lastSyncAt: Date.now() })

    for (const rawMsg of result.messages) {
      const parsed = ILinkClient.parseInboundMessage(rawMsg)
      if (!parsed.messageId || !parsed.userId || !parsed.text) continue
      if (this.runtime.platformStore.hasProcessed(parsed.messageId)) continue
      await this.runtime.platformStore.markProcessed(parsed.messageId, accountId)
      await this.runtime.platformStore.setContextToken(accountId, parsed.userId, parsed.contextToken)
      await this.enqueue(accountId, {
        ...parsed,
        accountId,
        metadata: { contextToken: parsed.contextToken, accountId },
      })
    }
    await sleep(Math.min(result.timeoutMs || 1000, 1000))
  }

  async enqueue(accountId, inbound) {
    const key = `${accountId}:${inbound.conversationId}`
    const previous = this.queues.get(key) || Promise.resolve()
    const next = previous
      .catch(() => {})
      .then(() => this.handleInbound(accountId, inbound))
    this.queues.set(key, next)
    return next
  }

  async handleInbound(accountId, inbound) {
    try {
      const allowed = this.runtime.platformStore.listAllowedUsers(accountId).filter((item) => item.enabled)
      if (allowed.length > 0 && !allowed.some((item) => item.channelUserId === inbound.userId)) {
        this.logger.warn('unauthorized_message', { accountId, userId: inbound.userId })
        return
      }

      const channelMessage = channelMessageFromClawbotInbound(inbound, accountId)
      const agentRouter = this.runtime.agentRouter
      if (!agentRouter) {
        throw new Error('AgentRouter 未初始化')
      }
      const { response: channelResponse } = await agentRouter.handle(channelMessage)
      const credentials = this.accountService.getCredentials(accountId)
      if (!credentials) return
      const client = this.createILinkClient(credentials.baseUrl)
      await client.sendTextMessage(
        credentials,
        clawbotSendParamsFromChannelResponse(channelMessage, channelResponse),
      )

      const account = this.runtime.platformStore.getAccount(accountId)
      await this.runtime.platformStore.updateAccount(accountId, {
        messageCount: Number(account?.messageCount || 0) + 1,
        lastSyncAt: Date.now(),
      })
    } catch (error) {
      this.logger.error('wechat_message_failed', {
        accountId,
        userId: inbound.userId,
        messageId: inbound.messageId,
        error: error.message,
        code: error.code || null,
      })
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
