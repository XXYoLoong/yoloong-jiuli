import { AppError, cleanText, requiredId, requiredTextId } from '../../shared/validation.mjs'
import { normalizeInboundMessage } from '../../core/message/protocol.mjs'

/** @typedef {'wechat_clawbot' | 'wechat_personal' | 'web'} ChannelType */
/** @typedef {'private' | 'group'} ConversationType */
/** @typedef {'text' | 'image' | 'file'} ChannelContentType */

const CHANNEL_TYPES = new Set(['wechat_clawbot', 'wechat_personal', 'web'])
const CONVERSATION_TYPES = new Set(['private', 'group'])
const CONTENT_TYPES = new Set(['text', 'image', 'file'])

function requiredChannelType(value) {
  const type = cleanText(value, 64)
  if (!CHANNEL_TYPES.has(type)) {
    throw new AppError(`channelType 无效: ${type || '(empty)'}`, 400, 'invalid_channel_type')
  }
  return type
}

function normalizeConversationType(value) {
  const type = cleanText(value, 32).toLowerCase() || 'private'
  if (!CONVERSATION_TYPES.has(type)) return 'private'
  return type
}

function normalizeContentType(value) {
  const type = cleanText(value, 32).toLowerCase() || 'text'
  if (!CONTENT_TYPES.has(type)) return 'text'
  return type
}

/**
 * @param {unknown} raw
 * @returns {import('./channel-message.mjs').ChannelMessage}
 */
export function normalizeChannelMessage(raw) {
  const channelType = requiredChannelType(raw?.channelType)
  const conversationType = normalizeConversationType(raw?.conversationType)
  const text = cleanText(raw?.text, 12000)
  if (!text && normalizeContentType(raw?.contentType) === 'text') {
    throw new AppError('ChannelMessage 文本不能为空', 400, 'empty_channel_message_text')
  }
  return {
    id: requiredId(raw?.id, 'id'),
    channelType,
    accountId: requiredId(raw?.accountId, 'accountId'),
    conversationType,
    conversationId: requiredTextId(raw?.conversationId, 'conversationId'),
    senderId: requiredTextId(raw?.senderId, 'senderId'),
    senderName: cleanText(raw?.senderName, 256) || undefined,
    text: text || undefined,
    mentioned: Boolean(raw?.mentioned),
    replyToMessageId: cleanText(raw?.replyToMessageId, 256) || undefined,
    timestamp: Number(raw?.timestamp || Date.now()),
    raw: raw?.raw ?? undefined,
  }
}

/**
 * @param {unknown} raw
 * @returns {import('./channel-message.mjs').ChannelResponse}
 */
export function normalizeChannelResponse(raw) {
  const type = normalizeContentType(raw?.type)
  const text = cleanText(raw?.text, 12000)
  if (type === 'text' && !text) {
    throw new AppError('ChannelResponse 文本不能为空', 400, 'empty_channel_response_text')
  }
  return {
    channelType: requiredChannelType(raw?.channelType),
    accountId: requiredId(raw?.accountId, 'accountId'),
    conversationId: requiredTextId(raw?.conversationId, 'conversationId'),
    type,
    text: text || undefined,
    replyToMessageId: cleanText(raw?.replyToMessageId, 256) || undefined,
    metadata: raw?.metadata && typeof raw.metadata === 'object' ? raw.metadata : {},
  }
}

/** @param {ChannelType} channelType */
export function legacyChannelFromType(channelType) {
  switch (channelType) {
    case 'wechat_clawbot':
    case 'wechat_personal':
      return 'wechat'
    case 'web':
      return 'web'
    default:
      throw new AppError(`未知 channelType: ${channelType}`, 400, 'unknown_channel_type')
  }
}

/** @param {string} channel @param {string} [channelType] */
export function adapterLabelForChannel(channel, channelType) {
  if (channelType === 'wechat_clawbot' || (channel === 'wechat' && !channelType)) return 'wechat-ilink'
  if (channelType === 'wechat_personal') return 'wechat-personal'
  if (channelType === 'web' || channel === 'web') return 'web-console'
  return channel
}

