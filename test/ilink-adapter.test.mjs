import test from 'node:test'
import assert from 'node:assert/strict'
import { loadILinkConfig, validateILinkConfig } from '../src/infrastructure/config/ilink-config.mjs'
import { WechatILinkAdapter } from '../src/channels/wechat-ilink/ilink-adapter.mjs'

test('loadILinkConfig parses env values', () => {
  const config = loadILinkConfig({
    ILINK_API_BASE_URL: 'https://ilinkai.weixin.qq.com/',
    ILINK_DEFAULT_BOT_TYPE: '3',
    ILINK_ALLOWED_USERS: 'u1,u2',
    ILINK_POLL_TIMEOUT_MS: '20000',
  })
  assert.equal(config.apiBaseUrl, 'https://ilinkai.weixin.qq.com')
  assert.equal(config.defaultBotType, 3)
  assert.deepEqual(config.allowedUsers, ['u1', 'u2'])
  assert.equal(config.pollTimeoutMs, 20000)
})

test('validateILinkConfig accepts qr-first mode without fixed bot credentials', () => {
  const config = validateILinkConfig(loadILinkConfig({}))
  assert.equal(config.apiBaseUrl, 'https://ilinkai.weixin.qq.com')
  assert.equal(config.defaultBotType, 3)
})

test('WechatILinkAdapter normalizes update to inbound message', () => {
  const adapter = new WechatILinkAdapter({
    config: validateILinkConfig(loadILinkConfig({
      ILINK_API_BASE_URL: 'https://ilinkai.weixin.qq.com',
    })),
    client: {},
    credentialStore: {},
    cursorStore: {},
    deduper: {},
  })
  const inbound = adapter.normalizeUpdate({
    id: 'up_1',
    message: {
      id: 'msg_1',
      fromUserId: 'wx_user_1',
      conversationId: 'conv_1',
      type: 'text',
      text: 'hello',
      timestamp: 1700000000000,
    },
  }, 'bot_42')
  assert.equal(inbound.channel, 'wechat')
  assert.equal(inbound.accountId, 'bot_42')
  assert.equal(inbound.userId, 'wx_user_1')
  assert.equal(inbound.conversationId, 'conv_1')
  assert.equal(inbound.messageId, 'msg_1')
  assert.equal(inbound.text, 'hello')
})
