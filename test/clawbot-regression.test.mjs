import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRuntime } from '../src/server.mjs'
import { WechatWorkerManager } from '../src/channels/wechat-ilink/worker-manager.mjs'
import { encryptSecret } from '../src/infrastructure/crypto/secret-box.mjs'

const secret = 'miaomiao-test-secret'

async function setupConnectedAccount(platformStore) {
  const account = await platformStore.createAccount({ displayName: '回归测试号', channel: 'wechat' })
  await platformStore.updateAccount(account.accountId, {
    status: 'connected',
    botId: 'bot_regression_1',
    botTokenEnc: encryptSecret('bot_token_test', secret),
    baseUrl: 'https://ilinkai.weixin.qq.com',
    connectedAt: Date.now(),
  })
  return platformStore.getAccount(account.accountId)
}

test('ClawBot worker delivers inbound message through AgentRouter and sends iLink reply', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-clawbot-regression-'))
  process.env.MIAOMIAO_SECRET = secret

  const sends = []
  const runtime = await buildRuntime({
    dataDir,
    disableWorkers: true,
    gateway: {
      async generate() {
        return { content: 'ClawBot 回归回复', model: 'deepseek-v4-pro' }
      },
    },
    ilinkClientFactory: () => ({
      async getUpdates() {
        return { cursor: 'cursor_2', timeoutMs: 1000, messages: [] }
      },
      async sendTextMessage(credentials, payload) {
        sends.push({ credentials, payload })
        return { clientId: 'send_1' }
      },
    }),
  })

  const account = await setupConnectedAccount(runtime.platformStore)
  const devAgent = await runtime.platformStore.createAgent({
    name: '回归 Agent',
    systemPrompt: '你是回归测试 Agent',
  })
  await runtime.platformStore.bindAgentToAccount({
    agentId: devAgent.agentId,
    accountId: account.accountId,
  })

  const worker = new WechatWorkerManager({
    runtime,
    accountService: runtime.wechatAccounts,
    logger: console,
  })

  await worker.handleInbound(account.accountId, {
    messageId: 'msg_regression_1',
    userId: 'wx_user_regression',
    conversationId: 'wx_user_regression',
    text: 'ping',
    contextToken: 'ctx_regression_1',
    timestamp: Date.now(),
    accountId: account.accountId,
    metadata: { contextToken: 'ctx_regression_1' },
  })

  assert.equal(sends.length, 1)
  assert.equal(sends[0].payload.toUserId, 'wx_user_regression')
  assert.equal(sends[0].payload.text, 'ClawBot 回归回复')
  assert.equal(sends[0].payload.contextToken, 'ctx_regression_1')

  const logs = runtime.platformStore.listMessageLogs({ limit: 50, offset: 0 })
  assert.equal(logs.items.some((item) => item.role === 'assistant' && item.content === 'ClawBot 回归回复'), true)

  await rm(dataDir, { recursive: true, force: true })
})

test('ClawBot worker respects allowed users whitelist', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-clawbot-regression-'))
  process.env.MIAOMIAO_SECRET = secret

  let sendCount = 0
  const runtime = await buildRuntime({
    dataDir,
    disableWorkers: true,
    gateway: { async generate() { return { content: '不应发送', model: 'deepseek-v4-pro' } } },
    ilinkClientFactory: () => ({
      async sendTextMessage() {
        sendCount += 1
        return { clientId: 'send_blocked' }
      },
    }),
  })

  const account = await setupConnectedAccount(runtime.platformStore)
  await runtime.platformStore.addAllowedUser(account.accountId, {
    channelUserId: 'allowed_user_only',
    nickname: '白名单用户',
  })

  const worker = new WechatWorkerManager({
    runtime,
    accountService: runtime.wechatAccounts,
    logger: console,
  })

  await worker.handleInbound(account.accountId, {
    messageId: 'msg_blocked_1',
    userId: 'stranger_user',
    conversationId: 'stranger_user',
    text: 'hello',
    contextToken: 'ctx_1',
    timestamp: Date.now(),
    accountId: account.accountId,
    metadata: { contextToken: 'ctx_1' },
  })

  assert.equal(sendCount, 0)
  await rm(dataDir, { recursive: true, force: true })
})

test('ClawBot pollOnce deduplicates processed messages', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-clawbot-regression-'))
  process.env.MIAOMIAO_SECRET = secret

  let handleCount = 0
  const runtime = await buildRuntime({
    dataDir,
    disableWorkers: true,
    gateway: { async generate() { return { content: 'ok', model: 'deepseek-v4-pro' } } },
    ilinkClientFactory: () => ({
      async getUpdates() {
        return {
          cursor: 'next_cursor',
          timeoutMs: 1000,
          messages: [{
            message_id: 'dup_msg_1',
            from_user_id: 'wx_dup_user',
            session_id: 'wx_dup_user',
            context_token: 'ctx_dup',
            create_time_ms: Date.now(),
            item_list: [{ type: 1, text_item: { text: '重复消息' } }],
          }],
        }
      },
      async sendTextMessage() {
        handleCount += 1
        return { clientId: 'send_dup' }
      },
    }),
  })

  const account = await setupConnectedAccount(runtime.platformStore)
  await runtime.platformStore.markProcessed('dup_msg_1', account.accountId)

  const worker = new WechatWorkerManager({
    runtime,
    accountService: runtime.wechatAccounts,
    logger: console,
  })

  await worker.pollOnce(account.accountId)
  assert.equal(handleCount, 0)

  await rm(dataDir, { recursive: true, force: true })
})

test('ClawBot login QR and status flow remains available after AgentCenter extraction', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-clawbot-regression-'))
  const runtime = await buildRuntime({
    dataDir,
    disableWorkers: true,
    clientFactory: () => ({
      async getBotQrCode() {
        return { qrcode: 'qr_regression', qrcodeImgContent: 'data:image/png;base64,abc' }
      },
      async getQrCodeStatus(qrcode) {
        return {
          status: 'confirmed',
          bot_token: 'token_regression',
          ilink_bot_id: 'bot_reg',
          ilink_user_id: 'owner_reg',
          baseurl: 'https://ilinkai.weixin.qq.com',
        }
      },
    }),
  })

  const account = await runtime.wechatAccounts.createAccount({ displayName: 'QR 回归账号' })
  const login = await runtime.wechatAccounts.startLogin(account.accountId)
  assert.equal(login.status, 'pending')
  assert.equal(login.qrcode, 'qr_regression')

  const status = await runtime.wechatAccounts.pollLogin(login.sessionId)
  assert.equal(status.status, 'confirmed')
  assert.equal(status.account.status, 'connected')
  assert.equal(status.account.botId, 'bot_reg')

  await rm(dataDir, { recursive: true, force: true })
})
