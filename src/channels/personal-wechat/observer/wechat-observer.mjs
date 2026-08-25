import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { buildWechatDesktopEnv } from '../wechat-desktop-env.mjs'

const defaultExecFileAsync = promisify(execFile)

/**
 * Observes Linux WeChat client for inbound messages.
 * Does NOT call Agent — only normalizes and records events.
 */
export class WechatObserver {
  constructor({
    store,
    instanceManager,
    logger = console,
    onMessage = null,
    getActionQueue = null,
    observeScriptTimeoutMs = 30_000,
    execFileAsync = defaultExecFileAsync,
  }) {
    this.store = store
    this.instanceManager = instanceManager
    this.logger = logger
    this.onMessage = onMessage
    this.getActionQueue = getActionQueue
    this.seen = new Set()
    this.logged = new Set()
    this.inflight = new Set()
    this.timers = new Map()
    this.pollStates = new Map()
    this.observeScriptTimeoutMs = observeScriptTimeoutMs
    this.execFileAsync = execFileAsync
  }

  static TRANSIENT_SKIP_REASONS = new Set(['wechat_not_ready'])

  start(accountId) {
    if (this.timers.has(accountId)) return
    const timer = setInterval(() => {
      this.pollAccount(accountId).catch((error) => {
        this.logger.warn('personal_wechat_observer_poll_failed', { accountId, error: error.message })
      })
    }, 2000)
    timer.unref?.()
    this.timers.set(accountId, timer)
  }

  stop(accountId) {
    const timer = this.timers.get(accountId)
    if (timer) clearInterval(timer)
    this.timers.delete(accountId)
  }

  async pollAccount(accountId) {
    const active = this.pollStates.get(accountId)
    if (active) {
      active.pending = true
      return active.promise
    }

    const state = { pending: false, promise: null }
    state.promise = (async () => {
      let result
      do {
        state.pending = false
        result = await this.pollAccountOnce(accountId)
      } while (state.pending)
      return result
    })().finally(() => {
      if (this.pollStates.get(accountId) === state) this.pollStates.delete(accountId)
    })
    this.pollStates.set(accountId, state)
    return state.promise
  }

  async pollAccountOnce(accountId) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account || account.loginStatus !== 'online') return

    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance || instance.status !== 'running') return

    const events = await this.readInboundEvents(instance)
    for (const event of events) {
      if (!event.messageId) continue
      const messageKey = `${accountId}:${event.messageId}`
      if (this.seen.has(messageKey) || this.inflight.has(messageKey)) continue
      this.inflight.add(messageKey)

      try {
        if (!this.logged.has(messageKey)) {
          await this.store.appendObserverEvent({
            accountId,
            instanceId: instance.instanceId,
            type: 'message',
            conversationType: event.conversationType,
            conversationId: event.conversationId,
            senderId: event.senderId,
            senderName: event.senderName,
            text: event.text,
            mentioned: event.mentioned,
            messageId: event.messageId,
          })
          this.logged.add(messageKey)
          if (this.logged.size > 5000) {
            const first = this.logged.values().next().value
            this.logged.delete(first)
          }

          this.logger.info('personal_wechat_message_observed', {
            accountId,
            conversationId: event.conversationId,
            messageId: event.messageId,
          })
        }

        let result = null
        if (this.onMessage) {
          try {
            result = await this.onMessage(accountId, event)
          } catch (error) {
            this.logger.warn('personal_wechat_on_message_failed', {
              accountId,
              messageId: event.messageId,
              error: error.message,
            })
          }
        }

        const transient = result?.skipped
          && WechatObserver.TRANSIENT_SKIP_REASONS.has(result.reason)
        if (!transient) {
          this.seen.add(messageKey)
          if (this.seen.size > 5000) {
            const first = this.seen.values().next().value
            this.seen.delete(first)
          }
        }
      } finally {
        this.inflight.delete(messageKey)
      }
    }
  }

  async readInboundEvents(instance) {
    if (instance.mode === 'mock') {
      const queue = Array.isArray(instance.mockInboundQueue) ? [...instance.mockInboundQueue] : []
      if (queue.length === 0) return []
      const batch = queue.splice(0, queue.length)
      await this.store.updateDesktopInstance(instance.instanceId, {
        mockInboundQueue: queue,
      })
      return batch
    }

    const collectEvents = async () => {
      const observeScript = process.env.PERSONAL_WECHAT_OBSERVE_SCRIPT || ''
      if (observeScript) {
        try {
          await this.execFileAsync('bash', [
            observeScript,
            '--display', instance.displayId || ':90',
            '--profile', instance.profilePath || '',
            '--account-id', instance.profileId || '',
            '--instance-id', instance.instanceId,
          ], {
            env: buildWechatDesktopEnv(instance),
            timeout: this.observeScriptTimeoutMs,
          })
        } catch (error) {
          this.logger.warn('personal_wechat_observe_script_failed', {
            instanceId: instance.instanceId,
            error: error.message,
          })
        }
      }

      const inboxFile = join(instance.profilePath || '', 'inbox', 'events.jsonl')
      let offset = instance.observeOffset || 0
      let content = ''
      let fileIdentity = null
      try {
        const [fileContent, fileStats] = await Promise.all([
          readFile(inboxFile, 'utf8'),
          stat(inboxFile),
        ])
        content = fileContent
        fileIdentity = `${fileStats.dev}:${fileStats.ino}`
      } catch {
        return []
      }
      if (instance.observeFileIdentity && instance.observeFileIdentity !== fileIdentity) offset = 0
      if (content.length < offset) offset = 0
      if (content.length === offset) return []
      const chunk = content.slice(offset)
      const completeEnd = chunk.lastIndexOf('\n')
      if (completeEnd < 0) return []
      const completeChunk = chunk.slice(0, completeEnd + 1)
      offset += completeChunk.length
      await this.store.updateDesktopInstance(instance.instanceId, {
        observeOffset: offset,
        observeFileIdentity: fileIdentity,
      })

      return completeChunk
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line)
          } catch {
            return null
          }
        })
        .filter(Boolean)
    }

    const actionQueue = this.getActionQueue?.(instance.instanceId)
    if (actionQueue) {
      return actionQueue.enqueue(collectEvents)
    }
    return collectEvents()
  }

  async injectMockMessage(accountId, payload) {
    const account = this.store.getPersonalWechatAccount(accountId)
    if (!account) return null
    const instance = this.instanceManager.getInstance(account.desktopInstanceId)
    if (!instance) return null
    const event = {
      messageId: payload.messageId || `pwx_msg_${randomUUID()}`,
      conversationType: payload.conversationType || 'private',
      conversationId: payload.conversationId || payload.senderId || 'conv_mock',
      senderId: payload.senderId || 'wx_mock_user',
      senderName: payload.senderName || '测试好友',
      text: payload.text || '',
      mentioned: Boolean(payload.mentioned),
      timestamp: Date.now(),
      raw: payload,
    }
    const queue = Array.isArray(instance.mockInboundQueue) ? [...instance.mockInboundQueue] : []
    queue.push(event)
    await this.store.updateDesktopInstance(instance.instanceId, {
      mockInboundQueue: queue,
    })
    return event
  }

  listRecentEvents(accountId, limit = 50) {
    return this.store.listObserverEvents(accountId, limit)
  }
}
