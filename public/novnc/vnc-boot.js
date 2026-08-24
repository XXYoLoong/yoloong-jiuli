const errEl = document.getElementById('boot-error')

function showError(msg) {
  errEl.textContent = msg
  errEl.style.display = 'flex'
}

function hideError() {
  errEl.style.display = 'none'
}

async function loadRfbModule() {
  const candidates = ['/novnc/novnc-bundle.js', '/novnc/core/rfb.js']
  let lastError = null
  for (const url of candidates) {
    try {
      return await import(url)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError || new Error('noVNC module unavailable')
}

try {
  const { default: RFB } = await loadRfbModule()

  const params = new URLSearchParams(window.location.search)
  const path = (params.get('path') || 'websockify').replace(/^\//, '')
  const token = params.get('token') || ''
  const resize = params.get('resize') || ''

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  let wsUrl = `${protocol}//${window.location.host}/${path}`
  if (token) {
    wsUrl += `${wsUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
  }

  const rfb = new RFB(document.getElementById('screen'), wsUrl, { wsProtocols: ['binary'] })

  rfb.showDotCursor = false
  rfb.clipViewport = true

  if (resize === 'scale') {
    rfb.scaleViewport = true
    rfb.resizeSession = false
  }

  function notifyParent(event, detail = {}) {
    try {
      window.parent?.postMessage(
        { type: 'miaomiao-vnc', event, ...detail },
        window.location.origin,
      )
    } catch { /* ignore */ }
  }

  function applyViewOnly(enabled) {
    rfb.viewOnly = Boolean(enabled)
    document.body.classList.toggle('view-only', Boolean(enabled))
  }

  let lastActivityNotify = 0
  function notifyActivity() {
    const now = Date.now()
    if (now - lastActivityNotify < 8000) return
    lastActivityNotify = now
    notifyParent('activity')
  }

  rfb.addEventListener('connect', () => {
    document.title = 'MiaoMiao Remote Desktop — Connected'
    hideError()
    notifyParent('connected')
    notifyParent('ready')
  })

  rfb.addEventListener('disconnect', (event) => {
    const clean = Boolean(event.detail?.clean)
    notifyParent('disconnected', { clean })
    if (!clean) {
      showError('连接断开，正在自动重连…')
      window.setTimeout(() => {
        try {
          rfb.connect(wsUrl)
        } catch { /* parent may reload iframe */ }
      }, 3000)
    }
  })

  rfb.addEventListener('securityfailure', (event) => {
    showError(`VNC 安全握手失败：${event.detail?.reason || 'unknown'}`)
  })

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return
    const data = event.data
    if (!data || data.type !== 'miaomiao-vnc') return
    if (data.command === 'setViewOnly') {
      applyViewOnly(Boolean(data.value))
    }
  })

  notifyParent('ready')
} catch (error) {
  showError(`noVNC 加载失败：${error.message}`)
}
