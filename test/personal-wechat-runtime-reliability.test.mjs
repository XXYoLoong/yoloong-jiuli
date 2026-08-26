import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PersonalWechatService } from '../src/channels/personal-wechat/service.mjs'
import { WechatObserver } from '../src/channels/personal-wechat/observer/wechat-observer.mjs'
import { PersonalWechatWorkerManager } from '../src/channels/personal-wechat/worker-manager.mjs'

const quietLogger = { info() {}, warn() {}, error() {} }

function serviceHarness({ account = null, instance = null, defaultAgent = null } = {}) {
  let currentAccount = account
  let currentInstance = instance
  let observerStarts = 0
  const store = {
    listPersonalWechatAccounts: () => currentAccount ? [currentAccount] : [],
    getPersonalWechatAccount: () => currentAccount,
    updatePersonalWechatAccount: async (_accountId, patch) => {
      currentAccount = { ...currentAccount, ...patch }
      return currentAccount
    },
    updateDesktopInstance: async (_instanceId, patch) => {
      currentInstance = { ...currentInstance, ...patch }
      return currentInstance
    },
    getAgent: () => null,
    getDefaultAgent: () => defaultAgent,
  }
  const instanceManager = {
    mode: currentInstance?.mode || 'mock',
    getInstance: () => currentInstance,
    getViewerInfo: () => ({ instanceId: currentInstance?.instanceId }),
    isInstanceHealthy: async () => currentInstance?.status === 'running',
    ensureInstanceRunning: async () => {
      currentInstance = { ...currentInstance, status: 'running', wechatStatus: 'login_required' }
      return currentInstance
    },
  }
  const observer = {
    start() { observerStarts += 1 },
    stop() {},
  }
  const service = new PersonalWechatService({
    store,
    instanceManager,
    observer,
    remoteView: {},
    logger: quietLogger,
  })
  return {
    service,
    getAccount: () => currentAccount,
    getInstance: () => currentInstance,
    getObserverStarts: () => observerStarts,
  }
}

test('listAccountsFresh is read-only by default and reconciles only when requested', async () => {
  const { service } = serviceHarness({
    account: { id: 'pwx_read', desktopInstanceId: 'desk_read', loginStatus: 'online' },
    instance: {
      instanceId: 'desk_read', mode: 'mock', status: 'running', wechatStatus: 'online',
    },
  })
  let reconciles = 0
  let uiProbes = 0
  service.reconcileAccountsThrottled = async () => { reconciles += 1 }
  service.isWechatUiReadyForAccount = async () => {
    uiProbes += 1
    return true
  }

  const readOnly = await service.listAccountsFresh()
  assert.equal(reconciles, 0)
  assert.equal(uiProbes, 0)
  assert.equal(readOnly[0].wechatReady, true)

  await service.listAccountsFresh({ reconcile: true })
  assert.equal(reconciles, 1)
  assert.equal(uiProbes, 1)
})

