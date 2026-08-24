import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { StateStore } from '../src/state/state-store.mjs'
import { buildAgentStack } from './helpers/agent-stack.mjs'
import { ToolRegistry } from '../src/agent-center/tools/tool-registry.mjs'
import { channelMessageFromClawbotInbound } from '../src/channels/wechat-ilink/channel-message-adapter.mjs'

test('conversation binding overrides account-level agent binding', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-phase5-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const account = await platformStore.createAccount({ displayName: '主号', channel: 'wechat' })
  const defaultAgent = await platformStore.createAgent({ name: '默认', systemPrompt: '默认人格' })
  const groupAgent = await platformStore.createAgent({ name: '群助手', systemPrompt: '群聊人格' })
  await platformStore.bindAgentToAccount({ agentId: defaultAgent.agentId, accountId: account.accountId })
  await platformStore.setConversationAgentBinding({
    accountId: account.accountId,
    conversationId: 'dev_group_1',
    agentId: groupAgent.agentId,
    conversationName: '开发群',
  })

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

  const channelMessage = channelMessageFromClawbotInbound({
    messageId: 'msg_group_1',
    userId: 'wx_user_1',
    conversationId: 'dev_group_1',
    text: '群消息',
    contextToken: 'ctx_1',
    timestamp: Date.now(),
    metadata: { conversationType: 'group' },
  }, account.accountId)

  await agentRouter.handle(channelMessage)
  assert.equal(capturedPrompt, '群聊人格')

  await rm(dataDir, { recursive: true, force: true })
})

test('disabled conversation binding suppresses agent reply', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-phase5-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const account = await platformStore.createAccount({ displayName: '主号', channel: 'wechat' })
  await platformStore.createAgent({ name: '默认', systemPrompt: '默认人格' })
  await platformStore.setConversationAgentBinding({
    accountId: account.accountId,
    conversationId: 'muted_group',
    agentId: 'disabled',
    conversationName: '静音群',
  })

  const stateStore = new StateStore(dataDir)
  await stateStore.load()
  const { agentRouter } = buildAgentStack({
    platformStore,
    stateStore,
    gateway: { async generate() { return { content: '不应触发', model: 'deepseek-v4-pro' } } },
  })

  await assert.rejects(
    () => agentRouter.handle(channelMessageFromClawbotInbound({
      messageId: 'msg_muted',
      userId: 'wx_user_1',
      conversationId: 'muted_group',
      text: 'hi',
      contextToken: 'ctx',
      timestamp: Date.now(),
    }, account.accountId)),
    (error) => error.code === 'agent_not_bound',
  )

  await rm(dataDir, { recursive: true, force: true })
})

test('agent update creates version history and restore works', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-phase5-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const agent = await platformStore.createAgent({ name: '版本测试', systemPrompt: 'v1 prompt' })
  assert.equal(agent.version, 1)

  const updated = await platformStore.updateAgent(agent.agentId, { systemPrompt: 'v2 prompt' })
  assert.equal(updated.version, 2)
  assert.equal(updated.systemPrompt, 'v2 prompt')

  const versions = platformStore.listAgentVersions(agent.agentId)
  assert.equal(versions.length, 2)
  assert.equal(versions[0].version, 2)
  assert.equal(versions[1].config.systemPrompt, 'v1 prompt')

  const restored = await platformStore.restoreAgentVersion(agent.agentId, 1)
  assert.equal(restored.version, 3)
  assert.equal(restored.systemPrompt, 'v1 prompt')

  await rm(dataDir, { recursive: true, force: true })
})

test('tool registry resolves enabled tools for agent', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-phase5-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const agent = await platformStore.createAgent({
    name: '工具测试',
    tools: ['web.search'],
  })
  const registry = new ToolRegistry({ store: platformStore })
  const tools = registry.resolveForAgent(agent.agentId)
  assert.deepEqual(tools.map((item) => item.toolId), ['web.search'])

  await rm(dataDir, { recursive: true, force: true })
})
