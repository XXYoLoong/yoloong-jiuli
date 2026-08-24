import { normalizeInboundMessage } from './message/protocol.mjs'

import { channelMessageFromLegacyInbound } from '../platform/message/channel-message.mjs'



/**

 * Platform message orchestration: normalize inbound → AgentRouter.

 * Identity, session, logging and agent execution live in AgentRouter + AgentRuntime.

 */

export class MessagePipeline {

  constructor({ store, agentRouter, logger }) {

    this.store = store

    this.agentRouter = agentRouter

    this.logger = logger

  }



  async processInbound(rawInbound) {

    const inbound = normalizeInboundMessage(rawInbound)

    const channelMessage = channelMessageFromLegacyInbound(inbound)

    const result = await this.agentRouter.handle(channelMessage, {

      agentId: rawInbound.metadata?.agentId || null,

    })

    return {

      inbound,

      reply: result.reply,

      session: result.session,

      agent: result.agent,

      identity: result.identity,

    }

  }

}