test('account listing hides stale history by default without deleting it', async () => {
  const accounts = [
    { id: 'pwx_current', desktopInstanceId: 'desk_current', loginStatus: 'online' },
    { id: 'pwx_pending', desktopInstanceId: 'desk_pending', loginStatus: 'login_required' },
    { id: 'pwx_stale_online', desktopInstanceId: 'desk_stale_online', loginStatus: 'online' },
    { id: 'pwx_stale_qr', desktopInstanceId: 'desk_stale_qr', loginStatus: 'login_required' },
    { id: 'pwx_v2_stopped', desktopInstanceId: 'desk_v2', loginStatus: 'online' },
  ]
  const instances = {
    desk_current: { instanceId: 'desk_current', status: 'running', wechatStatus: 'online' },
    desk_pending: { instanceId: 'desk_pending', status: 'running', wechatStatus: 'login_required' },
    desk_stale_online: { instanceId: 'desk_stale_online', status: 'stopped', wechatStatus: 'offline' },
    desk_stale_qr: { instanceId: 'desk_stale_qr', status: 'stopped', wechatStatus: 'offline' },
    desk_v2: { instanceId: 'desk_v2', status: 'stopped', wechatStatus: 'offline' },
  }
  const runtimeStates = {
    pwx_v2_stopped: { runtimeState: 'stopped', wechatState: 'authenticated' },
  }
  const service = new PersonalWechatService({
    store: {
      listPersonalWechatAccounts: () => accounts,
      getAgent: () => null,
      getDefaultAgent: () => null,
    },
    instanceManager: {
      mode: 'native',
      getInstance: (instanceId) => instances[instanceId] || null,
      getViewerInfo: () => null,
    },
    observer: { start() {}, stop() {} },
    remoteView: {},
    runtimeController: {
      isEnabled: (accountId) => accountId === 'pwx_v2_stopped',
      runtimeState: (accountId) => runtimeStates[accountId] || null,
      getPublicRemoteView: () => null,
    },
    logger: quietLogger,
  })
  service.getWechatReadyCached = async () => false

  const current = await service.listAccountsFresh({ light: true })
  assert.deepEqual(current.map((account) => account.id), ['pwx_current', 'pwx_pending', 'pwx_v2_stopped'])

  const status = service.getStatus()
  assert.deepEqual(status, {
    accounts: 3,
    online: 1,
    currentAccounts: 3,
    historicalAccounts: 2,
    totalAccounts: 5,
    mode: 'native',
  })

  const history = await service.listAccountsFresh({ light: true, includeHistory: true })
  assert.equal(history.length, 5)
  assert.deepEqual(service.getStatus({ includeHistory: true }), {
    accounts: 5,
    online: 1,
    currentAccounts: 3,
    historicalAccounts: 2,
    totalAccounts: 5,
    mode: 'native',
  })
})

test('pollLogin synchronizes an online desktop back to the account contract', async () => {
  const { service, getAccount, getObserverStarts } = serviceHarness({
    account: {
      id: 'pwx_1',
      desktopInstanceId: 'desk_1',
      loginStatus: 'login_required',
      displayName: '等待扫码',
      agentId: null,
    },
    instance: {
      instanceId: 'desk_1',
      mode: 'native',
      status: 'running',
      wechatStatus: 'online',
      displayName: '测试微信',
      detectedIdentity: 'wx_test',
    },
    defaultAgent: { agentId: 'agent_default' },
  })

  const result = await service.pollLogin('pwx_1')

  assert.equal(result.status, 'confirmed')
  assert.equal(result.account.loginStatus, 'online')
  assert.equal(result.account.agentId, 'agent_default')
  assert.equal(result.account.displayName, '测试微信')
  assert.equal(getAccount().detectedIdentity, 'wx_test')
  assert.equal(getObserverStarts(), 1)
})

test('resumeLoginSession restores mock desktop wechatStatus for an online account', async () => {
  const { service, getInstance } = serviceHarness({
    account: {
      id: 'pwx_resume',
      desktopInstanceId: 'desk_resume',
      loginStatus: 'online',
      displayName: '持久账号',
    },
    instance: {
      instanceId: 'desk_resume',
      mode: 'mock',
      status: 'stopped',
      wechatStatus: 'offline',
    },
  })

  const result = await service.resumeLoginSession('pwx_resume')

  assert.equal(getInstance().status, 'running')
  assert.equal(getInstance().wechatStatus, 'online')
  assert.equal(result.wechatStatus, 'online')
  assert.equal(result.wechatReady, true)
})

function observerHarness({ accounts, instances, appendObserverEvent = async () => {}, onMessage = null } = {}) {
  return new WechatObserver({
    store: {
      getPersonalWechatAccount: (accountId) => accounts[accountId],
      appendObserverEvent,
      updateDesktopInstance: async (instanceId, patch) => {
        instances[instanceId] = { ...instances[instanceId], ...patch }
        return instances[instanceId]
      },
    },
    instanceManager: { getInstance: (instanceId) => instances[instanceId] },
    onMessage,
    logger: quietLogger,
  })
}

