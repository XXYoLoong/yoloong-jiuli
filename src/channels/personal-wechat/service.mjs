import { AppError, cleanText } from '../../shared/validation.mjs'
import { buildWechatDesktopEnv } from './wechat-desktop-env.mjs'

/**
 * PersonalWeChat channel orchestration: desktop, login, observer, viewer.
 */
export class PersonalWechatService {
  constructor({
    store,
    instanceManager,
    observer,
    remoteView,
    executor = null,
    runtimeController = null,
    logger = console,
  }) {
    this.store = store
    this.instanceManager = instanceManager
    this.observer = observer
    this.remoteView = remoteView
    this.executor = executor
    this.runtimeController = runtimeController
    this.logger = logger
    this.reconcileState = { lastAt: 0, intervalMs: 120_000 }
    this.wechatReadyCache = new Map()
    this.wechatLaunchCooldown = new Map()
  }

  getStatus({ includeHistory = false } = {}) {
    const allAccounts = this.store.listPersonalWechatAccounts()
    const currentAccounts = allAccounts.filter((item) => this.isCurrentAccount(item))
    const accounts = includeHistory ? allAccounts : currentAccounts
    const online = accounts.filter((item) => this.isAccountEffectivelyOnline(item)).length
    return {
      accounts: accounts.length,
      online,
      currentAccounts: currentAccounts.length,
      historicalAccounts: allAccounts.length - currentAccounts.length,
      totalAccounts: allAccounts.length,
      mode: this.instanceManager.mode,
    }
  }

  listAccounts({ includeHistory = false } = {}) {
    return this.store.listPersonalWechatAccounts()
      .filter((account) => includeHistory || this.isCurrentAccount(account))
      .map((account) => this.toPublicAccount(account))
  }

