import { randomUUID } from 'node:crypto'
import QRCode from 'qrcode'
import { encryptSecret, decryptSecret } from '../../infrastructure/crypto/secret-box.mjs'
import { ILinkClient } from './ilink-client.mjs'
import { AppError, cleanText } from '../../shared/validation.mjs'
import { buildQrImageDataUrl } from './qr-utils.mjs'

function isGenericDisplayName(name) {
  const value = String(name || '').trim()
  return !value || value === '微信账号' || value === '新微信账号'
}

function deriveDisplayName(account, statusPayload) {
  if (!isGenericDisplayName(account.displayName)) return account.displayName
  if (statusPayload.ilink_bot_id) return `Bot ${statusPayload.ilink_bot_id}`
  if (statusPayload.ilink_user_id) {
    const shortId = String(statusPayload.ilink_user_id).split('@')[0]
    return shortId ? `微信 ${shortId}` : account.displayName
  }
  return account.displayName
}

export class WechatAccountService {
  constructor({ store, config, logger, clientFactory }) {
    this.store = store
    this.config = config
    this.logger = logger
    this.clientFactory = clientFactory || ((baseUrl) => new ILinkClient({ baseUrl, logger }))
    this.secret = process.env.MIAOMIAO_SECRET || 'miaomiao-local-dev'
  }

  listAccounts() {
    return this.store.listAccounts('wechat').map((account) => this.toPublicAccount(account))
  }

  getAccount(accountId) {
    const account = this.store.getAccount(accountId)
    return account ? this.toPublicAccount(account) : null
  }

  async createAccount(body) {
    const displayName = cleanText(body?.displayName, 120) || '微信账号'
    const account = await this.store.createAccount({
      displayName,
      channel: 'wechat',
      baseUrl: this.config.ilink.apiBaseUrl,
    })
    return this.toPublicAccount(account)
  }

  async updateAccountProfile(accountId, body) {
    const account = this.store.getAccount(accountId)
    if (!account) throw new AppError('微信账号不存在', 404, 'account_not_found')
    const displayName = cleanText(body?.displayName, 120)
    if (!displayName) throw new AppError('显示名不能为空', 400, 'display_name_required')
    await this.store.updateAccount(accountId, { displayName })
    return this.toPublicAccount(this.store.getAccount(accountId))
  }

  async startLogin(accountId) {
    const account = this.store.getAccount(accountId)
    if (!account) throw new AppError('微信账号不存在', 404, 'account_not_found')
    const client = this.clientFactory(account.baseUrl)
    const qr = await client.getBotQrCode(this.config.ilink.defaultBotType)
    const sessionId = `login_${randomUUID()}`
    const session = {
      sessionId,
      accountId,
      channel: 'wechat',
      qrTicket: qr.qrcode,
      qrcodeImgContent: qr.qrcodeImgContent,
      status: 'pending',
      expiresAt: Date.now() + 5 * 60_000,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await this.store.saveLoginSession(session)
    await this.store.updateAccount(accountId, { status: 'connecting' })
    const encodeTarget = qr.qrcodeImageUrl || qr.qrcodeImgContent
    const qrcodeImageDataUrl = encodeTarget.startsWith('http')
      ? await buildQrImageDataUrl(encodeTarget, QRCode)
      : (encodeTarget.startsWith('data:') ? encodeTarget : '')
    return {
      sessionId,
      accountId,
      account: this.toPublicAccount(this.store.getAccount(accountId)),
      qrcode: qr.qrcode,
      qrcodeImgContent: qrcodeImageDataUrl || qr.qrcodeImgContent,
      qrcodeImageUrl: qr.qrcodeImageUrl || null,
      qrcodeImageDataUrl: qrcodeImageDataUrl || null,
      qrcodeImageBase64: qr.qrcodeImageBase64 || null,
      status: 'pending',
    }
  }

  async pollLogin(sessionId) {
    const session = this.store.getLoginSession(sessionId)
    if (!session) throw new AppError('登录会话不存在', 404, 'login_session_not_found')
    const account = this.store.getAccount(session.accountId)
    if (!account) throw new AppError('微信账号不存在', 404, 'account_not_found')
    const client = this.clientFactory(account.baseUrl)
    const statusPayload = await client.getQrCodeStatus(session.qrTicket)
    const status = String(statusPayload.status || 'wait')
    session.status = status
    session.updatedAt = Date.now()
    await this.store.saveLoginSession(session)

    if (status === 'confirmed') {
      const botTokenEnc = encryptSecret(statusPayload.bot_token, this.secret)
      const displayName = deriveDisplayName(account, statusPayload)
      await this.store.updateAccount(account.accountId, {
        botId: statusPayload.ilink_bot_id,
        botTokenEnc,
        baseUrl: statusPayload.baseurl || account.baseUrl,
        ownerUserId: statusPayload.ilink_user_id || null,
        displayName,
        status: 'connected',
        connectedAt: Date.now(),
        lastSyncAt: Date.now(),
      })
      await this.store.setCursor(account.accountId, '')
      return {
        status: 'confirmed',
        account: this.toPublicAccount(this.store.getAccount(account.accountId)),
      }
    }

    if (status === 'expired') {
      await this.store.updateAccount(account.accountId, { status: 'disconnected' })
    }

    return {
      status,
      accountId: account.accountId,
      account: this.toPublicAccount(this.store.getAccount(account.accountId)),
    }
  }

  async disconnect(accountId) {
    const account = this.store.getAccount(accountId)
    if (!account) throw new AppError('微信账号不存在', 404, 'account_not_found')
    await this.store.updateAccount(accountId, {
      status: 'disconnected',
      botTokenEnc: null,
      botId: null,
      ownerUserId: null,
      connectedAt: null,
      lastSyncAt: null,
    })
    await this.store.setCursor(accountId, '')
    return this.toPublicAccount(this.store.getAccount(accountId))
  }

  getCredentials(accountId) {
    const account = this.store.getAccount(accountId)
    if (!account?.botTokenEnc) return null
    return {
      accountId: account.accountId,
      botId: account.botId,
      botToken: decryptSecret(account.botTokenEnc, this.secret),
      baseUrl: account.baseUrl || this.config.ilink.apiBaseUrl,
    }
  }

  listAllowedUsers(accountId) {
    return this.store.listAllowedUsers(accountId)
  }

  async addAllowedUser(accountId, body) {
    const channelUserId = cleanText(body?.channelUserId, 256)
    if (!channelUserId) throw new AppError('channelUserId 无效', 400, 'invalid_channel_user_id')
    return this.store.addAllowedUser(accountId, {
      channelUserId,
      nickname: cleanText(body?.nickname, 120),
    })
  }

  async removeAllowedUser(id) {
    await this.store.removeAllowedUser(id)
    return { removed: true, id }
  }

  toPublicAccount(account) {
    const binding = this.store.getAgentBindingForAccount(account.accountId)
    const agent = binding ? this.store.getAgent(binding.agentId) : this.store.getDefaultAgent()
    return {
      accountId: account.accountId,
      channel: account.channel,
      displayName: account.displayName,
      botId: account.botId,
      baseUrl: account.baseUrl,
      ownerUserId: account.ownerUserId,
      status: account.status,
      connectedAt: account.connectedAt,
      lastSyncAt: account.lastSyncAt,
      messageCount: account.messageCount,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
      boundAgentId: binding?.agentId || agent?.agentId || null,
      boundAgentName: agent?.name || null,
    }
  }
}
