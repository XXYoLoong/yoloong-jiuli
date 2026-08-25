import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { AppError } from '../../shared/validation.mjs'
import {
  buildXpraGatewayUrl,
  isAllowedXpraLoopbackPort,
} from '../../desktop/xpra-gateway.mjs'

const defaultExecFileAsync = promisify(execFile)
const ACCOUNT_ID_PATTERN = /^pwx_[A-Za-z0-9-]+$/

export function parsePersonalWechatV2Allowlist(value = '') {
  return new Set(
    String(value || '')
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter((item) => ACCOUNT_ID_PATTERN.test(item)),
  )
}

function parseSystemdShow(stdout = '') {
  const values = {}
  for (const line of String(stdout).split('\n')) {
    const separator = line.indexOf('=')
    if (separator < 0) continue
    values[line.slice(0, separator)] = line.slice(separator + 1)
  }
  return {
    activeState: values.ActiveState || 'unknown',
    subState: values.SubState || 'unknown',
    mainPid: Number(values.MainPID || 0),
    restarts: Number(values.NRestarts || 0),
  }
}

function runtimeStateFromUnit(unit) {
  if (unit.activeState === 'active') return 'running'
  if (unit.activeState === 'activating' || unit.activeState === 'reloading') return 'starting'
  if (unit.activeState === 'failed') return 'failed'
  if (unit.activeState === 'inactive' || unit.activeState === 'deactivating') return 'stopped'
  return 'unknown'
}

function bridgeStateFromUnit(unit) {
  if (unit.activeState === 'active') return 'healthy'
  if (unit.activeState === 'activating' || unit.activeState === 'reloading') return 'starting'
  if (unit.activeState === 'failed') return 'failed'
  if (unit.activeState === 'inactive' || unit.activeState === 'deactivating') return 'stopped'
  return 'unknown'
}

export class SystemdPersonalWechatRuntimeController {
  constructor({
    store,
    instanceManager,
    enabled = false,
    allowedAccounts = new Set(),
    helperPath = '/usr/local/sbin/jiuli-pwx-runtime-ctl',
    sudoBin = 'sudo',
    systemctlBin = 'systemctl',
    defaultRemoteTransport = 'xpra',
    execFileAsync = defaultExecFileAsync,
    logger = console,
  }) {
    this.store = store
    this.instanceManager = instanceManager
    this.enabled = Boolean(enabled)
    this.allowedAccounts = allowedAccounts instanceof Set
      ? allowedAccounts
      : parsePersonalWechatV2Allowlist(allowedAccounts)
    this.helperPath = helperPath
    this.sudoBin = sudoBin
    this.systemctlBin = systemctlBin
    this.defaultRemoteTransport = defaultRemoteTransport
    this.execFileAsync = execFileAsync
    this.logger = logger
  }

  isEnabled(accountId) {
    return this.enabled && this.allowedAccounts.has(accountId)
  }

  assertAccount(accountId) {
    if (!ACCOUNT_ID_PATTERN.test(String(accountId || ''))) {
      throw new AppError('PersonalWeChat Account ID 无效', 400, 'invalid_personal_account_id')
    }
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    return account
  }

  assertEnabled(accountId) {
    const account = this.assertAccount(accountId)
    if (!this.isEnabled(accountId)) {
      throw new AppError('该账号未启用 PersonalWeChat Runtime V2', 409, 'personal_runtime_v2_not_enabled')
    }
    return account
  }

  desktopUnit(accountId) {
    return `personal-wechat-desktop@${accountId}.service`
  }

  bridgeUnit(accountId) {
    return `personal-wechat-bridge@${accountId}.service`
  }

  async readUnit(unitName) {
    try {
      const { stdout } = await this.execFileAsync(this.systemctlBin, [
        'show', unitName,
        '--property=ActiveState',
        '--property=SubState',
        '--property=MainPID',
        '--property=NRestarts',
        '--no-pager',
      ], { timeout: 10_000 })
      return { unit: unitName, ...parseSystemdShow(stdout), error: null }
    } catch (error) {
      return {
        unit: unitName,
        activeState: 'unknown',
        subState: 'unknown',
        mainPid: 0,
        restarts: 0,
        error: error.message,
      }
    }
  }

