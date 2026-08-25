import { normalizeChannelMessage, normalizeChannelResponse } from '../../platform/message/channel-message.mjs'

/**
 * Convert PersonalWeChat observer event to ChannelMessage.
 */
export function channelMessageFromPersonalObserver(event, accountId) {
  return normalizeChannelMessage({
    id: event.messageId,
    channelType: 'wechat_personal',
    accountId,
    conversationType: event.conversationType || 'private',
    conversationId: event.conversationId,
    senderId: event.senderId,
    senderName: event.senderName,
    text: event.text,
    mentioned: Boolean(event.mentioned),
    timestamp: event.timestamp || Date.now(),
    raw: event.raw || null,
  })
}

/**
 * Map ChannelResponse to desktop UI send action.
 */
export function personalSendActionFromChannelResponse(channelMessage, channelResponse) {
  const msg = normalizeChannelMessage(channelMessage)
  const resp = normalizeChannelResponse({
    channelType: msg.channelType,
    accountId: msg.accountId,
    conversationId: msg.conversationId,
    type: channelResponse?.type || 'text',
    text: channelResponse?.text ?? channelResponse?.content?.text,
    metadata: channelResponse?.metadata,
  })
  const contactName = msg.raw?.contactName
    || msg.raw?.conversationTitle
    || (msg.conversationType === 'group' ? msg.conversationId : null)
    || msg.senderName
    || msg.conversationId
  const isGroup = msg.conversationType === 'group'
  return {
    type: 'send_text',
    conversationType: msg.conversationType,
    conversationId: msg.conversationId,
    toUserId: isGroup ? msg.conversationId : msg.senderId,
    toUserName: contactName,
    text: resp.text,
    replyToMessageId: msg.id,
  }
}
