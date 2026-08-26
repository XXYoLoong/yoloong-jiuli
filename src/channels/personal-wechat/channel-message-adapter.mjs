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
 * Convert one chronologically ordered conversation batch into one Agent turn.
 * The original events remain in `raw.batch.events` for audit/replay, while the
 * text makes the ordering contract explicit to the model.
 */
export function channelMessageFromPersonalObserverBatch(events, accountId, triggerEvent = null) {
  if (!Array.isArray(events) || events.length === 0) {
    throw new TypeError('PersonalWeChat batch must contain at least one event')
  }
  const ordered = events.map((event, index) => ({ event, index }))
  const trigger = triggerEvent || ordered.at(-1).event
  const first = ordered[0].event
  const last = ordered.at(-1).event
  const text = ordered.length === 1
    ? String(first.text || '')
    : [
        `【微信连续消息：共 ${ordered.length} 条，以下顺序即接收顺序】`,
        ...ordered.map(({ event }, index) => {
          const sender = String(event.senderName || event.senderId || '未知发送者').trim()
          return `${index + 1}. ${sender}：${String(event.text || '').trim()}`
        }),
        '请结合以上连续消息整体理解，只生成一条合并回复。',
      ].join('\n')
  const rawEvents = ordered.map(({ event }) => ({
    messageId: event.messageId,
    senderId: event.senderId || null,
    senderName: event.senderName || null,
    text: event.text || '',
    mentioned: Boolean(event.mentioned),
    timestamp: event.timestamp || null,
    raw: event.raw || null,
  }))
  const triggerRaw = trigger.raw && typeof trigger.raw === 'object' ? trigger.raw : {}

  return normalizeChannelMessage({
    id: last.messageId,
    channelType: 'wechat_personal',
    accountId,
    conversationType: trigger.conversationType || first.conversationType || 'private',
    conversationId: trigger.conversationId || first.conversationId,
    senderId: trigger.senderId || first.senderId || trigger.conversationId || first.conversationId,
    senderName: trigger.senderName || first.senderName,
    text,
    mentioned: ordered.some(({ event }) => Boolean(event.mentioned)),
    timestamp: last.timestamp || Date.now(),
    raw: {
      ...triggerRaw,
      batch: {
        count: ordered.length,
        messageIds: rawEvents.map((event) => event.messageId),
        events: rawEvents,
      },
    },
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
