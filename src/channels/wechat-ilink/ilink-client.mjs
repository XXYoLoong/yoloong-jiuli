import { randomBytes } from 'node:crypto'
import { AppError } from '../../shared/validation.mjs'
import { normalizeQrPayload } from './qr-utils.mjs'

const CHANNEL_VERSION = '2.0.0'

function randomWechatUin() {
  const value = randomBytes(4).readUInt32BE(0)
  return Buffer.from(String(value), 'utf8').toString('base64')
}

function extractText(msg) {
  const items = Array.isArray(msg?.item_list) ? msg.item_list : []
  for (const item of items) {
    if (item?.text_item?.text) return String(item.text_item.text)
  }
  return ''
}

export class ILinkClient {
  constructor({ baseUrl = 'https://ilinkai.weixin.qq.com', fetchImpl = fetch, logger = console }) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.fetchImpl = fetchImpl
    this.logger = logger
  }

  async getBotQrCode(botType = 3) {
    const url = `${this.baseUrl}/ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(botType)}`
    const response = await this.fetchImpl(url, { method: 'GET' })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new AppError('获取 iLink 二维码失败', 502, 'ilink_qr_failed')
    const normalized = normalizeQrPayload(payload)
    return {
      qrcode: normalized.ticket,
      qrcodeImgContent: normalized.imageBase64 || normalized.imageUrl,
      qrcodeImageUrl: normalized.imageUrl,
      qrcodeImageBase64: normalized.imageBase64,
    }
  }

  async getQrCodeStatus(qrcode) {
    const url = `${this.baseUrl}/ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 35_000)
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: { 'iLink-App-ClientVersion': '1' },
        signal: controller.signal,
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new AppError('查询扫码状态失败', 502, 'ilink_qr_status_failed')
      return payload
    } catch (error) {
      if (error.name === 'AbortError') return { status: 'wait' }
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }

  async postWithAuth(path, body, credentials) {
    const json = JSON.stringify(body)
    const response = await this.fetchImpl(`${credentials.baseUrl.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        AuthorizationType: 'ilink_bot_token',
        Authorization: `Bearer ${credentials.botToken}`,
        'X-WECHAT-UIN': randomWechatUin(),
        'Content-Length': String(Buffer.byteLength(json, 'utf8')),
      },
      body: json,
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new AppError(payload?.errmsg || `iLink HTTP ${response.status}`, 502, 'ilink_upstream_error')
    }
    if (payload?.ret === -14 || payload?.errcode === -14) {
      throw new AppError('iLink 会话已失效', 401, 'ilink_session_expired')
    }
    if (Number.isFinite(payload?.ret) && payload.ret !== 0) {
      throw new AppError(payload?.errmsg || `iLink ret ${payload.ret}`, 502, 'ilink_upstream_error')
    }
    return payload
  }

  async getUpdates(credentials, getUpdatesBuf = '') {
    const payload = await this.postWithAuth('/ilink/bot/getupdates', {
      get_updates_buf: getUpdatesBuf || '',
      base_info: { channel_version: CHANNEL_VERSION },
    }, credentials)
    return {
      cursor: payload.get_updates_buf || getUpdatesBuf || '',
      timeoutMs: payload.longpolling_timeout_ms || 35_000,
      messages: Array.isArray(payload.msgs) ? payload.msgs : [],
    }
  }

  async sendTextMessage(credentials, { toUserId, text, contextToken }) {
    if (!contextToken) throw new AppError('缺少 context_token，无法发送消息', 400, 'missing_context_token')
    const clientId = `miaomiao:${Date.now()}-${randomBytes(4).toString('hex')}`
    await this.postWithAuth('/ilink/bot/sendmessage', {
      msg: {
        from_user_id: '',
        to_user_id: toUserId,
        client_id: clientId,
        message_type: 2,
        message_state: 2,
        context_token: contextToken,
        item_list: [{ type: 1, text_item: { text } }],
      },
      base_info: { channel_version: CHANNEL_VERSION },
    }, credentials)
    return { clientId }
  }

  static parseInboundMessage(msg) {
    return {
      messageId: String(msg.message_id || msg.client_id || ''),
      userId: String(msg.from_user_id || ''),
      conversationId: String(msg.session_id || msg.from_user_id || ''),
      text: extractText(msg),
      contextToken: String(msg.context_token || ''),
      timestamp: Number(msg.create_time_ms || Date.now()),
      raw: msg,
    }
  }
}
