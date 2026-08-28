import http from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { AppError, cleanText } from '../shared/validation.mjs'

const XPRA_PORT_MIN = 6200
const XPRA_PORT_MAX = 6279
const XPRA_DESKTOP_WIDTH = 1280
const VIEWER_COOKIE = 'jiuli_pwx_viewer'
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

export function isAllowedXpraLoopbackPort(value) {
  const port = Number(value)
  return Number.isInteger(port) && port >= XPRA_PORT_MIN && port <= XPRA_PORT_MAX
}

export function xpraGatewayPrefix(accountId) {
  return `/api/channels/personal-wechat/accounts/${encodeURIComponent(accountId)}/remote-view/session`
}

export function buildXpraGatewayUrl(accountId, viewerToken) {
  // Xpra's HTML client uses override_width to render a fixed-size desktop
  // inside a smaller iframe without changing the server framebuffer.  With a
  // 1280x800 (8:5) iframe this presents the complete desktop instead of a
  // clipped viewport while --resize-display=no preserves OCR coordinates.
  const params = new URLSearchParams({
    token: String(viewerToken || ''),
    override_width: String(XPRA_DESKTOP_WIDTH),
    floating_menu: 'false',
    keyboard: 'false',
    clipboard: 'false',
    printing: 'false',
    file_transfer: 'false',
    remote_logging: 'false',
  })
  return `${xpraGatewayPrefix(accountId)}/?${params}`
}

function matchGatewayPath(pathname) {
  const match = pathname.match(
    /^\/api\/channels\/personal-wechat\/accounts\/(pwx_[A-Za-z0-9-]+)\/remote-view\/session(?:\/(.*))?$/,
  )
  if (!match) return null
  return {
    accountId: match[1],
    suffix: match[2] || '',
    prefix: xpraGatewayPrefix(match[1]),
  }
}

function cookieValues(header = '') {
  const values = new Map()
  for (const part of String(header || '').split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    const key = part.slice(0, separator).trim()
    const rawValue = part.slice(separator + 1).trim()
    try {
      values.set(key, decodeURIComponent(rawValue))
    } catch {
      values.set(key, '')
    }
  }
  return values
}

function requestViewerToken(request, url) {
  const queryToken = cleanText(url.searchParams.get('token'), 256)
  if (queryToken) return { token: queryToken, explicit: true }
  const headerToken = cleanText(request.headers['x-viewer-token'], 256)
  if (headerToken) return { token: headerToken, explicit: true }
  return {
    token: cleanText(cookieValues(request.headers.cookie).get(VIEWER_COOKIE), 256),
    explicit: false,
  }
}

function resolveGatewayTarget(runtime, request, url, route) {
  const controller = runtime.personalWechatRuntimeController
  const store = runtime.platformStore
  const instanceManager = runtime.desktopInstances
  if (!controller || !store || !instanceManager) {
    throw new AppError('Xpra Gateway 未配置', 503, 'xpra_gateway_unavailable')
  }
  const account = controller.assertEnabled(route.accountId)
  const state = store.getPersonalWechatRuntimeState?.(route.accountId)
  if (state?.remoteTransport !== 'xpra' || !isAllowedXpraLoopbackPort(state.remotePort)) {
    throw new AppError('Xpra loopback 端口未就绪', 503, 'xpra_target_unavailable')
  }
  const instance = instanceManager.getInstance(account.desktopInstanceId)
  if (!instance) throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
  const credential = requestViewerToken(request, url)
  instanceManager.assertViewerAccess(instance.instanceId, credential.token)
  return {
    account,
    instance,
    port: Number(state.remotePort),
    token: credential.token,
    explicitToken: credential.explicit,
  }
}

function upstreamPath(url, route) {
  const params = new URLSearchParams(url.searchParams)
  params.delete('token')
  const query = params.toString()
  return `/${route.suffix}${query ? `?${query}` : ''}`
}

