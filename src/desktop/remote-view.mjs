import { AppError } from '../shared/validation.mjs'

/**
 * Remote desktop viewer helpers. Production can proxy noVNC; mock mode returns SVG frame.
 */
export class RemoteViewService {
  constructor({ instanceManager }) {
    this.instanceManager = instanceManager
  }

  getViewerPayload(instanceId, token) {
    return this.instanceManager.getAuthorizedViewerInfo(instanceId, token)
  }

  renderMockFrame(instance) {
    const title = instance.displayName || 'Linux 微信客户端'
    const status = instance.wechatStatus || 'unknown'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640" viewBox="0 0 960 640">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs>
      <rect width="960" height="640" fill="url(#g)"/>
      <rect x="40" y="40" width="880" height="560" rx="16" fill="#111827" stroke="#334155"/>
      <text x="80" y="100" fill="#e2e8f0" font-size="28" font-family="sans-serif">${title}</text>
      <text x="80" y="140" fill="#94a3b8" font-size="16" font-family="sans-serif">状态: ${status}</text>
      <rect x="80" y="180" width="320" height="360" rx="12" fill="#0b1220" stroke="#475569"/>
      <text x="110" y="220" fill="#cbd5e1" font-size="14">会话列表 (Mock)</text>
      <rect x="440" y="180" width="440" height="360" rx="12" fill="#0b1220" stroke="#475569"/>
      <text x="470" y="220" fill="#cbd5e1" font-size="14">聊天窗口 (Mock Remote Desktop)</text>
    </svg>`
    return {
      contentType: 'image/svg+xml; charset=utf-8',
      body: svg,
    }
  }

  renderFrame(instanceId, token) {
    const info = this.instanceManager.getAuthorizedViewerInfo(instanceId, token)
    const instance = this.instanceManager.getInstance(instanceId)
    if (!instance || instance.status !== 'running') {
      throw new AppError('Desktop 未运行', 400, 'desktop_not_running')
    }
    if (info.streamType === 'mock-frame') {
      return this.renderMockFrame(instance)
    }
    throw new AppError('VNC 代理尚未配置', 501, 'vnc_proxy_unavailable')
  }
}
