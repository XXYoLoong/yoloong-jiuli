import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const defaultState = () => ({
  version: 2,
  devices: {},
  conversations: {},
  processed: {},
  outbox: {},
})

export class StateStore {
  constructor(dataDir) {
    this.dataDir = dataDir
    this.statePath = join(dataDir, 'state.json')
    this.state = defaultState()
    this.writeQueue = Promise.resolve()
  }

  async load() {
    await mkdir(this.dataDir, { recursive: true })
    try {
      const parsed = JSON.parse(await readFile(this.statePath, 'utf8'))
      this.state = { ...defaultState(), ...parsed, version: 2 }
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('state_load_failed', error.message)
    }
  }

  persist() {
    const snapshot = JSON.stringify(this.state)
    const temporary = `${this.statePath}.tmp`
    this.writeQueue = this.writeQueue
      .then(async () => {
        await writeFile(temporary, snapshot, { encoding: 'utf8', mode: 0o600 })
        await rename(temporary, this.statePath)
      })
      .catch((error) => console.error('state_write_failed', error.message))
    return this.writeQueue
  }

  getDevice(deviceId) {
    return this.state.devices[deviceId] || null
  }

  async setDevice(deviceId, device) {
    this.state.devices[deviceId] = device
    await this.persist()
  }

  getConversation(key) {
    return Array.isArray(this.state.conversations[key])
      ? this.state.conversations[key].slice()
      : []
  }

  async setConversation(key, messages) {
    this.state.conversations[key] = messages
    await this.persist()
  }

  getProcessed(eventId) {
    return this.state.processed[eventId] || null
  }

  async setProcessed(eventId, reply) {
    this.state.processed[eventId] = reply
    const ids = Object.keys(this.state.processed)
    if (ids.length > 2000) {
      ids.sort((a, b) => this.state.processed[a].createdAt - this.state.processed[b].createdAt)
        .slice(0, ids.length - 2000)
        .forEach((id) => delete this.state.processed[id])
    }
    await this.persist()
  }

  async putOutbox(task) {
    this.state.outbox[task.id] = task
    await this.persist()
  }

  listOutbox(deviceId) {
    return Object.values(this.state.outbox)
      .filter((task) => task.status === 'pending' && (!deviceId || task.deviceId === deviceId))
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, 20)
  }

  getOutbox(taskId) {
    return this.state.outbox[taskId] || null
  }

  getOutboxByEventId(eventId) {
    return Object.values(this.state.outbox).find((task) => task.eventId === eventId) || null
  }

  async acknowledgeOutbox(taskId, status = 'verified') {
    const task = this.state.outbox[taskId]
    if (!task) return null
    task.status = status
    task.acknowledgedAt = Date.now()
    await this.persist()
    return task
  }

  async acknowledgeDelivery(eventId, status = 'verified') {
    const processed = this.state.processed[eventId]
    if (processed) {
      processed.deliveryStatus = status
      processed.deliveryAckAt = Date.now()
    }
    const task = Object.values(this.state.outbox).find((item) => item.eventId === eventId)
    if (task) {
      task.status = status
      task.acknowledgedAt = Date.now()
    }
    await this.persist()
    return { eventId, deliveryStatus: status, processed: Boolean(processed), taskId: task?.id || null }
  }
}