  isCurrentAccount(account) {
    if (!account) return false
    if (this.runtimeController?.isEnabled?.(account.id)) return true
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance || instance.status !== 'running') return false
    if (account.loginStatus === 'login_required') return true
    return account.loginStatus === 'online' && instance.wechatStatus === 'online'
  }

  isAccountEffectivelyOnline(account) {
    if (!account || account.loginStatus !== 'online') return false
    if (this.runtimeController?.isEnabled?.(account.id)) {
      const runtime = this.runtimeController.runtimeState?.(account.id)
      return runtime?.runtimeState === 'running' && runtime?.wechatState === 'authenticated'
    }
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    return instance?.status === 'running' && instance?.wechatStatus === 'online'
  }

  assertRuntimeController() {
    if (!this.runtimeController) {
      throw new AppError('PersonalWeChat Runtime Controller 未配置', 501, 'runtime_controller_unavailable')
    }
    return this.runtimeController
  }

  getRuntimeStatus(accountId) {
    return this.assertRuntimeController().status(accountId)
  }

  startRuntime(accountId) {
    return this.assertRuntimeController().start(accountId)
  }

  stopRuntime(accountId) {
    return this.assertRuntimeController().stop(accountId)
  }

  restartRuntime(accountId) {
    return this.assertRuntimeController().restart(accountId)
  }

  getRuntimeAttachInfo(accountId, token) {
    return this.assertRuntimeController().attachInfo(accountId, token)
  }

  async reconcileAccountsThrottled(force = false) {
    const now = Date.now()
    if (!force && now - this.reconcileState.lastAt < this.reconcileState.intervalMs) return
    this.reconcileState.lastAt = now
    await this.reconcileAccounts()
  }

  async reconcileAccounts() {
    const accounts = this.store.listPersonalWechatAccounts()
      .filter((item) => item.loginStatus === 'online' || item.loginStatus === 'login_required')
    for (const account of accounts) {
      if (this.runtimeController?.enabled && this.runtimeController.isEnabled(account.id)) {
        const state = this.store.getPersonalWechatRuntimeState?.(account.id)
        if (account.loginStatus === 'online'
          && state?.desiredState === 'running'
          && state?.runtimeState === 'running') {
          this.observer.start(account.id)
        }
        continue
      }
      if (account.loginStatus === 'login_required') {
        const instance = this.instanceManager.getInstance(account.desktopInstanceId)
        let healthy = instance && instance.status === 'running'
          && await this.instanceManager.isInstanceHealthy(instance.instanceId)
        if (!healthy && instance) {
          try {
            await this.instanceManager.ensureInstanceRunning(account.desktopInstanceId)
            healthy = true
          } catch (error) {
            this.logger.warn('personal_wechat_login_desktop_revive_failed', {
              accountId: account.id,
              error: error.message,
            })
          }
        }
        if (!healthy) {
          const startedAt = account.loginSessionStartedAt || account.createdAt || 0
          if (Date.now() - startedAt > 10 * 60_000) {
            await this.abandonLogin(account.id, 'desktop_unhealthy')
          }
          continue
        }
        const uiReady = await this.isWechatUiReady(instance)
        const startedAt = account.loginSessionStartedAt || account.createdAt || 0
        if (!uiReady && Date.now() - startedAt > 15 * 60_000) {
          await this.abandonLogin(account.id, 'wechat_ui_not_ready')
        }
        continue
      }
      if (account.loginStatus === 'online') {
        const instance = this.instanceManager.getInstance(account.desktopInstanceId)
        if (!instance) continue
        const healthy = instance.status === 'running'
          && await this.instanceManager.isInstanceHealthy(instance.instanceId)
        if (!healthy) {
          try {
            const revived = await this.instanceManager.ensureInstanceRunning(account.desktopInstanceId)
            await this.ensureWechatLaunched(revived)
            this.observer.start(account.id)
          } catch (error) {
            this.logger.warn('personal_wechat_online_desktop_revive_failed', {
              accountId: account.id,
              error: error.message,
            })
          }
        } else {
          const uiReady = await this.isWechatUiReady(instance)
          const onDisplay = await this.isWechatOnDisplay(instance.displayId)
          if (!uiReady || !onDisplay) {
            const lastLaunch = this.wechatLaunchCooldown.get(account.id) || 0
            if (Date.now() - lastLaunch < 90_000) {
              this.observer.start(account.id)
              continue
            }
            try {
              await this.ensureWechatLaunched(instance)
              this.wechatLaunchCooldown.set(account.id, Date.now())
            } catch (error) {
              this.wechatLaunchCooldown.set(account.id, Date.now())
              this.logger.warn('personal_wechat_online_wechat_revive_failed', {
                accountId: account.id,
                error: error.message,
              })
            }
          } else if (instance.wechatStatus !== 'online') {
            await this.store.updateDesktopInstance(instance.instanceId, { wechatStatus: 'online' })
          }
          this.observer.start(account.id)
        }
        continue
      }

      const instance = this.instanceManager.getInstance(account.desktopInstanceId)
      if (!instance || instance.status !== 'running') continue
      const healthy = await this.instanceManager.isInstanceHealthy(instance.instanceId)
      if (!healthy) {
        await this.store.updateDesktopInstance(instance.instanceId, {
          status: 'stopped',
          wechatStatus: 'offline',
          stoppedAt: Date.now(),
        })
      }
    }
  }

  async resetLoginSessions() {
    const pending = this.store.listPersonalWechatAccounts()
      .filter((item) => item.loginStatus === 'login_required')
    let cleared = 0
    for (const account of pending) {
      await this.abandonLogin(account.id, 'session_reset')
      cleared += 1
    }
    return { cleared }
  }

  async abandonLogin(accountId, reason = 'abandoned') {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) return { removed: false, accountId }
    if (account.loginStatus === 'online') {
      return { removed: false, accountId, reason: 'online_account' }
    }
    await this.store.archivePersonalWechatLoginAttempt(account, reason)
    return this.removeAccount(accountId)
  }

  async getWechatReadyCached(account, { light = false } = {}) {
    const cached = this.wechatReadyCache.get(account.id)
    const cacheMs = light ? 60_000 : 30_000
    if (cached && Date.now() - cached.at < cacheMs) return cached.value
    if (this.runtimeController?.isEnabled?.(account.id)) {
      const value = await this.isV2RuntimeReadyForReply(account)
      this.wechatReadyCache.set(account.id, { at: Date.now(), value })
      return value
    }
    if (light) {
      if (cached && Date.now() - cached.at < 15_000) return cached.value
      const instance = this.instanceManager.getInstance(account.desktopInstanceId)
      if (!instance || instance.status !== 'running') return false
      if (instance.wechatStatus === 'login_required') return false
      if (cached) return cached.value
      return instance.wechatStatus === 'online'
    }
    const value = await this.isWechatUiReadyForAccount(account)
    this.wechatReadyCache.set(account.id, { at: Date.now(), value })
    return value
  }

  async listAccountsFresh({ reconcile = false, light = false, forceReconcile = false, includeHistory = false } = {}) {
    if (reconcile) await this.reconcileAccountsThrottled(forceReconcile)
    const accounts = []
    for (const account of this.store.listPersonalWechatAccounts()) {
      if (!includeHistory && !this.isCurrentAccount(account)) continue
      const pub = this.toPublicAccount(account)
      pub.wechatReady = await this.getWechatReadyCached(account, { light: light || !reconcile })
      accounts.push(pub)
    }
    return accounts
  }

  getAccount(accountId) {
    const account = this.store.getPersonalWechatAccount(accountId)
    return account ? this.toPublicAccount(account) : null
  }

  toPublicAccount(account) {
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    const agent = account.agentId ? this.store.getAgent(account.agentId) : this.store.getDefaultAgent()
    const remoteView = this.runtimeController?.getPublicRemoteView?.(account, instance) || null
    const runtime = this.runtimeController
      ? {
          ...this.runtimeController.runtimeState(account.id),
          enabled: this.runtimeController.isEnabled(account.id),
        }
      : null
    return {
      ...account,
      agentName: agent?.name || null,
      desktopStatus: instance?.status || 'unknown',
      wechatStatus: instance?.wechatStatus || account.loginStatus,
      viewer: instance ? this.instanceManager.getViewerInfo(instance.instanceId) : null,
      runtime,
      remoteView,
    }
  }

  async startLogin() {
    const accounts = this.store.listPersonalWechatAccounts()
    for (const account of accounts) {
      if (account.loginStatus === 'login_required') {
        await this.abandonLogin(account.id, 'replaced_by_new_login')
      }
    }

    const instance = await this.instanceManager.createInstance()
    try {
      await this.instanceManager.startInstance(instance.instanceId)
      const started = this.instanceManager.getInstance(instance.instanceId)
      if (!(await this.isWechatUiReady(started))) {
        throw new AppError('微信界面未出现在远程桌面，请稍后重试', 503, 'wechat_ui_not_ready')
      }

      const account = await this.store.createPersonalWechatAccount({
        profileId: started.profileId,
        desktopInstanceId: started.instanceId,
        loginStatus: 'login_required',
        displayName: '等待扫码',
        loginSessionStartedAt: Date.now(),
      })

      const pub = this.toPublicAccount(account)
      pub.wechatReady = true
      return {
        account: pub,
        qr: {
          ticket: started.qrTicket,
          imageDataUrl: started.qrImageDataUrl,
        },
        instanceId: started.instanceId,
      }
    } catch (error) {
      try {
        await this.instanceManager.stopInstance(instance.instanceId)
      } catch { /* ignore */ }
      await this.store.deleteDesktopInstance(instance.instanceId)
      throw error
    }
  }

  async resumeLoginSession(accountId) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')

    const existing = this.instanceManager.getInstance(account.desktopInstanceId)
    const alreadyHealthy = existing
      && existing.status === 'running'
      && await this.instanceManager.isInstanceHealthy(existing.instanceId)
    if (alreadyHealthy) {
      await this.syncMockOnlineStatus(account, existing)
      const uiReady = await this.isWechatUiReadyForAccount(account)
      if (uiReady) {
        this.wechatReadyCache.set(account.id, { at: Date.now(), value: true })
        this.observer.start(accountId)
        await this.store.updatePersonalWechatAccount(accountId, { lastSeenAt: Date.now() })
        const pub = this.getAccount(accountId)
        pub.wechatReady = true
        return pub
      }
    }

    const instance = await this.instanceManager.ensureInstanceRunning(account.desktopInstanceId)
    await this.syncMockOnlineStatus(account, instance)
    try {
      await this.ensureWechatLaunched(instance)
    } catch (error) {
      this.logger.warn('personal_wechat_resume_launch_failed', {
        accountId,
        error: error.message,
      })
    }

    if (account.loginStatus === 'online') {
      this.observer.start(accountId)
      await this.store.updatePersonalWechatAccount(accountId, { lastSeenAt: Date.now() })
      const pub = this.getAccount(accountId)
      pub.wechatReady = await this.isWechatUiReadyForAccount(account)
      return pub
    }

    await this.store.updatePersonalWechatAccount(accountId, {
      loginStatus: 'login_required',
      displayName: '等待扫码',
      lastSeenAt: Date.now(),
      loginSessionStartedAt: account.loginSessionStartedAt || Date.now(),
    })
    this.observer.start(accountId)
    const pub = this.getAccount(accountId)
    pub.wechatReady = await this.isWechatUiReadyForAccount(account)
    return pub
  }

  async isDesktopAlive(instance) {
    if (!instance?.vncPort) return false
    const net = await import('node:net')
    return new Promise((resolve) => {
      const socket = net.connect(instance.vncPort, '127.0.0.1')
      socket.setTimeout(1000)
      socket.on('connect', () => {
        socket.destroy()
        resolve(true)
      })
      socket.on('error', () => resolve(false))
      socket.on('timeout', () => {
        socket.destroy()
        resolve(false)
      })
    })
  }

  async isWechatUiReadyForAccount(account) {
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance || instance.status !== 'running') return false
    if (!(await this.instanceManager.isInstanceHealthy(instance.instanceId))) return false
    return this.isWechatUiReady(instance)
  }

  async isV2RuntimeReadyForReply(account) {
    if (!this.runtimeController?.enabled || !account) return false
    const state = this.store.getPersonalWechatRuntimeState?.(account.id)
    if (state?.desiredState !== 'running'
      || state?.runtimeState !== 'running') return false
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance || instance.status !== 'running') return false
    const display = Number.isInteger(state.displayId) ? `:${state.displayId}` : instance.displayId
    if (!(await this.isWechatOnDisplay(display))) return false
    const sessionState = await this.probeV2WechatSession(account, display)
    const wechatState = sessionState === 'ready'
      ? 'authenticated'
      : (sessionState === 'login_required' ? 'login_required' : 'unknown')
    if (state.wechatState !== wechatState) {
      await this.store.updatePersonalWechatRuntimeObservation?.(account.id, { wechatState })
    }
    if (instance.wechatStatus !== (sessionState === 'ready' ? 'online' : 'login_required')) {
      await this.store.updateDesktopInstance?.(instance.instanceId, {
        wechatStatus: sessionState === 'ready' ? 'online' : 'login_required',
      })
    }
    return sessionState === 'ready'
  }

  async probeV2WechatSession(account, display) {
    const script = process.env.PERSONAL_WECHAT_SESSION_STATE_SCRIPT
      || `${process.cwd()}/scripts/wechat-atspi/session_state.py`
    const sessionEnv = `/run/personal-wechat-${account.id}/session.env`
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    try {
      const { stdout } = await promisify(execFile)('python3', [
        script,
        '--display', display,
        '--session-env', sessionEnv,
      ], { timeout: 8000 })
      const status = String(stdout).trim().split(/\s+/).at(-1)
      return new Set(['ready', 'login_required', 'not_ready']).has(status)
        ? status
        : 'not_ready'
    } catch (error) {
      this.logger.warn('personal_wechat_session_state_failed', {
        accountId: account.id,
        display,
        error: error.message,
      })
      return 'not_ready'
    }
  }

  async isWechatOnDisplay(displayId) {
    if (!displayId) return false
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    try {
      const { stdout } = await promisify(execFile)('bash', ['-c', `
        for pid in $(pgrep -x wechat 2>/dev/null || pgrep -f '/opt/wechat/wechat' 2>/dev/null || true); do
          if [ -r "/proc/$pid/environ" ] && tr '\\0' '\\n' < "/proc/$pid/environ" | grep -qx "DISPLAY=${displayId}"; then
            echo yes
            exit 0
          fi
        done
        exit 1
      `], { timeout: 5000 })
      return String(stdout).trim() === 'yes'
    } catch {
      return false
    }
  }

  async isWechatUiReady(instance) {
    if (!instance || instance.mode === 'mock') return true
    if (instance.status !== 'running' || !instance.displayId) return false
    if (!(await this.isWechatOnDisplay(instance.displayId))) return false
    const script = process.env.PERSONAL_WECHAT_UI_READY_SCRIPT
      || `${process.cwd()}/scripts/wechat-ui-ready.sh`
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const displaySafe = String(instance.displayId || ':90').replace(':', '')
    const home = process.env.WECHAT_HOME || '/var/lib/miaomiao-core'
    const shot = `${home}/tmp/pwx-ui-ready-${displaySafe}.png`
    try {
      const { stdout } = await promisify(execFile)('bash', [script, instance.displayId, shot], {
        env: buildWechatDesktopEnv(instance),
        timeout: 15_000,
      })
      const status = String(stdout).trim()
      if (status === 'login_required') {
        await this.store.updateDesktopInstance(instance.instanceId, { wechatStatus: 'login_required' })
        return false
      }
      if (status === 'ready') {
        await this.store.updateDesktopInstance(instance.instanceId, { wechatStatus: 'online' })
        return true
      }
      return false
    } catch (error) {
      this.logger.warn('personal_wechat_ui_ready_check_failed', {
        instanceId: instance.instanceId,
        error: error.message,
      })
      return false
    }
  }

  async ensureWechatLaunched(instance) {
    if (!instance || instance.mode === 'mock') return
    if (await this.isWechatUiReady(instance)) return
    if (await this.isWechatOnDisplay(instance.displayId)) {
      await this.isWechatUiReady(instance)
      return
    }
    const launchCmd = process.env.PERSONAL_WECHAT_LAUNCH_CMD || ''
    if (!launchCmd) return
    const display = instance.displayId || ':90'
    const profile = instance.profilePath || ''
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    await promisify(execFile)('bash', ['-c', launchCmd.replaceAll('{DISPLAY}', display).replaceAll('{PROFILE}', profile)], {
      env: buildWechatDesktopEnv(instance),
      timeout: 120_000,
    })
    if (!(await this.isWechatUiReady(instance))) {
      if (await this.isWechatOnDisplay(instance.displayId)) return
      throw new AppError('微信界面未出现在远程桌面', 503, 'wechat_ui_not_ready')
    }
  }

  async pollLogin(accountId) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')

    if (instance.wechatStatus === 'online') {
      await this.store.updatePersonalWechatAccount(accountId, {
        loginStatus: 'online',
        displayName: instance.displayName || account.displayName,
        detectedIdentity: instance.detectedIdentity || account.detectedIdentity,
        lastLoginAt: account.lastLoginAt || Date.now(),
        lastSeenAt: Date.now(),
      })
      const defaultAgent = this.store.getDefaultAgent()
      if (defaultAgent && !account.agentId) {
        await this.store.updatePersonalWechatAccount(accountId, { agentId: defaultAgent.agentId })
      }
      this.observer.start(accountId)
      return { status: 'confirmed', account: this.getAccount(accountId) }
    }

    if (instance.mockAutoConfirmAt && Date.now() >= instance.mockAutoConfirmAt && instance.mode === 'mock') {
      const displayName = instance.pendingDisplayName || '九璃的个人微信'
      const detectedIdentity = instance.pendingIdentity || `wx_personal_${account.id.slice(-6)}`
      await this.instanceManager.simulateScanConfirmed(instance.instanceId, { displayName, detectedIdentity })
      await this.store.updatePersonalWechatAccount(accountId, {
        loginStatus: 'online',
        displayName,
        detectedIdentity,
        lastLoginAt: Date.now(),
        lastSeenAt: Date.now(),
      })
      const defaultAgent = this.store.getDefaultAgent()
      if (defaultAgent && !account.agentId) {
        await this.store.updatePersonalWechatAccount(accountId, { agentId: defaultAgent.agentId })
      }
      this.observer.start(accountId)
      return { status: 'confirmed', account: this.getAccount(accountId) }
    }

    return {
      status: 'pending',
      qr: {
        ticket: instance.qrTicket,
        imageDataUrl: instance.qrImageDataUrl,
      },
    }
  }

  async confirmMockLogin(accountId, body = {}) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
    if (instance.mode !== 'mock') {
      throw new AppError('Native 模式请使用真实微信扫码，不可 Mock 确认', 400, 'mock_confirm_not_allowed')
    }

    await this.store.updateDesktopInstance(instance.instanceId, {
      mockAutoConfirmAt: Date.now(),
      pendingDisplayName: cleanText(body.displayName, 120) || '九璃的个人微信',
      pendingIdentity: cleanText(body.detectedIdentity, 128) || `wx_personal_${account.id.slice(-6)}`,
    })
    return this.pollLogin(accountId)
  }

  async ackLogin(accountId, body = {}) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')

    if (instance.mode === 'mock') {
      return this.confirmMockLogin(accountId, body)
    }

    const checkScript = process.env.PERSONAL_WECHAT_LOGIN_CHECK_SCRIPT || ''
    if (!checkScript) {
      throw new AppError('Native 登录检测脚本未配置', 501, 'login_check_missing')
    }

    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const execFileAsync = promisify(execFile)
    const display = instance.displayId || ':90'
    const { stdout } = await execFileAsync('bash', [
      checkScript,
      '--display', display,
      '--profile', instance.profilePath || '',
    ], { env: { ...process.env, DISPLAY: display } })

    if (String(stdout).trim() !== 'logged_in') {
      throw new AppError(
        '尚未检测到微信登录完成。请在右侧远程桌面打开微信，用手机扫码并在手机上确认登录。',
        400,
        'wechat_not_logged_in',
      )
    }

    const displayName = cleanText(body.displayName, 120) || '个人微信'
    const detectedIdentity = cleanText(body.detectedIdentity, 128) || `wx_personal_${account.id.slice(-6)}`
    await this.instanceManager.simulateScanConfirmed(instance.instanceId, { displayName, detectedIdentity })
    await this.store.updatePersonalWechatAccount(accountId, {
      loginStatus: 'online',
      displayName,
      detectedIdentity,
      lastLoginAt: Date.now(),
      lastSeenAt: Date.now(),
      mode: account.mode || 'AGENT',
    })
    const defaultAgent = this.store.getDefaultAgent()
    if (defaultAgent && !account.agentId) {
      await this.store.updatePersonalWechatAccount(accountId, { agentId: defaultAgent.agentId })
    }
    this.observer.start(accountId)
    return { status: 'confirmed', account: this.getAccount(accountId) }
  }

  async resumeOnlineAccounts() {
    if (this.runtimeController?.enabled) {
      const candidates = this.store.listPersonalWechatAccounts()
        .filter((account) => account.loginStatus === 'online')
        .filter((account) => this.runtimeController.isEnabled(account.id))
        .filter((account) => this.store.getPersonalWechatRuntimeState?.(account.id)?.desiredState === 'running')
      for (const account of candidates) {
        try {
          await this.runtimeController.ensureRunning(account.id)
          // V2 systemd owns the Desktop/Bridge lifetime, while Core still owns
          // durable event consumption and Agent routing for every active account.
          this.observer.start(account.id)
        } catch (error) {
          this.logger.warn('personal_wechat_v2_resume_failed', {
            accountId: account.id,
            error: error.message,
          })
        }
      }
      return
    }

    const online = this.store.listPersonalWechatAccounts()
      .filter((account) => account.loginStatus === 'online')
      .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
    const primaryAccountId = online[0]?.id || null
    for (const account of online) {
      try {
        const instance = await this.instanceManager.ensureInstanceRunning(account.desktopInstanceId)
        await this.syncMockOnlineStatus(account, instance)
        if (account.id === primaryAccountId || await this.isWechatOnDisplay(instance.displayId)) {
          try {
            await this.ensureWechatLaunched(instance)
          } catch (error) {
            this.logger.warn('personal_wechat_resume_launch_failed', {
              accountId: account.id,
              error: error.message,
            })
          }
        } else {
          this.logger.warn('personal_wechat_wechat_on_other_display', {
            accountId: account.id,
            displayId: instance.displayId,
            primaryAccountId,
          })
        }
      } catch (error) {
        this.logger.warn('personal_wechat_resume_online_failed', {
          accountId: account.id,
          error: error.message,
        })
      }
      this.observer.start(account.id)
    }
  }

  async syncMockOnlineStatus(account, instance) {
    if (account?.loginStatus !== 'online'
      || instance?.mode !== 'mock'
      || instance.status !== 'running'
      || instance.wechatStatus === 'online') return instance
    return this.store.updateDesktopInstance(instance.instanceId, { wechatStatus: 'online' })
  }

  async setMode(accountId, mode) {
    const allowed = new Set(['VIEW', 'MANUAL', 'AGENT'])
    const normalized = String(mode || '').toUpperCase()
    if (!allowed.has(normalized)) throw new AppError('模式无效', 400, 'invalid_personal_mode')
    const account = await this.store.updatePersonalWechatAccount(accountId, { mode: normalized })
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    return this.toPublicAccount(account)
  }

  async bindAgent(accountId, agentId) {
    const agent = this.store.getAgent(agentId)
    if (!agent?.enabled) throw new AppError('Agent 不存在或未启用', 404, 'agent_not_found')
    const account = await this.store.updatePersonalWechatAccount(accountId, { agentId })
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    return this.toPublicAccount(account)
  }

  async setReplyRules(accountId, rules = {}) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    const allowed = new Set(['mention_only', 'all', 'disabled'])
    const groupReply = cleanText(rules.groupReply, 32) || account.replyRules?.groupReply || 'mention_only'
    if (!allowed.has(groupReply)) throw new AppError('群聊策略无效', 400, 'invalid_group_reply_policy')
    const updated = await this.store.updatePersonalWechatAccount(accountId, {
      replyRules: { groupReply },
    })
    return this.toPublicAccount(updated)
  }

  async sendManualMessage(accountId, body = {}) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    if (account.mode === 'VIEW') {
      throw new AppError('VIEW 模式不允许发送消息', 400, 'view_mode_no_send')
    }
    if (!this.executor) throw new AppError('Executor 未初始化', 500, 'executor_unavailable')
    const action = await this.executor.sendManual(accountId, body)
    await this.store.updatePersonalWechatAccount(accountId, { lastSeenAt: Date.now() })
    return { sent: true, action }
  }

  async logout(accountId) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    if (account.loginStatus === 'login_required') {
      await this.store.archivePersonalWechatLoginAttempt(account, 'user_cancelled')
    }
    return this.removeAccount(accountId)
  }

  async removeAccount(accountId) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) return { removed: false, accountId }
    this.observer.stop(accountId)
    try {
      await this.instanceManager.stopInstance(account.desktopInstanceId)
    } catch (error) {
      this.logger.warn('personal_wechat_logout_stop_failed', {
        accountId,
        error: error.message,
      })
    }
    await this.store.deleteDesktopInstance(account.desktopInstanceId)
    await this.store.deletePersonalWechatAccount(accountId)
    return { removed: true, accountId }
  }

  getViewerFrame(instanceId, token) {
    return this.remoteView.renderFrame(instanceId, token)
  }
}
