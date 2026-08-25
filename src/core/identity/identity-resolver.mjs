import { randomUUID } from 'node:crypto'

export class IdentityResolver {
  constructor({ store }) {
    this.store = store
  }

  async resolve({ channel, accountId, channelUserId, nickname }) {
    const existing = this.store.getChannelIdentity(channel, accountId, channelUserId)
    if (existing) {
      await this.store.touchChannelIdentity(existing.identityId)
      return { userId: existing.userId, identityId: existing.identityId }
    }
    const userId = `user_${randomUUID()}`
    await this.store.createUser({ userId, displayName: nickname || channelUserId })
    const identityId = await this.store.createChannelIdentity({
      channel,
      accountId,
      channelUserId,
      userId,
      nickname: nickname || channelUserId,
    })
    return { userId, identityId }
  }
}