  runtimeState(accountId) {
    return this.store.getPersonalWechatRuntimeState?.(accountId) || {
      accountId,
      desiredState: 'stopped',
      runtimeState: 'unknown',
      wechatState: 'unknown',
      bridgeState: 'unknown',
      remoteViewState: 'detached',
      remoteTransport: null,
      remotePort: null,
      displayId: null,
      runtimeGeneration: 0,
      lastHeartbeatAt: null,
      lastError: null,
    }
  }

  async status(accountId) {
    this.assertAccount(accountId)
    const persisted = this.runtimeState(accountId)
    if (!this.isEnabled(accountId)) {
      return { ...persisted, accountId, enabled: false, units: null }
    }
    const [desktop, bridge] = await Promise.all([
      this.readUnit(this.desktopUnit(accountId)),
      this.readUnit(this.bridgeUnit(accountId)),
    ])
    return {
      ...persisted,
      accountId,
      enabled: true,
      runtimeState: runtimeStateFromUnit(desktop),
      bridgeState: bridgeStateFromUnit(bridge),
      units: { desktop, bridge },
    }
  }

  async invokeControl(action, accountId) {
    await this.execFileAsync(this.sudoBin, [this.helperPath, action, accountId], { timeout: 60_000 })
  }

  async updateObservationFromStatus(accountId, status, lastError = null) {
    if (!this.store.updatePersonalWechatRuntimeObservation) return status
    await this.store.updatePersonalWechatRuntimeObservation(accountId, {
      runtimeState: status.runtimeState,
      bridgeState: status.bridgeState,
      lastError,
    })
    return { ...status, ...this.runtimeState(accountId) }
  }

  async runAction(action, accountId, { preserveDesired = false } = {}) {
    this.assertEnabled(accountId)
    const current = this.runtimeState(accountId)
    if (!preserveDesired) {
      const desiredState = action === 'stop' ? 'stopped' : 'running'
      const incrementGeneration = action === 'restart'
        || (action === 'start' && current.desiredState !== 'running')
      await this.store.setPersonalWechatDesiredState(accountId, desiredState, { incrementGeneration })
    } else if (current.desiredState !== 'running') {
      throw new AppError('Runtime desired state 不是 running', 409, 'runtime_not_desired')
    }

    try {
      await this.invokeControl(action, accountId)
      const observed = await this.status(accountId)
      return this.updateObservationFromStatus(accountId, observed, null)
    } catch (error) {
      if (this.store.updatePersonalWechatRuntimeObservation) {
        await this.store.updatePersonalWechatRuntimeObservation(accountId, {
          runtimeState: 'failed',
          bridgeState: 'unknown',
          lastError: error.message,
        })
      }
      this.logger.error('personal_wechat_runtime_control_failed', {
        accountId,
        action,
        error: error.message,
      })
      throw new AppError(`PersonalWeChat Runtime ${action} 失败`, 503, `runtime_${action}_failed`)
    }
  }

  start(accountId) {
    return this.runAction('start', accountId)
  }

  stop(accountId) {
    return this.runAction('stop', accountId)
  }

  restart(accountId) {
    return this.runAction('restart', accountId)
  }

  ensureRunning(accountId) {
    return this.runAction('start', accountId, { preserveDesired: true })
  }

  getPublicRemoteView(account, instance = null) {
    if (!account || !this.isEnabled(account.id)) return null
    const runtime = this.runtimeState(account.id)
    if (runtime.remoteTransport !== 'xpra' || !isAllowedXpraLoopbackPort(runtime.remotePort)) return null
    const desktop = instance || this.instanceManager.getInstance(account.desktopInstanceId)
    if (!desktop?.viewerToken) return null
    return {
      transport: 'xpra',
      url: buildXpraGatewayUrl(account.id, desktop.viewerToken),
    }
  }

  async attachInfo(accountId, token) {
    const account = this.assertEnabled(accountId)
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
    const viewer = this.instanceManager.getAuthorizedViewerInfo(instance.instanceId, token)
    const runtime = await this.status(accountId)
    const transport = runtime.remoteTransport || this.defaultRemoteTransport
    return {
      accountId,
      instanceId: instance.instanceId,
      transport,
      runtime,
      viewerUrl: transport === 'novnc' ? viewer.novncUrl : null,
      gatewayPath: transport === 'xpra'
        ? buildXpraGatewayUrl(accountId, token)
        : null,
      url: transport === 'xpra' ? buildXpraGatewayUrl(accountId, token) : viewer.novncUrl,
    }
  }
}
