import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parsePersonalWechatV2Allowlist,
  SystemdPersonalWechatRuntimeController,
} from '../src/channels/personal-wechat/runtime-controller.mjs'
import { PersonalWechatService } from '../src/channels/personal-wechat/service.mjs'
import { DesktopInstanceManager } from '../src/desktop/instance-manager.mjs'
import { RemoteViewService } from '../src/desktop/remote-view.mjs'
import { authorizeVncViewer } from '../src/desktop/vnc-websocket-proxy.mjs'
import { handlePersonalWechatApi } from '../src/api/personal-wechat.mjs'

const quietLogger = { info() {}, warn() {}, error() {} }

function controllerHarness({ enabled = true, allowed = ['pwx_1'] } = {}) {
  const accounts = {
    pwx_1: { id: 'pwx_1', desktopInstanceId: 'desk_1', loginStatus: 'online' },
    pwx_2: { id: 'pwx_2', desktopInstanceId: 'desk_2', loginStatus: 'online' },
  }
  const instances = {
    desk_1: {
      instanceId: 'desk_1', mode: 'native', status: 'running', wechatStatus: 'online',
      viewerToken: 'token-1', vncPort: 5991,
    },
    desk_2: {
      instanceId: 'desk_2', mode: 'native', status: 'running', wechatStatus: 'online',
      viewerToken: 'token-2', vncPort: 5992,
    },
  }
  const runtimeStates = {
    pwx_1: {
      accountId: 'pwx_1', desiredState: 'stopped', runtimeState: 'unknown',
      wechatState: 'authenticated', bridgeState: 'unknown', remoteViewState: 'detached',
      remoteTransport: 'xpra', remotePort: 6201, displayId: 201,
      runtimeGeneration: 0, lastError: null,
    },
    pwx_2: {
      accountId: 'pwx_2', desiredState: 'running', runtimeState: 'unknown',
      wechatState: 'authenticated', bridgeState: 'unknown', remoteViewState: 'detached',
      remoteTransport: 'xpra', remotePort: 6202, displayId: 202,
      runtimeGeneration: 0, lastError: null,
    },
  }
  const store = {
    getPersonalWechatAccount: (accountId) => accounts[accountId] || null,
    getPersonalWechatRuntimeState: (accountId) => runtimeStates[accountId] || null,
    setPersonalWechatDesiredState: async (accountId, desiredState, { incrementGeneration }) => {
      runtimeStates[accountId] = {
        ...runtimeStates[accountId],
        desiredState,
        runtimeGeneration: runtimeStates[accountId].runtimeGeneration + (incrementGeneration ? 1 : 0),
      }
      return runtimeStates[accountId]
    },
    updatePersonalWechatRuntimeObservation: async (accountId, patch) => {
      runtimeStates[accountId] = { ...runtimeStates[accountId], ...patch }
      return runtimeStates[accountId]
    },
  }
  const instanceManager = {
    getInstance: (instanceId) => instances[instanceId] || null,
    getViewerInfo: (instanceId) => ({ viewerUrl: `/viewer/${instanceId}` }),
    getAuthorizedViewerInfo: (instanceId, token) => {
      const instance = instances[instanceId]
      if (!token || token !== instance.viewerToken) {
        const error = new Error('Viewer Token 无效')
        error.status = 403
        error.code = 'invalid_viewer_token'
        throw error
      }
      return { novncUrl: `/novnc/${instanceId}` }
    },
  }
  const unitState = { desktop: 'inactive', bridge: 'inactive' }
  const calls = []
  const execFileAsync = async (command, args) => {
    calls.push({ command, args: [...args] })
    if (command === 'sudo') {
      const action = args[1]
      if (action === 'start' || action === 'restart') {
        unitState.desktop = 'active'
        unitState.bridge = 'active'
      } else if (action === 'stop') {
        unitState.desktop = 'inactive'
        unitState.bridge = 'inactive'
      }
      return { stdout: '' }
    }
    const unit = args[1]
    const activeState = unit.includes('desktop') ? unitState.desktop : unitState.bridge
    return {
      stdout: `ActiveState=${activeState}\nSubState=${activeState === 'active' ? 'running' : 'dead'}\nMainPID=${activeState === 'active' ? 123 : 0}\nNRestarts=0\n`,
    }
  }
  const controller = new SystemdPersonalWechatRuntimeController({
    store,
    instanceManager,
    enabled,
    allowedAccounts: new Set(allowed),
    execFileAsync,
    logger: quietLogger,
  })
  return { controller, store, accounts, instances, runtimeStates, calls }
}

test('V2 allowlist parser accepts only explicit safe pwx account ids', () => {
  assert.deepEqual(
    [...parsePersonalWechatV2Allowlist('pwx_1, pwx_test-2 invalid desk_1')],
    ['pwx_1', 'pwx_test-2'],
  )
})

