import test from 'node:test'
import assert from 'node:assert/strict'
import { WeChatAdapter } from '../src/adapters/wechat-adapter.mjs'
import { ChannelRouter } from '../src/channel-router/channel-router.mjs'
import { MiaoMiaoCore } from '../src/core/miaomiao-core.mjs'
import { ConversationMemory } from '../src/memory/conversation-memory.mjs'

class MemoryStore {
  constructor() { this.conversations = {} }
  getConversation(key) { return this.conversations[key] || [] }
  async setConversation(key, value) { this.conversations[key] = value }
}

const androidPayload = {
  eventId: 'evt-1',
  deviceId: 'phone-1',
  deviceName: '喵喵微信节点 #01',
  channel: 'wechat',
  conversation: { type: 'group', name: '游龙测试群' },
  sender: { name: '张三' },
  message: { type: 'text', content: '@游龙喵喵 你好' },
  source: { notification: true, accessibility: false },
  timestamp: 1786960000000,
}

test('WeChat Adapter converts Android payload into a unified Channel Message', () => {
  const message = new WeChatAdapter().fromHttp(androidPayload)
  assert.equal(message.type, 'channel.message')
  assert.equal(message.channel, 'wechat')
  assert.equal(message.adapter, 'android-wechat')
  assert.equal(message.conversation.name, '游龙测试群')
  assert.equal(message.sender.name, '张三')
  assert.equal(message.content.text, '@游龙喵喵 你好')
})

test('Core only consumes Channel Message and returns a channel reply', async () => {
  const store = new MemoryStore()
  let capturedRequest
  const gateway = {
    async generate(request) {
      capturedRequest = request
      return { content: '你好，我是游龙喵喵。', model: 'deepseek-v4-pro' }
    },
  }
  const adapter = new WeChatAdapter()
  const core = new MiaoMiaoCore({ modelGateway: gateway, memory: new ConversationMemory(store) })
  const reply = await new ChannelRouter(core).dispatch(adapter.fromHttp(androidPayload))
  assert.equal(reply.type, 'channel.reply')
  assert.equal(reply.channel, 'wechat')
  assert.equal(reply.conversation.name, '游龙测试群')
  assert.equal(reply.content.text, '你好，我是游龙喵喵。')
  assert.match(capturedRequest.systemPrompt, /独立 AI Agent/)
  assert.doesNotMatch(JSON.stringify(capturedRequest.messages), /accessibility|notification/i)
})

test('WeChat reply explicitly instructs Android Adapter to send to the source conversation', async () => {
  const store = new MemoryStore()
  const gateway = { async generate() { return { content: '闭环回复', model: 'deepseek-v4-pro' } } }
  const adapter = new WeChatAdapter()
  const core = new MiaoMiaoCore({ modelGateway: gateway, memory: new ConversationMemory(store) })
  const reply = adapter.toHttpReply(await core.respond(adapter.fromHttp(androidPayload)))
  assert.equal(reply.eventId, 'evt-1')
  assert.equal(reply.action, 'reply')
  assert.equal(reply.content, '闭环回复')
  assert.equal(reply.delivery.action, 'send_message')
  assert.equal(reply.delivery.targetConversationName, '游龙测试群')
  assert.equal(reply.delivery.requiresAdapterSend, true)
})

test('Legacy Android adapter label is no longer allowed in v2 architecture', () => {
  const message = new WeChatAdapter().fromHttp(androidPayload)
  assert.notEqual(message.adapter, 'android-bridge')
})
