/**
 * Phase 16: PersonalWeChat POC Gate + cross-channel stability checks.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRuntime, createAppServer } from '../src/server.mjs'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { DesktopInstanceManager } from '../src/desktop/instance-manager.mjs'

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
  return { ok: response.ok, status: response.status, payload }
}

const mockGateway = {
  async generate() {
    return { content: 'POC 回复', model: 'deepseek-v4-pro' }
  },
}

test('POC Gate: PersonalWeChat end-to-end checklist', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-poc-gate-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true, gateway: mockGateway })
  const server = createAppServer(runtime)
  const base = await listen(server)

  const gate = {
    login: false,
    viewer: false,
    observer: false,
    executor: false,
    agentPipeline: false,
    groupMention: false,
    viewModeBlocks: false,
    manualSend: false,
    resume: false,
    overviewMetrics: false,
  }

  try {
    // 1. Login
    const login = await postJson(base, '/api/channels/personal-wechat/login')
    assert.equal(login.ok, true)
    const accountId = login.payload.account.id
    const confirm = await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/login/confirm`, {
      displayName: 'POC Gate',
    })
    assert.equal(confirm.payload.status, 'confirmed')
    gate.login = true

    // 2. Viewer frame
    const list = await (await fetch(`${base}/api/channels/personal-wechat`)).json()
    const frameUrl = list.accounts[0].viewer?.viewerUrl
    assert.ok(frameUrl)
    const frameRes = await fetch(`${base}${frameUrl}`)
    gate.viewer = frameRes.status === 200

    // 3. Observer records inject
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/observer/inject`, {
      text: 'POC 私聊',
      conversationType: 'private',
      conversationId: 'poc_private',
      senderId: 'poc_user',
    })
    await runtime.personalWechatObserver.pollAccount(accountId)
    const events = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/observer/events`)).json()
    gate.observer = events.events.some((e) => e.text === 'POC 私聊')

    // 4–5. Agent pipeline + executor outbound
    const outbound1 = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/outbound`)).json()
    gate.agentPipeline = outbound1.outbound.some((o) => o.text === 'POC 回复')
    gate.executor = gate.agentPipeline

    // 6. Group @ mention triggers reply
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/observer/inject`, {
      text: '@喵喵 POC群',
      conversationType: 'group',
      conversationId: 'poc_group',
      mentioned: true,
    })
    await runtime.personalWechatObserver.pollAccount(accountId)
    const outbound2 = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/outbound`)).json()
    gate.groupMention = outbound2.outbound.length > outbound1.outbound.length

    // 7. VIEW mode blocks auto reply
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/mode`, { mode: 'VIEW' })
    const beforeView = outbound2.outbound.length
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/observer/inject`, {
      text: 'VIEW 不应回复',
      conversationType: 'private',
      conversationId: 'poc_view',
      senderId: 'poc_view_user',
    })
    await runtime.personalWechatObserver.pollAccount(accountId)
    const outbound3 = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/outbound`)).json()
    gate.viewModeBlocks = outbound3.outbound.length === beforeView

    // 8. Manual send in MANUAL mode
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/mode`, { mode: 'MANUAL' })
    const manual = await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/send`, {
      conversationId: 'poc_manual',
      toUserId: 'poc_manual',
      text: 'POC 人工',
    })
    gate.manualSend = manual.ok && manual.payload.action?.manual === true

    // 9. Resume after restart
    const platformStore = runtime.platformStore
    const account = platformStore.getPersonalWechatAccount(accountId)
    const instanceId = account.desktopInstanceId
    await runtime.shutdown?.()
    await close(server)

    const desktopInstances = new DesktopInstanceManager({ store: platformStore, dataDir, mode: 'mock' })
    await desktopInstances.stopInstance(instanceId)
    const runtime2 = await buildRuntime({ dataDir, disableWorkers: true, platformStore })
    gate.resume = runtime2.personalWechatObserver.timers.has(accountId)
    runtime2.shutdown?.()

    // 10. Overview metrics include personal wechat
    const runtime3 = await buildRuntime({ dataDir, disableWorkers: true, platformStore })
    const server3 = createAppServer(runtime3)
    const base3 = await listen(server3)
    const overview = await (await fetch(`${base3}/api/overview`)).json()
    gate.overviewMetrics = typeof overview.metrics.personalWechatOnline === 'number'
    runtime3.shutdown?.()
    await close(server3)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }

  const failed = Object.entries(gate).filter(([, v]) => !v)
  assert.equal(failed.length, 0, `POC Gate failed: ${failed.map(([k]) => k).join(', ')}`)
  t.diagnostic(JSON.stringify(gate))
})
