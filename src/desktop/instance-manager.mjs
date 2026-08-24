import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { AppError } from '../shared/validation.mjs'
import {
  allocateUniqueResources,
  findResourceCollisions,
} from './desktop-resources.mjs'

const MODES = new Set(['mock', 'native'])

/**
 * Manages Linux desktop sessions for PersonalWeChat.
 * `mock` mode supports development without real WeChat desktop.
 */
export class DesktopInstanceManager {
  constructor({ store, dataDir, logger = console, mode = 'mock', nativeRunner = null }) {
    this.store = store
    this.dataDir = dataDir
    this.logger = logger
    this.mode = MODES.has(mode) ? mode : 'mock'
    this.nativeRunner = nativeRunner
    this.profilesDir = join(dataDir, 'personal-wechat', 'profiles')
  }

  async ensureProfilesDir() {
    await mkdir(this.profilesDir, { recursive: true })
  }

  listInstances() {
    return this.store.listDesktopInstances()
  }

  getInstance(instanceId) {
    return this.store.getDesktopInstance(instanceId)
  }

  async createInstance({ profileId = null } = {}) {
    await this.ensureProfilesDir()
    const now = Date.now()
    const instanceId = `desk_${randomUUID()}`
    const resolvedProfileId = profileId || `profile_${randomUUID()}`
    const profilePath = join(this.profilesDir, resolvedProfileId)
    await mkdir(profilePath, { recursive: true })

    const desktopResources = this.mode === 'mock'
      ? { displayId: null, vncPort: null }
      : allocateUniqueResources(this.listInstances(), instanceId)
    const instance = await this.store.createDesktopInstance({
      instanceId,
      profileId: resolvedProfileId,
      profilePath,
      mode: this.mode,
      status: 'stopped',
      displayId: desktopResources.displayId,
      vncPort: desktopResources.vncPort,
      viewerToken: randomUUID().replace(/-/g, ''),
      createdAt: now,
    })
    this.logger.info('desktop_instance_created', { instanceId, mode: this.mode })
    return instance
  }

  async startInstance(instanceId) {
    const instance = this.getInstance(instanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')

    if (this.mode === 'mock') {
      const updated = await this.store.updateDesktopInstance(instanceId, {
        status: 'running',
        wechatStatus: 'login_required',
        startedAt: Date.now(),
        qrTicket: `mock_qr_${randomUUID().slice(0, 8)}`,
        qrImageDataUrl: this.buildMockQrDataUrl(instanceId),
      })
      return updated
    }

    if (!this.nativeRunner) {
      throw new AppError('Native Desktop Runner 未配置', 501, 'native_desktop_unavailable')
    }

    const resolved = await this.ensureUniqueResources(instance)
    const started = await this.nativeRunner.start({
      instanceId,
      vncPort: resolved.vncPort,
      profilePath: resolved.profilePath,
      displayId: resolved.displayId,
    })

    return this.store.updateDesktopInstance(instanceId, {
      status: 'running',
      wechatStatus: 'login_required',
      vncPort: resolved.vncPort,
      displayId: started.displayId,
      startedAt: Date.now(),
      qrTicket: `native_qr_${randomUUID().slice(0, 8)}`,
      qrImageDataUrl: this.buildMockQrDataUrl(instanceId),
    })
  }

  async ensureUniqueResources(instance) {
    if (!instance) return instance
    const collisions = findResourceCollisions(this.listInstances())
    const needsAllocation = !instance.displayId
      || !instance.vncPort
      || collisions.has(instance.instanceId)
    if (!needsAllocation) return instance
    const { displayId, vncPort } = allocateUniqueResources(this.listInstances(), instance.instanceId)
    return this.store.updateDesktopInstance(instance.instanceId, { displayId, vncPort })
  }

  async stopInstance(instanceId) {
    const instance = this.getInstance(instanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
    if (this.mode === 'native' && this.nativeRunner) {
      await this.nativeRunner.stop(instanceId, instance.vncPort, instance.displayId)
    }
    return this.store.updateDesktopInstance(instanceId, {
      status: 'stopped',
      wechatStatus: 'offline',
      stoppedAt: Date.now(),
    })
  }

  async isInstanceHealthy(instanceId) {
    const instance = this.getInstance(instanceId)
    if (!instance || instance.status !== 'running') return false
    if (this.mode === 'mock') return true
    if (!instance.vncPort || !this.nativeRunner) return false
    return this.nativeRunner.isPortListening(instance.vncPort)
  }

  async ensureInstanceRunning(instanceId) {
    const instance = this.getInstance(instanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
    if (await this.isInstanceHealthy(instanceId)) return instance
    if (instance.status === 'running' && this.nativeRunner) {
      await this.nativeRunner.stop(instanceId, instance.vncPort, instance.displayId)
    }
    await this.store.updateDesktopInstance(instanceId, {
      status: 'stopped',
      wechatStatus: 'offline',
      stoppedAt: Date.now(),
    })
    return this.startInstance(instanceId)
  }

  async simulateScanConfirmed(instanceId, { displayName, detectedIdentity }) {
    const instance = this.getInstance(instanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
    return this.store.updateDesktopInstance(instanceId, {
      wechatStatus: 'online',
      displayName: displayName || '个人微信',
      detectedIdentity: detectedIdentity || `wx_${randomUUID().slice(0, 8)}`,
      lastLoginAt: Date.now(),
      qrTicket: null,
      qrImageDataUrl: null,
    })
  }

  buildMockQrDataUrl(label) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><rect width="240" height="240" fill="#f8fafc"/><text x="50%" y="48%" text-anchor="middle" font-size="14" fill="#0f172a">PersonalWeChat</text><text x="50%" y="58%" text-anchor="middle" font-size="11" fill="#64748b">${label.slice(0, 18)}</text></svg>`
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  }

  assertViewerAccess(instanceId, token) {
    const instance = this.getInstance(instanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
    if (!token || instance.viewerToken !== token) {
      throw new AppError('Viewer Token 无效', 403, 'invalid_viewer_token')
    }
    return instance
  }

  getAuthorizedViewerInfo(instanceId, token) {
    this.assertViewerAccess(instanceId, token)
    return this.getViewerInfo(instanceId)
  }

  getViewerInfo(instanceId) {
    const instance = this.getInstance(instanceId)
    if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
    return {
      instanceId,
      mode: instance.mode,
      status: instance.status,
      wechatStatus: instance.wechatStatus,
      viewerUrl: `/api/channels/personal-wechat/instances/${instanceId}/viewer/frame?token=${instance.viewerToken}`,
      novncUrl: instance.mode === 'native' && instance.vncPort
        ? `/novnc/vnc.html?autoconnect=1&resize=scale&path=api/channels/personal-wechat/instances/${instanceId}/vnc/ws&token=${instance.viewerToken}`
        : null,
      streamType: instance.mode === 'mock' ? 'mock-frame' : 'vnc',
    }
  }
}
