import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { AgentRuntime } from '../src/agent-center/runtime/agent-runtime.mjs'
import { ConversationMemory } from '../src/agent-center/memory/conversation-memory.mjs'
import { StateStore } from '../src/state/state-store.mjs'
import { normalizeChannelMessage } from '../src/platform/message/channel-message.mjs'

test('AgentRuntime.run uses agent system prompt and model gateway', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-agent-runtime-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const agent = await platformStore.createAgent({ name: '九璃喵', systemPrompt: '你是九璃喵 Agent' })
  const stateStore = new StateStore(dataDir)
  await stateStore.load()

  let captured = null
  const runtime = new AgentRuntime({
    modelGateway: {
      async generate(request) {
        captured = request
        return { content: '喵', model: 'deepseek-v4-pro' }
      },
    },
    memory: new ConversationMemory(stateStore),
    store: platformStore,
  })

  const message = normalizeChannelMessage({
    id: 'msg_1',
    channelType: 'web',
    accountId: 'web_console',
    conversationType: 'private',
    conversationId: 'sess_1',
    senderId: 'sess_1',
    text: '你好',
    timestamp: Date.now(),
  })

  const result = await runtime.run(agent.agentId, message, { agent })
  assert.equal(result.content, '喵')
  assert.equal(captured.systemPrompt, '你是九璃喵 Agent')
  assert.equal(captured.messages.at(-1).content.includes('你好'), true)

  await rm(dataDir, { recursive: true, force: true })
})

test('AgentRuntime runs multi-step tool loop when model emits tool blocks', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-agent-runtime-tools-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const agent = await platformStore.createAgent({
    name: 'ToolAgent',
    systemPrompt: 'Use tools when needed',
    maxAgentSteps: 4,
    tools: ['echo'],
  })
  const stateStore = new StateStore(dataDir)
  await stateStore.load()

  let calls = 0
  const runtime = new AgentRuntime({
    modelGateway: {
      async generate(request) {
        calls += 1
        if (calls === 1) {
          return {
            content: '```tool\n{"tool":"echo","args":{"text":"ping"}}\n```',
            model: 'deepseek-v4-pro',
          }
        }
        return { content: 'pong: ping', model: 'deepseek-v4-pro' }
      },
    },
    memory: new ConversationMemory(stateStore),
    store: platformStore,
    toolRegistry: {
      resolveForAgent: () => [{ toolId: 'echo', name: 'Echo', description: 'echo', enabled: true }],
    },
  })

  const message = normalizeChannelMessage({
    id: 'msg_tool_1',
    channelType: 'web',
    accountId: 'web_console',
    conversationType: 'private',
    conversationId: 'sess_tool',
    senderId: 'sess_tool',
    text: 'test tool',
    timestamp: Date.now(),
  })

  const result = await runtime.run(agent.agentId, message, { agent })
  assert.equal(calls, 2)
  assert.equal(result.content, 'pong: ping')
  assert.ok(result.steps >= 3)

  await rm(dataDir, { recursive: true, force: true })
})
