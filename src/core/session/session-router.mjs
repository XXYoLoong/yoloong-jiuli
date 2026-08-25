import { randomUUID } from 'node:crypto'

export class SessionRouter {
  constructor({ store }) {
    this.store = store
  }

  async resolve({ channel, accountId, channelUserId, userId, agentId }) {
    const existing = this.store.findSession(channel, accountId, channelUserId)
    if (existing) {
      await this.store.touchSession(existing.sessionId, { agentId })
      return existing
    }
    return this.store.createSession({
      sessionId: `sess_${randomUUID()}`,
      channel,
      accountId,
      channelUserId,
      userId,
      agentId,
    })
  }
}
