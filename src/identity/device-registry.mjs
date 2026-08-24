import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { AppError, cleanText, requiredId } from '../shared/validation.mjs'

function secureEqual(left, right) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export class DeviceRegistry {
  constructor({ store, pendingDeviceIds = [], operationsToken = '' }) {
    this.store = store
    this.pendingDeviceIds = new Set(pendingDeviceIds)
    this.operationsToken = operationsToken
  }

  isAuthenticated(deviceId, suppliedToken) {
    if (this.operationsToken && secureEqual(this.operationsToken, suppliedToken)) return true
    const tokenHash = this.store.getDevice(deviceId)?.tokenHash
    if (!tokenHash || !suppliedToken) return false
    return secureEqual(tokenHash, createHash('sha256').update(suppliedToken).digest('hex'))
  }

  async register(payload) {
    const deviceId = requiredId(payload?.deviceId, 'deviceId')
    if (this.store.getDevice(deviceId)?.tokenHash) {
      throw new AppError('该设备已完成配对，不能再次领取令牌', 409, 'device_already_registered')
    }
    if (!this.pendingDeviceIds.has(deviceId)) {
      throw new AppError('该设备尚未获得配对许可', 403, 'device_not_approved')
    }
    const deviceToken = randomBytes(32).toString('base64url')
    await this.store.setDevice(deviceId, {
      deviceId,
      deviceName: cleanText(payload?.deviceName, 120),
      tokenHash: createHash('sha256').update(deviceToken).digest('hex'),
      registeredAt: Date.now(),
      lastSeenAt: Date.now(),
    })
    this.pendingDeviceIds.delete(deviceId)
    return { ok: true, deviceId, deviceToken }
  }
}