test('observer scopes dedupe keys by account', async () => {
  const accounts = {
    a1: { id: 'a1', loginStatus: 'online', desktopInstanceId: 'd1' },
    a2: { id: 'a2', loginStatus: 'online', desktopInstanceId: 'd2' },
  }
  const instances = {
    d1: {
      instanceId: 'd1', mode: 'mock', status: 'running',
      mockInboundQueue: [{ messageId: 'same', conversationId: 'c1', senderId: 'u1' }],
    },
    d2: {
      instanceId: 'd2', mode: 'mock', status: 'running',
      mockInboundQueue: [{ messageId: 'same', conversationId: 'c2', senderId: 'u2' }],
    },
  }
  const handled = []
  const observer = observerHarness({
    accounts,
    instances,
    onMessage: async (accountId) => {
      handled.push(accountId)
      return { replied: true }
    },
  })

  await observer.pollAccount('a1')
  await observer.pollAccount('a2')

  assert.deepEqual(handled, ['a1', 'a2'])
  assert.equal(observer.seen.has('a1:same'), true)
  assert.equal(observer.seen.has('a2:same'), true)
})

test('observer always clears inflight after persistence failure', async () => {
  const accounts = { a1: { id: 'a1', loginStatus: 'online', desktopInstanceId: 'd1' } }
  const instances = {
    d1: {
      instanceId: 'd1', mode: 'mock', status: 'running',
      mockInboundQueue: [{ messageId: 'poison', conversationId: 'c1', senderId: 'u1' }],
    },
  }
  const observer = observerHarness({
    accounts,
    instances,
    appendObserverEvent: async () => { throw new Error('persist failed') },
  })

  await assert.rejects(() => observer.pollAccount('a1'), /persist failed/)
  assert.equal(observer.inflight.has('a1:poison'), false)
})

test('observer coalesces concurrent polls without overlap', async () => {
  const accounts = { a1: { id: 'a1', loginStatus: 'online', desktopInstanceId: 'd1' } }
  const instances = { d1: { instanceId: 'd1', mode: 'mock', status: 'running' } }
  const observer = observerHarness({ accounts, instances })
  let releaseFirst
  const firstGate = new Promise((resolve) => { releaseFirst = resolve })
  let calls = 0
  let active = 0
  let maxActive = 0
  observer.readInboundEvents = async () => {
    calls += 1
    active += 1
    maxActive = Math.max(maxActive, active)
    if (calls === 1) await firstGate
    active -= 1
    return []
  }

  const first = observer.pollAccount('a1')
  await Promise.resolve()
  const duplicates = [
    observer.pollAccount('a1'),
    observer.pollAccount('a1'),
    observer.pollAccount('a1'),
  ]
  releaseFirst()
  await Promise.all([first, ...duplicates])

  assert.equal(maxActive, 1)
  assert.equal(calls, 2)
  assert.equal(observer.pollStates.size, 0)
})

test('observer preserves a partial JSONL tail and resets offset after file rotation', async () => {
  const profilePath = await mkdtemp(join(tmpdir(), 'pwx-observer-jsonl-'))
  const inbox = join(profilePath, 'inbox')
  const inboxFile = join(inbox, 'events.jsonl')
  await mkdir(inbox)
  const instances = {
    d1: { instanceId: 'd1', mode: 'native', status: 'running', profilePath, observeOffset: 0 },
  }
  const accounts = { a1: { id: 'a1', loginStatus: 'online', desktopInstanceId: 'd1' } }
  const observer = observerHarness({ accounts, instances })

  try {
    const firstLine = `${JSON.stringify({ messageId: 'm1', text: '一'.repeat(80) })}\n`
    const partial = '{"messageId":"m2"'
    await writeFile(inboxFile, firstLine + partial, 'utf8')

    const first = await observer.readInboundEvents(instances.d1)
    assert.deepEqual(first.map((event) => event.messageId), ['m1'])
    assert.equal(instances.d1.observeOffset, firstLine.length)

    await appendFile(inboxFile, ',"text":"two"}\n', 'utf8')
    const second = await observer.readInboundEvents(instances.d1)
    assert.deepEqual(second.map((event) => event.messageId), ['m2'])

    await rename(inboxFile, `${inboxFile}.1`)
    await writeFile(inboxFile, `${JSON.stringify({ messageId: 'm3', text: '三'.repeat(120) })}\n`, 'utf8')
    const afterRotate = await observer.readInboundEvents(instances.d1)
    assert.deepEqual(afterRotate.map((event) => event.messageId), ['m3'])
  } finally {
    await rm(profilePath, { recursive: true, force: true })
  }
})

