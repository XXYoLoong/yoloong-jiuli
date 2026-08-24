import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRuntime, createAppServer } from '../src/server.mjs'

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

function close(server) {
  return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
}

test('WeChat channel account APIs support create and login qr flow', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-wechat-api-'))
  const runtime = await buildRuntime({
    dataDir,
    disableWorkers: true,
    clientFactory: () => ({
      async getBotQrCode() {
        return { qrcode: 'qr_ticket_1', qrcodeImgContent: 'data:image/png;base64,abc' }
      },
      async getQrCodeStatus(qrcode) {
        assert.equal(qrcode, 'qr_ticket_1')
        return {
          status: 'confirmed',
          bot_token: 'bot_token_secret',
          ilink_bot_id: 'bot_123',
          ilink_user_id: 'user_owner_1',
          baseurl: 'https://ilinkai.weixin.qq.com',
        }
      },
    }),
  })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const createRes = await fetch(`${base}/api/channels/wechat/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: '游龙喵喵主号' }),
    })
    const created = await createRes.json()
    assert.equal(createRes.status, 201)
    const accountId = created.account.accountId

    const qrRes = await fetch(`${base}/api/channels/wechat/accounts/${accountId}/login/qr`, { method: 'POST' })
    const qr = await qrRes.json()
    assert.equal(qrRes.status, 200)
    assert.equal(qr.status, 'pending')
    assert.equal(qr.qrcode, 'qr_ticket_1')

    const statusRes = await fetch(`${base}/api/channels/wechat/accounts/${accountId}/login/status?sessionId=${qr.sessionId}`)
    const status = await statusRes.json()
    assert.equal(statusRes.status, 200)
    assert.equal(status.status, 'confirmed')
    assert.equal(status.account.status, 'connected')
    assert.equal(status.account.botId, 'bot_123')
    assert.equal(status.account.ownerUserId, 'user_owner_1')

    const patchRes = await fetch(`${base}/api/channels/wechat/accounts/${accountId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: '更新后的主号' }),
    })
    const patched = await patchRes.json()
    assert.equal(patchRes.status, 200)
    assert.equal(patched.account.displayName, '更新后的主号')

    const deleteRes = await fetch(`${base}/api/channels/wechat/accounts/${accountId}`, { method: 'DELETE' })
    const deleted = await deleteRes.json()
    assert.equal(deleteRes.status, 200)
    assert.equal(deleted.removed, true)

    const listRes = await fetch(`${base}/api/channels/wechat/accounts`)
    const listed = await listRes.json()
    assert.equal(listed.accounts.length, 0)
  } finally {
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('Agent APIs support create and account binding', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-agent-api-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const account = await runtime.platformStore.createAccount({ displayName: '测试号', channel: 'wechat' })
    const createRes = await fetch(`${base}/api/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'YoLoong Dev', systemPrompt: '你是开发助手' }),
    })
    const created = await createRes.json()
    assert.equal(createRes.status, 201)

    const bindRes = await fetch(`${base}/api/agents/${created.agent.agentId}/bind-account`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accountId: account.accountId }),
    })
    const binding = await bindRes.json()
    assert.equal(bindRes.status, 201)
    assert.equal(binding.binding.accountId, account.accountId)
  } finally {
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})
