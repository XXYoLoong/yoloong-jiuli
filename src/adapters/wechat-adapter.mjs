import { cleanText, requiredId, safeId } from '../shared/validation.mjs'

export class WeChatAdapter {
  fromHttp(payload) {
    const conversation = payload?.conversation || {}
    const sender = payload?.sender || {}
    const content = payload?.message || {}
    const conversationName = cleanText(conversation.name ?? payload?.conversationName ?? payload?.conversationId, 160)
    const conversationId = safeId(conversation.id ?? payload?.conversationId, '') || conversationName
    return {
      type: 'channel.message',
      id: requiredId(payload?.eventId ?? payload?.messageId, 'eventId'),
      channel: 'wechat',
      adapter: 'android-wechat',
      device: {
        id: requiredId(payload?.deviceId, 'deviceId'),
        name: cleanText(payload?.deviceName, 120),
      },
      conversation: {
        id: conversationId || 'unknown-conversation',
        name: conversationName || '未命名会话',
        type: cleanText(conversation.type ?? payload?.conversationType, 32) || 'group',
      },
      sender: {
        id: safeId(sender.id ?? payload?.senderId, ''),
        name: cleanText(sender.name ?? payload?.senderName ?? payload?.sender, 120) || '未知成员',
      },
      content: {
        type: cleanText(content.type, 32) || 'text',
        text: cleanText(content.content ?? payload?.content, 4000),
      },
      occurredAt: Number(payload?.timestamp || Date.now()),
      metadata: {
        transport: 'https',
        source: payload?.source || {},
      },
    }
  }

  toHttpReply(reply) {
    return {
      eventId: reply.correlationId,
      replyId: reply.id,
      action: 'reply',
      content: reply.content.text,
      channel: 'wechat',
      conversation: { ...reply.conversation },
      delivery: {
        adapter: 'android-wechat',
        action: 'send_message',
        targetConversationId: reply.conversation.id,
        targetConversationName: reply.conversation.name,
        targetConversationType: reply.conversation.type,
        requiresAdapterSend: true,
      },
      model: reply.model,
      createdAt: reply.createdAt,
    }
  }
}