test('observer passes a bounded timeout to the native observe script', async () => {
  const profilePath = await mkdtemp(join(tmpdir(), 'pwx-observer-timeout-'))
  const previousScript = process.env.PERSONAL_WECHAT_OBSERVE_SCRIPT
  process.env.PERSONAL_WECHAT_OBSERVE_SCRIPT = '/tmp/observe.sh'
  const calls = []
  const observer = new WechatObserver({
    store: { updateDesktopInstance: async () => {} },
    instanceManager: {},
    logger: quietLogger,
    observeScriptTimeoutMs: 1234,
    execFileAsync: async (...args) => { calls.push(args) },
  })
  const instance = { instanceId: 'd1', mode: 'native', status: 'running', profilePath }

  try {
    await observer.readInboundEvents(instance)
    assert.equal(calls.length, 1)
    assert.equal(calls[0][2].timeout, 1234)
  } finally {
    if (previousScript === undefined) delete process.env.PERSONAL_WECHAT_OBSERVE_SCRIPT
    else process.env.PERSONAL_WECHAT_OBSERVE_SCRIPT = previousScript
    await rm(profilePath, { recursive: true, force: true })
  }
})

test('worker releases a per-conversation queue after the last task', async () => {
  const worker = new PersonalWechatWorkerManager({ runtime: {}, executor: {}, logger: quietLogger })
  const order = []
  let releaseFirst
  const firstGate = new Promise((resolve) => { releaseFirst = resolve })
  worker.processEvent = async (_accountId, event) => {
    order.push(`start:${event.messageId}`)
    if (event.messageId === 'm1') await firstGate
    order.push(`end:${event.messageId}`)
    return { replied: true }
  }

  const first = worker.handleObserverEvent('a1', { messageId: 'm1', conversationId: 'c1' })
  await Promise.resolve()
  const second = worker.handleObserverEvent('a1', { messageId: 'm2', conversationId: 'c1' })
  releaseFirst()
  await Promise.all([first, second])

  assert.deepEqual(order, ['start:m1', 'end:m1', 'start:m2', 'end:m2'])
  assert.equal(worker.queues.size, 0)
})

test('worker accepts authenticated V2 runtime readiness without AT-SPI semantics', async () => {
  let semanticChecks = 0
  const worker = new PersonalWechatWorkerManager({
    runtime: {
      personalWechat: {
        isV2RuntimeReadyForReply: async () => true,
        isWechatUiReadyForAccount: async () => {
          semanticChecks += 1
          return false
        },
      },
    },
    executor: {},
    logger: quietLogger,
  })

  assert.equal(await worker.ensureWechatReadyForReply({ id: 'pwx_v2' }), true)
  assert.equal(semanticChecks, 0)
})

test('V2 reply readiness uses SQL runtime display instead of legacy desktop display', async () => {
  const displays = []
  const service = new PersonalWechatService({
    store: {
      getPersonalWechatRuntimeState: () => ({
        desiredState: 'running', runtimeState: 'running', wechatState: 'authenticated', displayId: 200,
      }),
    },
    instanceManager: {
      getInstance: () => ({ status: 'running', displayId: ':90' }),
    },
    observer: { start() {}, stop() {} },
    remoteView: {},
    runtimeController: { enabled: true },
    logger: quietLogger,
  })
  service.isWechatOnDisplay = async (display) => {
    displays.push(display)
    return true
  }
  service.probeV2WechatSession = async () => 'ready'

  assert.equal(await service.isV2RuntimeReadyForReply({ id: 'pwx_v2', desktopInstanceId: 'desk_v2' }), true)
  assert.deepEqual(displays, [':200'])
})
