import { AppError } from '../shared/validation.mjs'

export class ChannelRouter {
  constructor(core) {
    this.core = core
    this.channels = new Set(['wechat', 'web'])
  }

  async dispatch(channelMessage) {
    if (!this.channels.has(channelMessage?.channel)) {
      throw new AppError(`没有可用的 Channel Route：${channelMessage?.channel || 'unknown'}`, 400, 'route_not_found')
    }
    return this.core.respond(channelMessage)
  }
}
