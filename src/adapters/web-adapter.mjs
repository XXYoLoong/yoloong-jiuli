import { randomUUID } from 'node:crypto'
import { cleanText, safeId } from '../shared/validation.mjs'

export const WEB_CONSOLE_ACCOUNT_ID = 'web_console'

export class WebAdapter {
  fromHttp(payload) {
    const sessionId = safeId(payload?.sessionId)
    return {
      type: 'channel.message',
      id: `web_${randomUUID()}`,
      channel: 'web',
      adapter: 'web-console',
      device: null,
      conversation: { id: sessionId, name: 'Web Console', type: 'private' },
      sender: { id: sessionId, name: 'Web 用户' },
      content: { type: 'text', text: cleanText(payload?.message ?? payload?.content, 4000) },
      occurredAt: Date.now(),
      metadata: {
        transport: 'https',
        agentId: cleanText(payload?.agentId, 128) || null,
        conversationType: 'private',
      },
    }
  }

  toHttpReply(reply) {
    return {
      id: reply.id,
      sessionId: reply.conversation.id,
      reply: reply.content.text,
      model: reply.model,
      webSearchUsed: Boolean(reply.metadata?.webSearchUsed),
    }
  }
}