test('runtime status and attach info are read-only and never invoke the control helper', async () => {
  const { controller, calls } = controllerHarness()

  const status = await controller.status('pwx_1')
  assert.equal(status.enabled, true)
  assert.equal(status.runtimeState, 'stopped')
  assert.equal(calls.filter((call) => call.command === 'sudo').length, 0)

  const attach = await controller.attachInfo('pwx_1', 'token-1')
  assert.equal(attach.transport, 'xpra')
  assert.equal(attach.viewerUrl, null)
  const attachUrl = new URL(attach.gatewayPath, 'https://jiuli.test')
  assert.equal(attachUrl.searchParams.get('token'), 'token-1')
  assert.equal(attachUrl.searchParams.get('override_width'), '1280')
  assert.equal(attachUrl.searchParams.get('floating_menu'), 'false')
  assert.equal(attachUrl.searchParams.get('clipboard'), 'false')
  assert.equal(calls.filter((call) => call.command === 'sudo').length, 0)

  await assert.rejects(
    () => controller.attachInfo('pwx_1', ''),
    (error) => error.code === 'invalid_viewer_token',
  )
  assert.equal(calls.filter((call) => call.command === 'sudo').length, 0)
})

test('runtime actions use only the constrained helper and persist desired state', async () => {
  const { controller, runtimeStates, calls } = controllerHarness()

  const started = await controller.start('pwx_1')
  assert.equal(started.runtimeState, 'running')
  assert.equal(runtimeStates.pwx_1.desiredState, 'running')
  assert.equal(runtimeStates.pwx_1.runtimeGeneration, 1)

  await controller.restart('pwx_1')
  assert.equal(runtimeStates.pwx_1.runtimeGeneration, 2)

  const stopped = await controller.stop('pwx_1')
  assert.equal(stopped.runtimeState, 'stopped')
  assert.equal(runtimeStates.pwx_1.desiredState, 'stopped')

  const helperCalls = calls.filter((call) => call.command === 'sudo')
  assert.deepEqual(helperCalls.map((call) => call.args.slice(1)), [
    ['start', 'pwx_1'],
    ['restart', 'pwx_1'],
    ['stop', 'pwx_1'],
  ])
  assert.equal(helperCalls.every((call) => call.args[0] === '/usr/local/sbin/jiuli-pwx-runtime-ctl'), true)
})

test('runtime actions reject accounts outside the explicit allowlist', async () => {
  const { controller, calls } = controllerHarness()
  await assert.rejects(
    () => controller.start('pwx_2'),
    (error) => error.code === 'personal_runtime_v2_not_enabled',
  )
  assert.equal(calls.length, 0)
})

test('V2 startup resumes only allowlisted online accounts with desiredState running', async () => {
  const accounts = [
    { id: 'pwx_run', loginStatus: 'online' },
    { id: 'pwx_stopped', loginStatus: 'online' },
    { id: 'pwx_not_allowed', loginStatus: 'online' },
    { id: 'pwx_offline', loginStatus: 'offline' },
  ]
  const states = {
    pwx_run: { desiredState: 'running' },
    pwx_stopped: { desiredState: 'stopped' },
    pwx_not_allowed: { desiredState: 'running' },
    pwx_offline: { desiredState: 'running' },
  }
  const resumed = []
  const observed = []
  const runtimeController = {
    enabled: true,
    isEnabled: (accountId) => accountId === 'pwx_run' || accountId === 'pwx_stopped' || accountId === 'pwx_offline',
    ensureRunning: async (accountId) => { resumed.push(accountId) },
  }
  const service = new PersonalWechatService({
    store: {
      listPersonalWechatAccounts: () => accounts,
      getPersonalWechatRuntimeState: (accountId) => states[accountId],
    },
    instanceManager: {},
    observer: { start(accountId) { observed.push(accountId) }, stop() {} },
    remoteView: {},
    runtimeController,
    logger: quietLogger,
  })

  await service.resumeOnlineAccounts()
  assert.deepEqual(resumed, ['pwx_run'])
  assert.deepEqual(observed, ['pwx_run'])
})

test('V2 reconcile never invokes the legacy Desktop manager for an allowlisted account', async () => {
  let legacyCalls = 0
  let observerStarts = 0
  const account = { id: 'pwx_run', loginStatus: 'online', desktopInstanceId: 'desk_old' }
  const service = new PersonalWechatService({
    store: {
      listPersonalWechatAccounts: () => [account],
      getPersonalWechatRuntimeState: () => ({ desiredState: 'running', runtimeState: 'running' }),
    },
    instanceManager: {
      getInstance() { legacyCalls += 1; return null },
      isInstanceHealthy() { legacyCalls += 1; return false },
    },
    observer: { start() { observerStarts += 1 }, stop() {} },
    remoteView: {},
    runtimeController: { enabled: true, isEnabled: () => true },
    logger: quietLogger,
  })

  await service.reconcileAccounts()
  assert.equal(legacyCalls, 0)
  assert.equal(observerStarts, 1)
})

