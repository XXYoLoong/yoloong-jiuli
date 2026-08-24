import { AppError } from '../../shared/validation.mjs'
import { normalizeChannelMessage } from '../../platform/message/channel-message.mjs'

/**
 * Convert iLink Worker parsed inbound to v3 ChannelMessage.
 * @param {object} parsed Output of ILinkClient.parseInboundMessage + accountId
 * @param {string} accountId
 */
export function channelMessageFromClawbotInbound(parsed, accountId) {
  return normalizeChannelMessage({
    id: parsed.messageId,
    channelType: 'wechat_clawbot',
    accountId,
    conversationType: parsed.metadata?.conversationType || 'private',
    conversationId: parsed.conversationId,
    senderId: parsed.userId,
    senderName: parsed.metadata?.nickname,
    text: parsed.text,
    mentioned: Boolean(parsed.metadata?.mentioned),
    timestamp: parsed.timestamp,
    raw: {
      contextToken: parsed.contextToken,
      message: parsed.raw || null,
    },
  })
}

/**
 * Map ChannelResponse to iLink sendTextMessage params.
 * @param {import('../../platform/message/channel-message.mjs').ChannelMessage} channelMessage
 * @param {import('../../platform/message/channel-message.mjs').ChannelResponse} response
 */
export function clawbotSendParamsFromChannelResponse(channelMessage, response) {
  const msg = normalizeChannelMessage(channelMessage)
  const contextToken = msg.raw?.contextToken
  if (!contextToken) {
    throw new AppError('缺少 context_token，无法发送消息', 400, 'missing_context_token')
  }
  return {
    toUserId: msg.senderId,
    text: response.text,
    contextToken,
  }
}
