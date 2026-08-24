import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { StateStore } from '../src/state/state-store.mjs'
import { normalizeChannelMessage } from '../src/platform/message/channel-message.mjs'
import { channelMessageFromClawbotInbound } from '../src/channels/wechat-ilink/channel-message-adapter.mjs'
import { buildAgentStack } from './helpers/agent-stack.mjs'

test('AgentRouter routes ChannelMessage through AgentRuntime with account binding', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-agent-router-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const account = await platformStore.createAccount({ displayName: '主号', channel: 'wechat' })
  const customAgent = await platformStore.createAgent({ name: '九璃喵', systemPrompt: '你是九璃喵' })
  await platformStore.bindAgentToAccount({ agentId: customAgent.agentId, accountId: account.accountId })

  const stateStore = new StateStore(dataDir)
  await stateStore.load()
  let capturedPrompt = ''
  const { agentRouter } = buildAgentStack({
    platformStore,
    stateStore,
    gateway: {
      async generate({ systemPrompt }) {
        capturedPrompt = systemPrompt
        return { content: '喵~', model: 'deepseek-v4-pro' }
      },
    },
  })

  const channelMessage = channelMessageFromClawbotInbound({
    messageId: 'msg_1',
    userId: 'wx_user_1',
    conversationId: 'wx_user_1',
    text: '你好',
    contextToken: 'ctx_1',
    timestamp: Date.now(),
  }, account.accountId)

  const { response, agent } = await agentRouter.handle(channelMessage)
  assert.equal(response.channelType, 'wechat_clawbot')
  assert.equal(response.text, '喵~')
  assert.equal(response.metadata.agentId, customAgent.agentId)
  assert.equal(agent.agentId, customAgent.agentId)
  assert.equal(capturedPrompt, '你是九璃喵')

  await rm(dataDir, { recursive: true, force: true })
})

test('AgentRouter honors explicit agentId override', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-agent-router-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const defaultAgent = await platformStore.createAgent({ name: '默认', systemPrompt: '默认人格' })
  const overrideAgent = await platformStore.createAgent({ name: '覆盖', systemPrompt: '覆盖人格' })
  await platformStore.bindAgentToAccount({ agentId: defaultAgent.agentId, accountId: 'web_console' })

  const stateStore = new StateStore(dataDir)
  await stateStore.load()
  let capturedPrompt = ''
  const { agentRouter } = buildAgentStack({
    platformStore,
    stateStore,
    gateway: {
      async generate({ systemPrompt }) {
        capturedPrompt = systemPrompt
        return { content: 'ok', model: 'deepseek-v4-pro' }
      },
    },
  })

  const channelMessage = normalizeChannelMessage({
    id: 'web_1',
    channelType: 'web',
    accountId: 'web_console',
    conversationType: 'private',
    conversationId: 'sess_1',
    senderId: 'sess_1',
    text: 'test',
    timestamp: Date.now(),
  })

  await agentRouter.handle(channelMessage, { agentId: overrideAgent.agentId })
  assert.equal(capturedPrompt, '覆盖人格')

  await rm(dataDir, { recursive: true, force: true })
})
