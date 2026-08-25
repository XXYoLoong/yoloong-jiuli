/**
 * Short-term conversation memory keyed by session or channel conversation.
 */
export class ConversationMemory {
  constructor(store, maxMessages = 20) {
    this.store = store
    this.maxMessages = maxMessages
  }

  /**
   * @param {import('../../platform/message/channel-message.mjs').ChannelMessage} message
   * @param {string} [sessionId]
   */
  keyFor(message, sessionId) {
    if (sessionId) return sessionId
    return `${message.channelType}:${message.conversationId}`
  }

  historyFor(message, sessionId) {
    return this.store.getConversation(this.keyFor(message, sessionId)).slice(-this.maxMessages)
  }

  async remember(message, context, userContent, assistantContent) {
    const sessionId = context?.session?.sessionId
    const history = this.historyFor(message, sessionId)
    await this.store.setConversation(this.keyFor(message, sessionId), [
      ...history,
      { role: 'user', content: userContent },
      { role: 'assistant', content: assistantContent },
    ].slice(-this.maxMessages))
  }
}
