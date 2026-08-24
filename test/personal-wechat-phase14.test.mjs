import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRuntime, createAppServer } from '../src/server.mjs'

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
    displayName: '人工测试号',
  })
  return accountId
}

test('manual send works in MANUAL mode via executor', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-manual-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const accountId = await loginPersonalWechat(base)
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/mode`, { mode: 'MANUAL' })

    const sent = await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/send`, {
      conversationId: 'wx_friend_manual',
      toUserId: 'wx_friend_manual',
      text: '人工回复内容',
    })
    assert.equal(sent.sent, true)
    assert.equal(sent.action.text, '人工回复内容')
    assert.equal(sent.action.manual, true)

    const outbound = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/outbound`)).json()
    assert.ok(outbound.outbound.some((item) => item.text === '人工回复内容' && item.manual))
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('VIEW mode rejects manual send', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-view-send-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const accountId = await loginPersonalWechat(base)
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/mode`, { mode: 'VIEW' })

    const response = await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'wx_1',
        toUserId: 'wx_1',
        text: '不应发送',
      }),
    })
    assert.equal(response.status, 400)
    const payload = await response.json()
    assert.equal(payload.error, 'view_mode_no_send')
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('reply-rules API updates account group policy', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-rules-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const accountId = await loginPersonalWechat(base)
    const updated = await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/reply-rules`, {
      groupReply: 'all',
    })
    assert.equal(updated.account.replyRules.groupReply, 'all')
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})