/**
 * Convert legacy pipeline inbound to v3 ChannelMessage.
 * @param {ReturnType<typeof import('../../core/message/protocol.mjs').normalizeInboundMessage>} inbound
 */
export function channelMessageFromLegacyInbound(inbound) {
  const normalized = inbound.messageId ? inbound : normalizeInboundMessage(inbound)
  const channelType = normalized.metadata?.channelType
    || (normalized.channel === 'web' ? 'web' : 'wechat_clawbot')
  const raw = normalized.metadata?.contextToken
    ? { contextToken: normalized.metadata.contextToken }
    : undefined
  return normalizeChannelMessage({
    id: normalized.messageId,
    channelType,
    accountId: normalized.accountId,
    conversationType: normalized.metadata?.conversationType || 'private',
    conversationId: normalized.conversationId,
    senderId: normalized.userId,
    senderName: normalized.metadata?.nickname,
    text: normalized.text,
    mentioned: Boolean(normalized.metadata?.mentioned),
    replyToMessageId: normalized.metadata?.replyToMessageId,
    timestamp: normalized.timestamp,
    raw,
  })
}

/**
 * Bridge v3 ChannelMessage to legacy pipeline inbound (Phase 2 compatibility).
 * @param {import('./channel-message.mjs').ChannelMessage} message
 * @param {Record<string, unknown>} [extraMetadata]
 */
export function channelMessageToLegacyInbound(message, extraMetadata = {}) {
  const msg = normalizeChannelMessage(message)
  const metadata = {
    channelType: msg.channelType,
    nickname: msg.senderName,
    conversationType: msg.conversationType,
    conversationName: msg.conversationId,
    mentioned: msg.mentioned,
    replyToMessageId: msg.replyToMessageId,
    ...extraMetadata,
  }
  if (msg.raw && typeof msg.raw === 'object' && msg.raw.contextToken) {
    metadata.contextToken = msg.raw.contextToken
  }
  return {
    channel: legacyChannelFromType(msg.channelType),
    accountId: msg.accountId,
    userId: msg.senderId,
    conversationId: msg.conversationId,
    messageId: msg.id,
    type: 'text',
    text: msg.text || '',
    timestamp: msg.timestamp,
    metadata,
  }
}

/**
 * @param {import('./channel-message.mjs').ChannelMessage} channelMessage
 * @param {object} result Pipeline result
 */
export function channelResponseFromAgentResult(channelMessage, result) {
  const msg = normalizeChannelMessage(channelMessage)
  return normalizeChannelResponse({
    channelType: msg.channelType,
    accountId: msg.accountId,
    conversationId: msg.conversationId,
    type: 'text',
    text: result.reply.content.text,
    replyToMessageId: msg.id,
    metadata: {
      model: result.reply.model,
      sessionId: result.session?.sessionId || null,
      agentId: result.agent?.agentId || null,
      userId: result.identity?.userId || null,
      webSearchUsed: Boolean(result.reply.metadata?.webSearchUsed),
    },
  })
}

/**
 * @param {import('./channel-message.mjs').ChannelResponse} response
 */
export function legacyReplyFromChannelResponse(channelMessage, response) {
  const msg = normalizeChannelMessage(channelMessage)
  const out = normalizeChannelResponse(response)
  return {
    type: 'channel.reply',
    id: `reply_${msg.id}`,
    correlationId: msg.id,
    agent: out.metadata?.agentId || null,
    channel: legacyChannelFromType(msg.channelType),
    conversation: {
      id: msg.conversationId,
      name: msg.senderName || msg.conversationId,
      type: msg.conversationType,
    },
    action: 'reply',
    content: { type: out.type, text: out.text },
    model: out.metadata?.model || null,
    createdAt: Date.now(),
    metadata: out.metadata,
  }
}
