import { legacyChannelFromType } from '../../platform/message/channel-message.mjs'

/**
 * @param {import('../../platform/message/channel-message.mjs').ChannelMessage} message
 */
export function buildUserContext(message, context = {}) {
  const type = message.conversationType === 'group'
    ? '群聊'
    : message.conversationType === 'private'
      ? '私聊'
      : '会话'
  const channel = legacyChannelFromType(message.channelType)
  const conversationName = context.conversationName || message.senderName || message.conversationId
  const senderName = message.senderName || message.senderId
  return [
    `Channel: ${channel}`,
    `Conversation: ${conversationName} (${type})`,
    `Sender: ${senderName}`,
    '',
    message.text || '',
  ].join('\n')
}
