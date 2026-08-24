import { AppError, cleanText } from '../shared/validation.mjs'

const supportedChannels = new Set(['wechat', 'web'])

export function validateChannelMessage(message) {
  if (!message || message.type !== 'channel.message') {
    throw new AppError('统一 Channel Message 格式无效', 400, 'invalid_channel_message')
  }
  if (!supportedChannels.has(message.channel)) {
    throw new AppError(`不支持的 channel：${message.channel || 'unknown'}`, 400, 'unsupported_channel')
  }
  if (!message.id || !message.conversation?.id || !message.content?.text) {
    throw new AppError('Channel Message 缺少事件、会话或内容', 400, 'missing_channel_fields')
  }
  if (message.content.type !== 'text') {
    throw new AppError('当前只支持 text 消息', 400, 'unsupported_content_type')
  }
  return message
}

export function sanitizeAgentReply(value) {
  const content = cleanText(value, 12000)
  if (!content) throw new AppError('模型返回了空内容', 502, 'empty_model_reply')
  return content
}
