import { AppError, cleanText, requiredId } from '../../shared/validation.mjs'

const MESSAGE_TYPES = new Set(['text', 'image', 'audio', 'file'])

function normalizeType(value) {
  const type = cleanText(value, 32).toLowerCase()
  if (!MESSAGE_TYPES.has(type)) return 'text'
  return type
}

export function normalizeInboundMessage(raw) {
  const channel = requiredId(raw?.channel, 'channel')
  const accountId = requiredId(raw?.accountId, 'accountId')
  const userId = requiredId(raw?.userId, 'userId')
  const conversationId = requiredId(raw?.conversationId, 'conversationId')
  const messageId = requiredId(raw?.messageId, 'messageId')
  const type = normalizeType(raw?.type)
  const text = cleanText(raw?.text, 12000)
  if (type === 'text' && !text) {
    throw new AppError('文本消息不能为空', 400, 'empty_text_message')
  }
  return {
    channel,
    accountId,
    userId,
    conversationId,
    messageId,
    type,
    text,
    timestamp: Number(raw?.timestamp || Date.now()),
    metadata: raw?.metadata && typeof raw.metadata === 'object' ? raw.metadata : {},
  }
}

export function normalizeOutboundMessage(raw) {
  const channel = requiredId(raw?.channel, 'channel')
  const userId = requiredId(raw?.userId, 'userId')
  const conversationId = requiredId(raw?.conversationId, 'conversationId')
  const type = normalizeType(raw?.type)
  const text = cleanText(raw?.text, 12000)
  if (type === 'text' && !text) {
    throw new AppError('回复文本不能为空', 400, 'empty_outbound_text')
  }
  return {
    channel,
    userId,
    conversationId,
    type,
    text,
    metadata: raw?.metadata && typeof raw.metadata === 'object' ? raw.metadata : {},
  }
}
