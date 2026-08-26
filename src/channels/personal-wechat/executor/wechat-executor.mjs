import { AppError, cleanText } from '../../../shared/validation.mjs'
import { DesktopActionQueue } from '../../../desktop/action-queue.mjs'
import { personalSendActionFromChannelResponse } from '../channel-message-adapter.mjs'
import { buildWechatDesktopEnv } from '../wechat-desktop-env.mjs'

/**
 * Executes outbound WeChat UI actions via serialized desktop action queue.
 */
export class WechatExecutor {
  constructor({ instanceManager, store, logger = console }) {
    this.instanceManager = instanceManager
    this.store = store
    this.logger = logger
    this.queues = new Map()
  }

  getQueue(instanceId) {
    if (!this.queues.has(instanceId)) {
      this.queues.set(instanceId, new DesktopActionQueue())
    }
    return this.queues.get(instanceId)
  }

  async send(channelMessage, channelResponse) {
    const account = this.store.getPersonalWechatAccount(channelMessage.accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    const action = personalSendActionFromChannelResponse(channelMessage, channelResponse)
    const queue = this.getQueue(account.desktopInstanceId)
    return queue.enqueue(() => this.executeAction(account.desktopInstanceId, action, account.id))
  }

  async executeAction(instanceId, action, accountId = '') {
    const instance = this.instanceManager.getInstance(instanceId)
    if (!instance || instance.status !== 'running') {
      throw new AppError('Desktop 未运行', 400, 'desktop_not_running')
    }

    if (instance.mode === 'mock') {
      const log = Array.isArray(instance.mockOutboundLog) ? [...instance.mockOutboundLog] : []
      log.push({ ...action, sentAt: Date.now() })
      await this.store.updateDesktopInstance(instanceId, { mockOutboundLog: log })
      this.logger.info('personal_wechat_mock_sent', {
        instanceId,
        conversationId: action.conversationId,
        toUserId: action.toUserId,
      })
      return action
    }

    const sendScript = process.env.PERSONAL_WECHAT_SEND_SCRIPT || ''
    if (sendScript) {
      const { execFile } = await import('node:child_process')
      const { promisify } = await import('node:util')
      const execFileAsync = promisify(execFile)
      const runtimeState = accountId
        ? this.store.getPersonalWechatRuntimeState?.(accountId)
        : null
      const display = Number.isInteger(runtimeState?.displayId)
        ? `:${runtimeState.displayId}`
        : (instance.displayId || ':90')
      const profile = instance.profilePath || ''
      let stdout = ''
      try {
        const result = await execFileAsync('bash', [
          sendScript,
          '--display', display,
          '--profile', profile,
          '--account-id', accountId,
          '--conversation-id', action.conversationId || '',
          '--to-user', action.toUserId || '',
          '--to-name', action.toUserName || action.toUserId || '',
          '--conversation-type', action.conversationType || 'private',
          '--text', action.text || '',
        ], {
          env: buildWechatDesktopEnv(instance, {
            PWX_INSTANCE_ID: instanceId,
            PWX_CONVERSATION_ID: action.conversationId,
            PWX_TO_USER_ID: action.toUserId,
            PWX_TO_NAME: action.toUserName || '',
            PWX_TEXT: action.text,
          }),
          timeout: 45_000,
          killSignal: 'SIGKILL',
        })
        stdout = String(result.stdout || '')
      } catch (error) {
        if (Number(error.code) === 75 || String(error.stderr || '').includes('delivery_unverified')) {
          throw new AppError(
            '发送动作已执行，但未获得可靠的右侧气泡回执',
            502,
            'delivery_unverified',
          )
        }
        throw new AppError('原生微信发送失败', 503, 'native_send_failed')
      }
      if (!stdout.includes('native_sent_verified')) {
        throw new AppError('原生微信发送缺少验证回执', 502, 'delivery_unverified')
      }
      this.logger.info('personal_wechat_native_sent_verified', {
        instanceId,
        conversationId: action.conversationId,
      })
      const log = Array.isArray(instance.nativeOutboundLog) ? [...instance.nativeOutboundLog] : []
      log.push({ ...action, sentAt: Date.now(), deliveryVerified: true })
      await this.store.updateDesktopInstance(instanceId, { nativeOutboundLog: log })
      return action
    }

    throw new AppError(
      'Native Executor 需配置 PERSONAL_WECHAT_SEND_SCRIPT',
      501,
      'native_executor_unavailable',
    )
  }

  listOutboundLog(instanceId) {
    const instance = this.instanceManager.getInstance(instanceId)
    const mock = Array.isArray(instance?.mockOutboundLog) ? instance.mockOutboundLog : []
    const native = Array.isArray(instance?.nativeOutboundLog) ? instance.nativeOutboundLog : []
    return [...mock, ...native].sort((a, b) => (a.sentAt || 0) - (b.sentAt || 0))
  }

  async sendManual(accountId, payload) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    const text = cleanText(payload.text, 12000)
    if (!text) throw new AppError('消息不能为空', 400, 'empty_message')
    const action = {
      type: 'send_text',
      conversationType: payload.conversationType || 'private',
      conversationId: cleanText(payload.conversationId, 256),
      toUserId: cleanText(payload.toUserId || payload.senderId, 256),
      toUserName: cleanText(payload.toUserName || payload.senderName || payload.toUserId || '', 256),
      text,
      manual: true,
    }
    if (!action.conversationId || !action.toUserId) {
      throw new AppError('conversationId / toUserId 无效', 400, 'invalid_send_target')
    }
    const queue = this.getQueue(account.desktopInstanceId)
    return queue.enqueue(() => this.executeAction(account.desktopInstanceId, action, account.id))
  }
}
