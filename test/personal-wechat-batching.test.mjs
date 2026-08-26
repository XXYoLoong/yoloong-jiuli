import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PersonalWechatWorkerManager } from '../src/channels/personal-wechat/worker-manager.mjs'
import { WechatObserver } from '../src/channels/personal-wechat/observer/wechat-observer.mjs'

const quietLogger = { info() {}, warn() {}, error() {} }

function workerHarness() {
  const routed = []
  const sent = []
  const account = {
    id: 'pwx_batch', loginStatus: 'online', mode: 'AGENT', replyRules: { groupReply: 'mention_only' },
  }
  const runtime = {
    platformStore: {
      getPersonalWechatAccount: () => account,
      getConversationAgentBinding: () => null,
      updatePersonalWechatAccount: async () => account,
    },
    personalWechat: { isV2RuntimeReadyForReply: async () => true },
    agentRouter: {
      async handle(message) {
        routed.push(message)
        return {
          response: {
            channelType: 'wechat_personal',
            accountId: message.accountId,
            conversationId: message.conversationId,
            type: 'text',
            text: '合并回复',
          },
        }
      },
    },
  }
  const executor = { async send(message, response) { sent.push({ message, response }) } }
  return {
    worker: new PersonalWechatWorkerManager({ runtime, executor, logger: quietLogger }),
    routed,
    sent,
  }
}

test('private continuous messages preserve receive order and create one Agent turn', async () => {
  const { worker, routed, sent } = workerHarness()
  const events = [
    { messageId: 'm1', conversationType: 'private', conversationId: 'c1', senderId: 'u1', senderName: '游龙', text: '记住 17' },
    { messageId: 'm2', conversationType: 'private', conversationId: 'c1', senderId: 'u1', senderName: '游龙', text: '再加 8' },
    { messageId: 'm3', conversationType: 'private', conversationId: 'c1', senderId: 'u1', senderName: '游龙', text: '只回复总和' },
  ]

  const result = await worker.handleObserverEvents('pwx_batch', events)

  assert.equal(routed.length, 1)
  assert.equal(sent.length, 1)
  assert.match(routed[0].text, /1\. 游龙：记住 17[\s\S]*2\. 游龙：再加 8[\s\S]*3\. 游龙：只回复总和/)
  assert.deepEqual(routed[0].raw.batch.messageIds, ['m1', 'm2', 'm3'])
  assert.deepEqual(result.processedMessageIds, ['m1', 'm2', 'm3'])
  assert.equal(worker.queues.size, 0)
})

test('group batch keeps non-mention context but replies only when at least one event mentions Ll', async () => {
  const { worker, routed, sent } = workerHarness()
  const events = [
    { messageId: 'g1', conversationType: 'group', conversationId: 'YoLoong', senderId: 'u1', senderName: '游龙', text: '上下文：数字 11', mentioned: false },
    { messageId: 'g2', conversationType: 'group', conversationId: 'YoLoong', senderId: 'u1', senderName: '游龙', text: '@Ll 再加 4', mentioned: true },
    { messageId: 'g3', conversationType: 'group', conversationId: 'YoLoong', senderId: 'u1', senderName: '游龙', text: '请只回复结果', mentioned: false },
  ]

  const result = await worker.handleObserverEvents('pwx_batch', events)

  assert.equal(routed.length, 1)
  assert.equal(sent.length, 1)
  assert.match(routed[0].text, /上下文：数字 11[\s\S]*@Ll 再加 4[\s\S]*请只回复结果/)
  assert.equal(routed[0].mentioned, true)
  assert.deepEqual(result.processedMessageIds, ['g1', 'g2', 'g3'])
})

test('non-mention group batch is observed and completed without Agent or send', async () => {
  const { worker, routed, sent } = workerHarness()
  const result = await worker.handleObserverEvents('pwx_batch', [
    { messageId: 'g1', conversationType: 'group', conversationId: 'YoLoong', senderId: 'u1', text: '普通群聊', mentioned: false },
    { messageId: 'g2', conversationType: 'group', conversationId: 'YoLoong', senderId: 'u2', text: '继续普通群聊', mentioned: false },
  ])

  assert.equal(routed.length, 0)
  assert.equal(sent.length, 0)
  assert.deepEqual(result.processedMessageIds, ['g1', 'g2'])
})

test('native observer commits its JSONL checkpoint only after a completed ordered batch', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'pwx-batch-checkpoint-'))
  const inbox = join(profile, 'inbox')
  await mkdir(inbox)
  const events = [
    { messageId: 'm1', conversationType: 'private', conversationId: 'c1', senderId: 'u1', text: 'one' },
    { messageId: 'm2', conversationType: 'private', conversationId: 'c1', senderId: 'u1', text: 'two' },
  ]
  const content = `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
  await writeFile(join(inbox, 'events.jsonl'), content, 'utf8')
  let instance = { instanceId: 'd1', mode: 'native', status: 'running', profilePath: profile, observeOffset: 0 }
  const processed = new Set()
  const batches = []
  const store = {
    getPersonalWechatAccount: () => ({ id: 'a1', loginStatus: 'online', desktopInstanceId: 'd1' }),
    appendObserverEvent: async () => {},
    hasProcessed: (key) => processed.has(key),
    markProcessed: async (key) => processed.add(key),
    updateDesktopInstance: async (_id, patch) => { instance = { ...instance, ...patch } },
  }
  const observer = new WechatObserver({
    store,
    instanceManager: { getInstance: () => instance },
    onMessages: async (_accountId, batch) => {
      batches.push(batch)
      return { processedMessageIds: batch.map((event) => event.messageId), transientMessageIds: [] }
    },
    batchWindowMs: 0,
    logger: quietLogger,
  })

  try {
    await observer.pollAccount('a1')
    assert.deepEqual(batches[0].map((event) => event.messageId), ['m1', 'm2'])
    assert.equal(instance.observeOffset, content.length)
    assert.equal(processed.size, 2)
  } finally {
    await rm(profile, { recursive: true, force: true })
  }
})

test('native observer retains its checkpoint when a batch is transient', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'pwx-batch-retry-'))
  const inbox = join(profile, 'inbox')
  await mkdir(inbox)
  const event = { messageId: 'm1', conversationType: 'private', conversationId: 'c1', senderId: 'u1', text: 'retry' }
  await writeFile(join(inbox, 'events.jsonl'), `${JSON.stringify(event)}\n`, 'utf8')
  let instance = { instanceId: 'd1', mode: 'native', status: 'running', profilePath: profile, observeOffset: 0 }
  const observer = new WechatObserver({
    store: {
      getPersonalWechatAccount: () => ({ id: 'a1', loginStatus: 'online', desktopInstanceId: 'd1' }),
      appendObserverEvent: async () => {},
      hasProcessed: () => false,
      markProcessed: async () => {},
      updateDesktopInstance: async (_id, patch) => { instance = { ...instance, ...patch } },
    },
    instanceManager: { getInstance: () => instance },
    onMessages: async () => ({ processedMessageIds: [], transientMessageIds: ['m1'] }),
    batchWindowMs: 0,
    logger: quietLogger,
  })

  try {
    await observer.pollAccount('a1')
    assert.equal(instance.observeOffset, 0)
  } finally {
    await rm(profile, { recursive: true, force: true })
  }
})
