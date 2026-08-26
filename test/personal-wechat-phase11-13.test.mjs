import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRuntime, createAppServer } from '../src/server.mjs'
import { evaluateReplyPolicy } from '../src/channels/personal-wechat/reply-policy.mjs'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { StateStore } from '../src/state/state-store.mjs'
import { buildAgentStack } from './helpers/agent-stack.mjs'
import { channelMessageFromPersonalObserver } from '../src/channels/personal-wechat/channel-message-adapter.mjs'

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`))
  })
}

function close(server) {
  return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
}

async function postJson(base, path, body = {}) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.message || `HTTP ${response.status}`)
  return payload
}

async function loginPersonalWechat(base) {
  const created = await postJson(base, '/api/channels/personal-wechat/login')
  const accountId = created.account.id
  await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/login/confirm`, {
    displayName: 'Agent 测试号',
  })
  return accountId
}

const mockGateway = {
  async generate() {
    return { content: '喵喵已收到', model: 'deepseek-v4-pro' }
  },
}

test('reply policy: private AGENT replies, group requires mention by default', () => {
  const account = { mode: 'AGENT' }
  assert.equal(evaluateReplyPolicy({
    account,
    event: { conversationType: 'private', mentioned: false },
  }).action, 'reply')

  assert.equal(evaluateReplyPolicy({
    account,
    event: { conversationType: 'group', mentioned: false },
  }).action, 'skip')

  assert.equal(evaluateReplyPolicy({
    account,
    event: { conversationType: 'group', mentioned: true },
  }).action, 'reply')
})

test('reply policy: VIEW and MANUAL never auto-reply', () => {
  const event = { conversationType: 'private', mentioned: false }
  assert.equal(evaluateReplyPolicy({ account: { mode: 'VIEW' }, event }).action, 'observe_only')
  assert.equal(evaluateReplyPolicy({ account: { mode: 'MANUAL' }, event }).action, 'observe_only')
})

test('reply policy: conversation binding rules can allow all group messages', () => {
  const policy = evaluateReplyPolicy({
    account: { mode: 'AGENT' },
    event: { conversationType: 'group', mentioned: false },
    conversationBinding: { agentId: 'agent_x', rules: { groupReply: 'all' } },
  })
  assert.equal(policy.action, 'reply')
})

test('personal wechat AGENT mode: private message flows through AgentRouter to executor', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-pipeline-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true, gateway: mockGateway })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const accountId = await loginPersonalWechat(base)

    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/observer/inject`, {
      text: '你好',
      conversationType: 'private',
      conversationId: 'wx_friend_1',
      senderId: 'wx_friend_1',
    })
    await runtime.personalWechatObserver.pollAccount(accountId)

    const outbound = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/outbound`)).json()
    assert.equal(outbound.outbound.length, 1)
    assert.equal(outbound.outbound[0].text, '喵喵已收到')
    assert.equal(outbound.outbound[0].toUserId, 'wx_friend_1')
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('personal wechat skips group messages without @mention', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-group-skip-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true, gateway: mockGateway })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const accountId = await loginPersonalWechat(base)

    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/observer/inject`, {
      text: '群里闲聊',
      conversationType: 'group',
      conversationId: 'dev_group',
      mentioned: false,
    })
    await runtime.personalWechatObserver.pollAccount(accountId)

    const outbound = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/outbound`)).json()
    assert.equal(outbound.outbound.length, 0)
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('personal wechat replies to group @mention', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-group-at-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true, gateway: mockGateway })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const accountId = await loginPersonalWechat(base)

    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/observer/inject`, {
      text: '@喵喵 帮忙',
      conversationType: 'group',
      conversationId: 'dev_group',
      mentioned: true,
    })
    await runtime.personalWechatObserver.pollAccount(accountId)

    const outbound = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/outbound`)).json()
    assert.equal(outbound.outbound.length, 1)
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('personal wechat VIEW mode does not send outbound', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-view-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true, gateway: mockGateway })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const accountId = await loginPersonalWechat(base)
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/mode`, { mode: 'VIEW' })

    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/observer/inject`, {
      text: '私聊',
      conversationType: 'private',
    })
    await runtime.personalWechatObserver.pollAccount(accountId)

    const outbound = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/outbound`)).json()
    assert.equal(outbound.outbound.length, 0)
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('AgentRouter resolves personal account agentId binding', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-bind-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const customAgent = await platformStore.createAgent({ name: '个人助手', systemPrompt: '个人微信人格' })
  const account = await platformStore.createPersonalWechatAccount({
    profileId: 'profile_test',
    desktopInstanceId: 'desk_test',
    loginStatus: 'online',
    agentId: customAgent.agentId,
    displayName: '测试',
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

  const channelMessage = channelMessageFromPersonalObserver({
    messageId: 'msg_pwx_1',
    conversationType: 'private',
    conversationId: 'wx_user',
    senderId: 'wx_user',
    text: 'hi',
  }, account.id)

  await agentRouter.handle(channelMessage)
  assert.equal(capturedPrompt, '个人微信人格')

  await rm(dataDir, { recursive: true, force: true })
})

test('PersonalWeChat group history is scoped to the conversation across senders', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-group-session-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const account = await platformStore.createPersonalWechatAccount({
    profileId: 'profile_group',
    desktopInstanceId: 'desk_group',
    loginStatus: 'online',
    displayName: '群会话测试',
  })
  const stateStore = new StateStore(dataDir)
  await stateStore.load()
  const { agentRouter } = buildAgentStack({
    platformStore,
    stateStore,
    gateway: { async generate() { return { content: 'ok', model: 'deepseek-v4-pro' } } },
  })

  const first = await agentRouter.handle(channelMessageFromPersonalObserver({
    messageId: 'group_sender_1',
    conversationType: 'group',
    conversationId: 'YoLoong',
    senderId: 'wx_sender_1',
    senderName: '成员一',
    text: '@Ll 第一条',
    mentioned: true,
  }, account.id))
  const second = await agentRouter.handle(channelMessageFromPersonalObserver({
    messageId: 'group_sender_2',
    conversationType: 'group',
    conversationId: 'YoLoong',
    senderId: 'wx_sender_2',
    senderName: '成员二',
    text: '@Ll 第二条',
    mentioned: true,
  }, account.id))

  assert.equal(first.session.sessionId, second.session.sessionId)
  assert.equal(first.session.channelUserId, 'group:YoLoong')
  await rm(dataDir, { recursive: true, force: true })
})

test('personal wechat conversation bindings API accepts pwx account ids', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-convbind-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const accountId = await loginPersonalWechat(base)
    const agent = (await (await fetch(`${base}/api/agents`)).json()).agents[0]

    const binding = await postJson(
      base,
      `/api/channels/personal-wechat/accounts/${accountId}/conversation-bindings`,
      {
        conversationId: 'dev_group',
        agentId: agent.agentId,
        conversationName: '开发群',
        rules: { groupReply: 'all' },
      },
    )
    assert.equal(binding.binding.conversationId, 'dev_group')
    assert.equal(binding.binding.rules.groupReply, 'all')
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})
