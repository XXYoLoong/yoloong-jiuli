import { randomUUID } from 'node:crypto'
import { cleanText, safeId } from '../shared/validation.mjs'
import { normalizeChannelMessage } from '../platform/message/channel-message.mjs'
import { WEB_CONSOLE_ACCOUNT_ID } from './web-adapter.mjs'

/**
 * @param {{ sessionId?: string, text?: string, agentId?: string | null }} payload
 */
export function channelMessageFromWebDebug(payload) {
  const sessionId = safeId(payload?.sessionId)
  const text = cleanText(payload?.text, 4000)
  return normalizeChannelMessage({
    id: `web_${randomUUID()}`,
    channelType: 'web',
    accountId: WEB_CONSOLE_ACCOUNT_ID,
    conversationType: 'private',
    conversationId: sessionId,
    senderId: sessionId,
    senderName: 'Web 调试',
    text,
    mentioned: false,
    timestamp: Date.now(),
  })
}
