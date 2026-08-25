import test from 'node:test'
import assert from 'node:assert/strict'
import {
  channelMessageToLegacyInbound,
  channelResponseFromAgentResult,
  legacyChannelFromType,
  normalizeChannelMessage,
  normalizeChannelResponse,
} from '../src/platform/message/channel-message.mjs'
import {
  channelMessageFromClawbotInbound,
  clawbotSendParamsFromChannelResponse,
} from '../src/channels/wechat-ilink/channel-message-adapter.mjs'

test('normalizeChannelMessage validates v3 shape', () => {
  const message = normalizeChannelMessage({
    id: 'msg_1',
    channelType: 'wechat_clawbot',
    accountId: 'acct_1',
    conversationType: 'private',
    conversationId: 'conv_1',
    senderId: 'wx_user@im.wechat',
    senderName: '测试用户',
    text: '你好',
    mentioned: false,
    timestamp: 1700000000000,
  })
  assert.equal(message.channelType, 'wechat_clawbot')
  assert.equal(message.senderId, 'wx_user@im.wechat')
  assert.equal(message.text, '你好')
})

test('channelMessageFromClawbotInbound preserves context_token in raw', () => {
  const message = channelMessageFromClawbotInbound({
    messageId: 'msg_1',
    userId: 'wx_user_1',
    conversationId: 'wx_user_1',
    text: 'hello',
    contextToken: 'ctx_abc',
    timestamp: Date.now(),
  }, 'acct_1')
  assert.equal(message.channelType, 'wechat_clawbot')
  assert.equal(message.raw.contextToken, 'ctx_abc')
})

test('channelMessageToLegacyInbound maps clawbot to wechat channel', () => {
  const message = normalizeChannelMessage({
    id: 'msg_1',
    channelType: 'wechat_clawbot',
    accountId: 'acct_1',
    conversationType: 'private',
    conversationId: 'conv_1',
    senderId: 'wx_user_1',
    text: '你好',
    timestamp: Date.now(),
    raw: { contextToken: 'ctx_1' },
  })
  const legacy = channelMessageToLegacyInbound(message)
  assert.equal(legacy.channel, 'wechat')
  assert.equal(legacy.metadata.channelType, 'wechat_clawbot')
  assert.equal(legacy.metadata.contextToken, 'ctx_1')
})

test('clawbotSendParamsFromChannelResponse maps reply to iLink send params', () => {
  const message = channelMessageFromClawbotInbound({
    messageId: 'msg_1',
    userId: 'wx_user_1',
    conversationId: 'wx_user_1',
    text: 'hello',
    contextToken: 'ctx_abc',
    timestamp: Date.now(),
  }, 'acct_1')
  const response = normalizeChannelResponse({
    channelType: 'wechat_clawbot',
    accountId: 'acct_1',
    conversationId: 'wx_user_1',
    type: 'text',
    text: '收到',
  })
  const params = clawbotSendParamsFromChannelResponse(message, response)
  assert.deepEqual(params, {
    toUserId: 'wx_user_1',
    text: '收到',
    contextToken: 'ctx_abc',
  })
})

test('legacyChannelFromType covers web and clawbot', () => {
  assert.equal(legacyChannelFromType('wechat_clawbot'), 'wechat')
  assert.equal(legacyChannelFromType('wechat_personal'), 'wechat')
  assert.equal(legacyChannelFromType('web'), 'web')
})

test('channelResponseFromAgentResult preserves model metadata', () => {
  const message = normalizeChannelMessage({
    id: 'msg_1',
    channelType: 'web',
    accountId: 'web_console',
    conversationType: 'private',
    conversationId: 'sess_1',
    senderId: 'sess_1',
    text: 'ping',
    timestamp: Date.now(),
  })
  const response = channelResponseFromAgentResult(message, {
    reply: { content: { text: 'pong' }, model: 'deepseek-v4-pro', metadata: { webSearchUsed: true } },
    session: { sessionId: 'sess_abc' },
    agent: { agentId: 'agent_1' },
    identity: { userId: 'user_1' },
  })
  assert.equal(response.text, 'pong')
  assert.equal(response.metadata.model, 'deepseek-v4-pro')
  assert.equal(response.metadata.sessionId, 'sess_abc')
  assert.equal(response.metadata.webSearchUsed, true)
})
