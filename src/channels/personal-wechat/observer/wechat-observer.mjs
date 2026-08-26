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
    onMessages = null,
    getActionQueue = null,
    observeScriptTimeoutMs = 30_000,
    batchWindowMs = 3500,
    batchMaxWaitMs = 12_000,
    execFileAsync = defaultExecFileAsync,
  }) {
    this.store = store
    this.instanceManager = instanceManager
    this.logger = logger
    this.onMessage = onMessage
    this.onMessages = onMessages
    this.getActionQueue = getActionQueue
    this.seen = new Set()
    this.logged = new Set()
    this.inflight = new Set()
    this.timers = new Map()
    this.pollStates = new Map()
    this.observeScriptTimeoutMs = observeScriptTimeoutMs
    this.batchWindowMs = Math.max(0, Math.min(Number(batchWindowMs) || 0, 15_000))
    this.batchMaxWaitMs = Math.max(this.batchWindowMs, Math.min(Number(batchMaxWaitMs) || 0, 60_000))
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

    const inbound = await this.collectInboundBatch(instance)
    const events = inbound.events
    const pending = []
    for (const event of events) {
      if (!event.messageId) continue
      const messageKey = `${accountId}:${event.messageId}`
      const processedKey = `pwx:${messageKey}`
      if (this.store.hasProcessed?.(processedKey)) {
        this.seen.add(messageKey)
        continue
      }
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
        pending.push(event)
      } catch (error) {
        this.inflight.delete(messageKey)
        throw error
      }
    }

    let outcome = {
      processedMessageIds: pending.map((event) => event.messageId),
      transientMessageIds: [],
    }
    if (pending.length > 0) {
      try {
        if (this.onMessages) {
          outcome = await this.onMessages(accountId, pending) || outcome
        } else if (this.onMessage) {
          const processedMessageIds = []
          const transientMessageIds = []
          for (const event of pending) {
            const result = await this.onMessage(accountId, event)
            const transient = result?.transientMessageIds?.includes(event.messageId)
              || (result?.skipped && WechatObserver.TRANSIENT_SKIP_REASONS.has(result.reason))
            ;(transient ? transientMessageIds : processedMessageIds).push(event.messageId)
          }
          outcome = { processedMessageIds, transientMessageIds }
        }
      } catch (error) {
        outcome = {
          processedMessageIds: [],
          transientMessageIds: pending.map((event) => event.messageId),
        }
        this.logger.warn('personal_wechat_on_messages_failed', {
          accountId,
          messageIds: outcome.transientMessageIds,
          error: error.message,
        })
      }
    }

    const processedIds = new Set(outcome.processedMessageIds || [])
    const transientIds = new Set(outcome.transientMessageIds || [])
    for (const event of pending) {
      const messageKey = `${accountId}:${event.messageId}`
      try {
        if (processedIds.has(event.messageId) && !transientIds.has(event.messageId)) {
          await this.store.markProcessed?.(`pwx:${messageKey}`, accountId)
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

    if (inbound.checkpoint && transientIds.size === 0) {
      await this.store.updateDesktopInstance(instance.instanceId, inbound.checkpoint)
    }
    return outcome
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

    const chunk = await this.readNativeChunk(instance)
    if (chunk.checkpoint) {
      await this.store.updateDesktopInstance(instance.instanceId, chunk.checkpoint)
    }
    return chunk.events
  }

  async collectInboundBatch(instance) {
    if (instance.mode === 'mock') {
      return { events: await this.readInboundEvents(instance), checkpoint: null }
    }

    let chunk = await this.readNativeChunk(instance)
    const events = [...chunk.events]
    let checkpoint = chunk.checkpoint
    if (events.length === 0 || this.batchWindowMs === 0) return { events, checkpoint }

    const stopAt = Date.now() + this.batchMaxWaitMs
    let quietUntil = Date.now() + this.batchWindowMs
    while (Date.now() < stopAt) {
      const waitMs = Math.min(quietUntil - Date.now(), stopAt - Date.now())
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs))
      chunk = await this.readNativeChunk(instance, {
        offset: checkpoint?.observeOffset,
        fileIdentity: checkpoint?.observeFileIdentity,
        runObserveScript: false,
      })
      checkpoint = chunk.checkpoint || checkpoint
      if (chunk.events.length === 0) break
      events.push(...chunk.events)
      quietUntil = Date.now() + this.batchWindowMs
    }
    return { events, checkpoint }
  }

  async runObserveScript(instance) {
    const observeScript = process.env.PERSONAL_WECHAT_OBSERVE_SCRIPT || ''
    if (!observeScript) return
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

  async readNativeChunk(instance, {
    offset = instance.observeOffset || 0,
    fileIdentity = instance.observeFileIdentity || null,
    runObserveScript = true,
  } = {}) {
    const collectChunk = async () => {
      if (runObserveScript) await this.runObserveScript(instance)

      const inboxFile = join(instance.profilePath || '', 'inbox', 'events.jsonl')
      let content = ''
      let observedIdentity = null
      try {
        const [fileContent, fileStats] = await Promise.all([
          readFile(inboxFile, 'utf8'),
          stat(inboxFile),
        ])
        content = fileContent
        observedIdentity = `${fileStats.dev}:${fileStats.ino}`
      } catch {
        return { events: [], checkpoint: null }
      }
      let cursor = Number(offset) || 0
      if (fileIdentity && fileIdentity !== observedIdentity) cursor = 0
      if (content.length < cursor) cursor = 0
      const baseCheckpoint = {
        observeOffset: cursor,
        observeFileIdentity: observedIdentity,
      }
      if (content.length === cursor) return { events: [], checkpoint: baseCheckpoint }
      const contentChunk = content.slice(cursor)
      const completeEnd = contentChunk.lastIndexOf('\n')
      if (completeEnd < 0) return { events: [], checkpoint: baseCheckpoint }
      const completeChunk = contentChunk.slice(0, completeEnd + 1)
      cursor += completeChunk.length

      const events = completeChunk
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
      return {
        events,
        checkpoint: {
          observeOffset: cursor,
          observeFileIdentity: observedIdentity,
        },
      }
    }

    const actionQueue = this.getActionQueue?.(instance.instanceId)
    if (actionQueue) {
      return actionQueue.enqueue(collectChunk)
    }
    return collectChunk()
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