function filteredRequestHeaders(headers, { port, route }) {
  const next = {}
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase()
    if (HOP_BY_HOP_HEADERS.has(lower) || lower === 'host' || lower === 'cookie'
      || lower === 'x-viewer-token') continue
    next[lower] = value
  }
  next.host = `127.0.0.1:${port}`
  next['accept-encoding'] = 'identity'
  next['x-forwarded-prefix'] = `${route.prefix}/`
  const upstreamCookies = String(headers.cookie || '')
    .split(';')
    .map((value) => value.trim())
    .filter((value) => value && !value.startsWith(`${VIEWER_COOKIE}=`))
  if (upstreamCookies.length) next.cookie = upstreamCookies.join('; ')
  return next
}

function filteredResponseHeaders(headers, route) {
  const next = {}
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase()
    if (HOP_BY_HOP_HEADERS.has(lower) || lower === 'content-length' || lower === 'set-cookie'
      || lower === 'x-frame-options' || lower === 'content-security-policy') continue
    next[key] = value
  }
  const upstreamPolicy = String(headers['content-security-policy'] || '')
  next['content-security-policy'] = /frame-ancestors\s+[^;]+;?/i.test(upstreamPolicy)
    ? upstreamPolicy.replace(/frame-ancestors\s+[^;]+;?/i, "frame-ancestors 'self';")
    : `${upstreamPolicy}${upstreamPolicy && !upstreamPolicy.endsWith(';') ? ';' : ''} frame-ancestors 'self';`.trim()
  const location = headers.location
  if (typeof location === 'string' && location.startsWith('/')) {
    next.location = `${route.prefix}${location}`
  }
  const upstreamCookies = Array.isArray(headers['set-cookie']) ? headers['set-cookie'] : []
  if (upstreamCookies.length) {
    next['set-cookie'] = upstreamCookies.map((cookie) => {
      if (/;\s*path=/i.test(cookie)) return cookie.replace(/;\s*path=[^;]*/i, `; Path=${route.prefix}/`)
      return `${cookie}; Path=${route.prefix}/`
    })
  }
  return next
}

function viewerCookie(target, route, request) {
  const secure = request.socket?.encrypted ? '; Secure' : ''
  return `${VIEWER_COOKIE}=${encodeURIComponent(target.token)}; Path=${route.prefix}/; HttpOnly; SameSite=Strict${secure}`
}

function appendSetCookie(headers, cookie) {
  const existing = headers['set-cookie']
  if (!existing) headers['set-cookie'] = [cookie]
  else if (Array.isArray(existing)) headers['set-cookie'] = [...existing, cookie]
  else headers['set-cookie'] = [existing, cookie]
}

