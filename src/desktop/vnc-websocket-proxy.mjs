import net from 'node:net'
import { WebSocketServer } from 'ws'
import { cleanText } from '../shared/validation.mjs'

export function authorizeVncViewer(instanceManager, instanceId, token) {
  return instanceManager.assertViewerAccess(instanceId, token)
}

/**
 * WebSocket (noVNC) → TCP (x11vnc) bridge with proper frame handling.
 */
export function attachVncWebSocketProxy(server, { instanceManager, logger = console }) {
  const wss = new WebSocketServer({ noServer: true })

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
    const match = url.pathname.match(
      /^\/api\/channels\/personal-wechat\/instances\/([^/]+)\/vnc\/ws$/,
    )
    if (!match) return

    const instanceId = cleanText(match[1], 128)
    const token = cleanText(url.searchParams.get('token'), 256)
    let instance
    try {
      instance = authorizeVncViewer(instanceManager, instanceId, token)
    } catch (error) {
      const status = error.status === 404 ? '404 Not Found' : '403 Forbidden'
      socket.write(`HTTP/1.1 ${status}\r\n\r\n`)
      socket.destroy()
      return
    }
    if (!instance.vncPort || instance.status !== 'running') {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
      socket.destroy()
      return
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      const target = net.connect(instance.vncPort, '127.0.0.1')

      const closeBoth = () => {
        try { ws.close() } catch { /* ignore */ }
        try { target.destroy() } catch { /* ignore */ }
      }

      target.on('connect', () => {
        ws.on('message', (data) => {
          target.write(Buffer.isBuffer(data) ? data : Buffer.from(data))
        })
        target.on('data', (chunk) => {
          if (ws.readyState === ws.OPEN) ws.send(chunk)
        })
      })

      ws.on('close', closeBoth)
      ws.on('error', (error) => {
        logger.warn('vnc_ws_client_error', { instanceId, error: error.message })
        closeBoth()
      })
      target.on('error', (error) => {
        logger.warn('vnc_proxy_error', { instanceId, error: error.message })
        closeBoth()
      })
      target.on('close', closeBoth)
    })
  })
}