test('V2 account list builds Xpra remoteView from persisted state without probing or starting runtime', async () => {
  const { controller, store, accounts, calls } = controllerHarness()
  store.listPersonalWechatAccounts = () => [accounts.pwx_1, accounts.pwx_2]
  store.getAgent = () => null
  store.getDefaultAgent = () => null
  const service = new PersonalWechatService({
    store,
    instanceManager: controller.instanceManager,
    observer: { start() {}, stop() {} },
    remoteView: {},
    runtimeController: controller,
    logger: quietLogger,
  })

  const listed = await service.listAccountsFresh({ light: true })
  assert.equal(listed[0].runtime.runtimeState, 'unknown')
  assert.equal(listed[0].runtime.wechatState, 'authenticated')
  assert.equal(listed[0].runtime.enabled, true)
  assert.deepEqual(listed[0].remoteView, {
    transport: 'xpra',
    url: '/api/channels/personal-wechat/accounts/pwx_1/remote-view/session/?token=token-1&override_width=1280&floating_menu=false&keyboard=false&clipboard=false&printing=false&file_transfer=false&remote_logging=false',
  })
  assert.equal(listed[1].remoteView, null)
  assert.equal(calls.length, 0)
})

test('viewer HTTP and WS authorization reject missing or mismatched tokens', () => {
  const instance = {
    instanceId: 'desk_1', mode: 'mock', status: 'running', wechatStatus: 'online',
    viewerToken: 'secret',
  }
  const store = { getDesktopInstance: () => instance }
  const manager = new DesktopInstanceManager({ store, dataDir: '.', mode: 'mock' })
  const remoteView = new RemoteViewService({ instanceManager: manager })

  assert.throws(
    () => remoteView.renderFrame('desk_1', ''),
    (error) => error.code === 'invalid_viewer_token' && error.status === 403,
  )
  assert.throws(
    () => manager.getAuthorizedViewerInfo('desk_1', 'wrong'),
    (error) => error.code === 'invalid_viewer_token' && error.status === 403,
  )
  assert.throws(
    () => authorizeVncViewer(manager, 'desk_1', ''),
    (error) => error.code === 'invalid_viewer_token' && error.status === 403,
  )
  assert.equal(authorizeVncViewer(manager, 'desk_1', 'secret'), instance)
})

function apiResponse() {
  return {
    status: null,
    payload: null,
    writableEnded: false,
    writeHead(status) { this.status = status },
    end(body) {
      this.payload = body ? JSON.parse(body) : null
      this.writableEnded = true
    },
  }
}

test('PersonalWeChat list API stays read-only and runtime API dispatch is explicit', async () => {
  const listCalls = []
  const actionCalls = []
  const runtime = {
    personalWechat: {
      getStatus: () => ({ accounts: 0 }),
      listAccountsFresh: async (options) => { listCalls.push(options); return [] },
      getRuntimeStatus: async (accountId) => { actionCalls.push(['status', accountId]); return { accountId } },
      startRuntime: async (accountId) => { actionCalls.push(['start', accountId]); return { accountId } },
    },
  }

  const listResponse = apiResponse()
  await handlePersonalWechatApi(
    runtime,
    { method: 'GET' },
    listResponse,
    new URL('http://localhost/api/channels/personal-wechat'),
  )
  assert.deepEqual(listCalls, [{ light: false, includeHistory: false }])
  assert.equal('reconcile' in listCalls[0], false)

  const historyResponse = apiResponse()
  await handlePersonalWechatApi(
    runtime,
    { method: 'GET' },
    historyResponse,
    new URL('http://localhost/api/channels/personal-wechat?light=1&includeHistory=1'),
  )
  assert.deepEqual(listCalls[1], { light: true, includeHistory: true })

  const statusResponse = apiResponse()
  await handlePersonalWechatApi(
    runtime,
    { method: 'GET' },
    statusResponse,
    new URL('http://localhost/api/channels/personal-wechat/accounts/pwx_1/runtime'),
  )
  const startResponse = apiResponse()
  await handlePersonalWechatApi(
    runtime,
    { method: 'POST' },
    startResponse,
    new URL('http://localhost/api/channels/personal-wechat/accounts/pwx_1/runtime/start'),
  )
  assert.deepEqual(actionCalls, [['status', 'pwx_1'], ['start', 'pwx_1']])
})
