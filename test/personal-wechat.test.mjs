import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRuntime, createAppServer } from '../src/server.mjs'
import { buildAgentSystemPrompt } from '../src/agent-center/agents/prompt-builder.mjs'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { DesktopInstanceManager } from '../src/desktop/instance-manager.mjs'
import { WechatObserver } from '../src/channels/personal-wechat/observer/wechat-observer.mjs'
import { PersonalWechatService } from '../src/channels/personal-wechat/service.mjs'
import { RemoteViewService } from '../src/desktop/remote-view.mjs'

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

test('prompt-builder merges promptSections into system prompt', () => {
  const prompt = buildAgentSystemPrompt({
    systemPrompt: 'fallback',
    promptSections: {
      systemPrompt: '你是喵喵',
      persona: '温柔助手',
      behaviorRules: '先确认再行动',
    },
  })
  assert.match(prompt, /你是喵喵/)
  assert.match(prompt, /【人格】/)
  assert.match(prompt, /温柔助手/)
  assert.match(prompt, /【行为规则】/)
})

test('personal wechat mock login → viewer frame → observer inject', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const created = await postJson(base, '/api/channels/personal-wechat/login')
    const accountId = created.account.id
    assert.ok(accountId)

    const confirmed = await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/login/confirm`, {
      displayName: '测试微信',
    })
    assert.equal(confirmed.status, 'confirmed')
    assert.equal(confirmed.account.loginStatus, 'online')

    const list = await (await fetch(`${base}/api/channels/personal-wechat`)).json()
    assert.equal(list.accounts.length, 1)
    assert.ok(list.accounts[0].viewer?.viewerUrl)

    const frameUrl = list.accounts[0].viewer.viewerUrl
    const frameRes = await fetch(`${base}${frameUrl}`)
    assert.equal(frameRes.status, 200)
    assert.match(frameRes.headers.get('content-type') || '', /image\/svg\+xml/)

    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/observer/inject`, {
      text: '你好喵喵',
      senderName: '测试好友',
    })
    await runtime.personalWechatObserver.pollAccount(accountId)

    const events = await (await fetch(`${base}/api/channels/personal-wechat/accounts/${accountId}/observer/events`)).json()
    assert.ok(events.events.length >= 1)
    assert.equal(events.events[0].text, '你好喵喵')
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('personal wechat resumes observer for online accounts after restart', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-resume-'))
  const platformStore = new PlatformStore(dataDir)
  await platformStore.load()
  const desktopInstances = new DesktopInstanceManager({ store: platformStore, dataDir, mode: 'mock' })
  const observer = new WechatObserver({ store: platformStore, instanceManager: desktopInstances })
  const remoteView = new RemoteViewService({ instanceManager: desktopInstances })
  new PersonalWechatService({
    store: platformStore,
    instanceManager: desktopInstances,
    observer,
    remoteView,
  })

  const instance = await desktopInstances.createInstance()
  await desktopInstances.startInstance(instance.instanceId)
  await desktopInstances.simulateScanConfirmed(instance.instanceId, { displayName: '持久账号' })
  const account = await platformStore.createPersonalWechatAccount({
    profileId: instance.profileId,
    desktopInstanceId: instance.instanceId,
    loginStatus: 'online',
    displayName: '持久账号',
  })
  await desktopInstances.stopInstance(instance.instanceId)

  const runtime = await buildRuntime({ dataDir, disableWorkers: true, platformStore })
  assert.ok(runtime.personalWechatObserver.timers.has(account.id))

  const resumed = desktopInstances.getInstance(instance.instanceId)
  assert.equal(resumed.status, 'running')
  assert.equal(resumed.wechatStatus, 'online')

  runtime.shutdown?.()
  await rm(dataDir, { recursive: true, force: true })
})

test('personal wechat mode switch and logout', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-pwx-mode-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const created = await postJson(base, '/api/channels/personal-wechat/login')
    const accountId = created.account.id
    await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/login/confirm`, { displayName: '模式测试' })

    const manual = await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/mode`, { mode: 'MANUAL' })
    assert.equal(manual.account.mode, 'MANUAL')

    const loggedOut = await postJson(base, `/api/channels/personal-wechat/accounts/${accountId}/logout`)
    assert.equal(loggedOut.removed, true)
    assert.equal(runtime.personalWechat.getAccount(accountId), null)
    assert.equal(runtime.personalWechatObserver.timers.has(accountId), false)
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})
