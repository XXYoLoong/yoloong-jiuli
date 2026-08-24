import { randomUUID } from 'node:crypto'
import { AppError, cleanText, requiredId } from '../../shared/validation.mjs'
import { normalizeInboundMessage, normalizeOutboundMessage } from '../../core/message/protocol.mjs'

function maskToken(token) {
  if (!token) return ''
  if (token.length <= 8) return '********'
  return `${token.slice(0, 4)}********${token.slice(-3)}`
}

export class WechatILinkAdapter {
  constructor({ config, client, credentialStore, cursorStore, deduper, logger = console }) {
    this.config = config
    this.client = client
    this.credentialStore = credentialStore
    this.cursorStore = cursorStore
    this.deduper = deduper
    this.logger = logger
    this.channel = 'wechat'
  }

  async getLoginQrCode() {
    return this.client.getLoginQrCode({ botType: this.config.defaultBotType })
  }

  async getLoginStatus(loginTicket) {
    return this.client.getLoginStatus(loginTicket)
  }

  async saveCredentials(credentials) {
    return this.credentialStore.save(credentials)
  }

  async restoreCredentials() {
    return this.credentialStore.load()
  }

  async pollUpdates() {
    const cursor = await this.cursorStore.get(this.config.botId)
    const response = await this.client.getUpdates({
      cursor,
      timeoutMs: this.config.pollTimeoutMs,
    })
    const updates = Array.isArray(response?.updates) ? response.updates : []
    const inbound = []
    for (const update of updates) {
      const messageId = this.extractMessageId(update)
      if (!messageId) continue
      if (await this.deduper.has(messageId)) continue
      const normalized = this.normalizeUpdate(update)
      inbound.push(normalized)
      await this.deduper.remember(messageId)
    }
    if (response?.nextCursor) {
      await this.cursorStore.set(this.config.botId, response.nextCursor)
    }
    return inbound
  }

  extractMessageId(update) {
    return cleanText(update?.message?.id || update?.messageId || update?.id, 256)
  }

  normalizeUpdate(update, accountIdOverride) {
    const message = update?.message || {}
    const accountId = cleanText(accountIdOverride, 256) || cleanText(this.config.botId, 256) || 'wechat-default-account'
    return normalizeInboundMessage({
      channel: this.channel,
      accountId,
      userId: requiredId(message?.fromUserId || message?.from?.id, 'userId'),
      conversationId: requiredId(message?.conversationId || message?.chat?.id, 'conversationId'),
      messageId: requiredId(this.extractMessageId(update), 'messageId'),
      type: cleanText(message?.type, 32) || 'text',
      text: message?.text || message?.content || '',
      timestamp: Number(message?.timestamp || Date.now()),
      metadata: {
        ilinkUpdateId: update?.id || null,
        rawType: message?.type || null,
      },
    })
  }

  async sendMessage(rawOutbound) {
    const outbound = normalizeOutboundMessage(rawOutbound)
    if (outbound.channel !== this.channel) {
      throw new AppError(`channel mismatch: ${outbound.channel}`, 400, 'channel_mismatch')
    }
    const response = await this.client.sendMessage({
      conversationId: outbound.conversationId,
      userId: outbound.userId,
      type: outbound.type,
      text: outbound.text,
      metadata: outbound.metadata,
    })
    return {
      id: cleanText(response?.id, 256) || `send_${randomUUID()}`,
      status: 'sent',
      channel: this.channel,
    }
  }

  async sendTyping(conversationId) {
    return this.client.sendTyping({ conversationId })
  }

  redactConfigForLog() {
    return {
      ...this.config,
      botToken: maskToken(this.config.botToken),
    }
  }
}