function rewriteHtml(body, route) {
  const base = `${route.prefix}/`
  let output = body
    .replace(/\b(href|src|action)=(['"])\/(?!\/)/gi, `$1=$2${base}`)
    .replace(/url\((['"]?)\/(?!\/)/gi, `url($1${base}`)
  if (!/<base\b/i.test(output)) {
    output = output.replace(/<head([^>]*)>/i, `<head$1><base href="${base}">`)
  }
  return output
}

function sendProxyError(response, error, logger) {
  logger.warn('xpra_http_proxy_error', { error: error.message })
  if (response.headersSent) {
    response.destroy(error)
    return
  }
  response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify({ error: 'xpra_proxy_failed', message: 'Xpra 远程视图暂时不可用' }))
}

export async function handleXpraHttpGateway(runtime, request, response, url) {
  const route = matchGatewayPath(url.pathname)
  if (!route) return false
  const target = resolveGatewayTarget(runtime, request, url, route)
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw new AppError('Xpra Gateway 仅允许只读 HTTP 请求', 405, 'xpra_method_not_allowed')
  }
  const headers = filteredRequestHeaders(request.headers, { port: target.port, route })

  const proxy = http.request({
    hostname: '127.0.0.1',
    port: target.port,
    method: request.method,
    path: upstreamPath(url, route),
    headers,
  })

  proxy.on('response', (upstream) => {
    upstream.on('error', (error) => sendProxyError(response, error, runtime.logger || console))
    const responseHeaders = filteredResponseHeaders(upstream.headers, route)
    if (target.explicitToken) appendSetCookie(responseHeaders, viewerCookie(target, route, request))
    const contentType = String(upstream.headers['content-type'] || '').toLowerCase()
    if (!contentType.includes('text/html')) {
      response.writeHead(upstream.statusCode || 502, responseHeaders)
      upstream.pipe(response)
      return
    }

    const chunks = []
    let size = 0
    upstream.on('data', (chunk) => {
      size += chunk.length
      if (size > 8 * 1024 * 1024) {
        proxy.destroy(new Error('Xpra HTML response is too large'))
        return
      }
      chunks.push(chunk)
    })
    upstream.on('end', () => {
      if (response.writableEnded) return
      const body = Buffer.from(rewriteHtml(Buffer.concat(chunks).toString('utf8'), route))
      responseHeaders['content-length'] = String(body.length)
      response.writeHead(upstream.statusCode || 502, responseHeaders)
      response.end(body)
    })
  })
  proxy.on('error', (error) => sendProxyError(response, error, runtime.logger || console))
  request.on('aborted', () => proxy.destroy())
  request.pipe(proxy)
  return true
}

function writeUpgradeError(socket, status, message) {
  if (socket.destroyed) return
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${message}`)
  socket.destroy()
}

function websocketProtocols(header) {
  return String(header || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

export function attachXpraWebSocketGateway(server, runtime) {
  const wss = new WebSocketServer({ noServer: true })
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
    const route = matchGatewayPath(url.pathname)
    if (!route) return

    let target
    try {
      target = resolveGatewayTarget(runtime, request, url, route)
    } catch (error) {
      const status = error.status === 404 ? '404 Not Found'
        : error.status === 503 ? '503 Service Unavailable'
          : '403 Forbidden'
      writeUpgradeError(socket, status, error.message)
      return
    }

    const protocols = websocketProtocols(request.headers['sec-websocket-protocol'])
    const upstreamUrl = `ws://127.0.0.1:${target.port}${upstreamPath(url, route)}`
    const upstream = new WebSocket(upstreamUrl, protocols.length ? protocols : undefined, {
      headers: {
        'X-Forwarded-Prefix': `${route.prefix}/`,
      },
      handshakeTimeout: 10_000,
    })
    let client = null
    let settled = false

    const failBeforeUpgrade = (error) => {
      if (settled) return
      settled = true
      runtime.logger?.warn?.('xpra_ws_upstream_error', {
        accountId: route.accountId,
        error: error.message,
      })
      writeUpgradeError(socket, '502 Bad Gateway', 'Xpra WebSocket unavailable')
    }

    upstream.once('error', failBeforeUpgrade)
    upstream.once('close', () => {
      if (!settled) failBeforeUpgrade(new Error('Xpra WebSocket closed before upgrade'))
    })
    upstream.once('open', () => {
      if (settled) return
      settled = true
      upstream.off('error', failBeforeUpgrade)
      wss.handleUpgrade(request, socket, head, (accepted) => {
        client = accepted
        const closeBoth = () => {
          if (client?.readyState === WebSocket.OPEN) client.close()
          if (upstream.readyState === WebSocket.OPEN) upstream.close()
        }
        client.on('message', (data, isBinary) => upstream.send(data, { binary: isBinary }))
        upstream.on('message', (data, isBinary) => client.send(data, { binary: isBinary }))
        client.on('close', closeBoth)
        upstream.on('close', closeBoth)
        client.on('error', closeBoth)
        upstream.on('error', (error) => {
          runtime.logger?.warn?.('xpra_ws_proxy_error', {
            accountId: route.accountId,
            error: error.message,
          })
          closeBoth()
        })
      })
    })
  })
}
