import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { StateStore } from '../src/state/state-store.mjs'
import { buildAgentStack } from './helpers/agent-stack.mjs'

test('Message pipeline resolves identity, session and agent binding', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pipeline-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const account = await platformStore.createAccount({ displayName: '主号', channel: 'wechat' })
  const customAgent = await platformStore.createAgent({ name: '九璃喵', systemPrompt: '你是九璃喵' })
  await platformStore.bindAgentToAccount({ agentId: customAgent.agentId, accountId: account.accountId })

  const stateStore = new StateStore(dataDir)
  await stateStore.load()
  let capturedPrompt = ''
  const { pipeline } = buildAgentStack({
    platformStore,
    stateStore,
    gateway: {
      async generate({ systemPrompt }) {
        capturedPrompt = systemPrompt
        return { content: '你好', model: 'deepseek-v4-pro' }
      },
    },
  })

  const result = await pipeline.processInbound({
    channel: 'wechat',
    accountId: account.accountId,
    userId: 'wx_user_1',
    conversationId: 'conv_1',
    messageId: 'msg_1',
    type: 'text',
    text: '你好',
    timestamp: Date.now(),
  })

  assert.equal(result.agent.agentId, customAgent.agentId)
  assert.equal(result.identity.userId.startsWith('user_'), true)
  assert.equal(result.session.sessionId.startsWith('sess_'), true)
  assert.equal(result.reply.content.text, '你好')
  assert.equal(capturedPrompt, '你是九璃喵')

  const second = await pipeline.processInbound({
    channel: 'wechat',
    accountId: account.accountId,
    userId: 'wx_user_1',
    conversationId: 'conv_1',
    messageId: 'msg_2',
    type: 'text',
    text: '继续',
    timestamp: Date.now(),
  })
  assert.equal(second.session.sessionId, result.session.sessionId)
  await rm(dataDir, { recursive: true, force: true })
})

test('Message pipeline accepts iLink user ids with @ suffix', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pipeline-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const account = await platformStore.createAccount({ displayName: '主号', channel: 'wechat' })
  const stateStore = new StateStore(dataDir)
  await stateStore.load()
  const { pipeline } = buildAgentStack({
    platformStore,
    stateStore,
    gateway: { async generate() { return { content: '收到', model: 'deepseek-v4-pro' } } },
  })
  const result = await pipeline.processInbound({
    channel: 'wechat',
    accountId: account.accountId,
    userId: 'o9cq808sr5BmBNDdbe0mnbfCyYdA@im.wechat',
    conversationId: 'o9cq808sr5BmBNDdbe0mnbfCyYdA@im.wechat',
    messageId: 'msg_wechat_1',
    type: 'text',
    text: '在吗',
    timestamp: Date.now(),
  })
  assert.equal(result.reply.content.text, '收到')
  await rm(dataDir, { recursive: true, force: true })
})
