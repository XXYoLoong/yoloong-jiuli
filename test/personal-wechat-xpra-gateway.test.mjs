import http from 'node:http'
import test from 'node:test'
import assert from 'node:assert/strict'
import { WebSocket, WebSocketServer } from 'ws'
import { AppError } from '../src/shared/validation.mjs'
import { createAppServer } from '../src/server.mjs'

const quietLogger = { info() {}, warn() {}, error() {} }

async function listen(server, port = 0) {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return server.address().port
}

async function listenOnXpraPort(server) {
  for (let port = 6200; port <= 6279; port += 1) {
    try {
      return await listen(server, port)
    } catch (error) {
      server.removeAllListeners('error')
      if (error.code !== 'EADDRINUSE') throw error
    }
  }
  throw new Error('No free Xpra test port')
}

async function closeServer(server) {
  await new Promise((resolve) => server.close(resolve))
}

function wsConnect(url, options = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options)
    ws.once('open', () => resolve(ws))
    ws.once('error', reject)
    ws.once('unexpected-response', (_request, response) => {
      reject(Object.assign(new Error(`Unexpected response ${response.statusCode}`), {
        statusCode: response.statusCode,
      }))
    })
  })
}

function makeRuntime(remotePort) {
  const state = {
    remoteTransport: 'xpra',
    remotePort,
  }
  const account = { id: 'pwx_gateway', desktopInstanceId: 'desk_gateway' }
  const instance = {
    instanceId: 'desk_gateway',
    viewerToken: 'viewer-secret',
    status: 'running',
  }
  const calls = { assertEnabled: 0, status: 0, control: 0 }
  return {
    state,
    calls,
    runtime: {
      logger: quietLogger,
      platformStore: {
        getPersonalWechatRuntimeState: (accountId) => accountId === account.id ? state : null,
      },
      desktopInstances: {
        getInstance: (instanceId) => instanceId === instance.instanceId ? instance : null,
        assertViewerAccess: (instanceId, token) => {
          if (instanceId !== instance.instanceId) {
            throw new AppError('Desktop 实例不存在', 404, 'desktop_not_found')
          }
          if (!token || token !== instance.viewerToken) {
            throw new AppError('Viewer Token 无效', 403, 'invalid_viewer_token')
          }
          return instance
        },
      },
      personalWechatRuntimeController: {
        assertEnabled: (accountId) => {
          calls.assertEnabled += 1
          if (accountId !== account.id) {
            throw new AppError('账号未启用', 409, 'personal_runtime_v2_not_enabled')
          }
          return account
        },
        status: () => { calls.status += 1 },
        start: () => { calls.control += 1 },
      },
    },
  }
}

test('Xpra same-origin gateway proxies HTTP/HTML and enforces token plus SQL port allowlist', async (t) => {
  const upstreamRequests = []
  const upstream = http.createServer((request, response) => {
    upstreamRequests.push({ url: request.url, host: request.headers.host })
    if (request.url === '/') {
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'xpra_session=abc; Path=/',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
      })
      response.end('<html><head><title>Xpra</title></head><body><a href="/Info">Info</a><script src="js/client.js"></script></body></html>')
      return
    }
    if (request.url === '/Info?hello=1') {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ ok: true }))
      return
    }
    response.writeHead(404)
    response.end()
  })
  const xpraPort = await listenOnXpraPort(upstream)
  t.after(() => closeServer(upstream))

  const harness = makeRuntime(xpraPort)
  const core = createAppServer(harness.runtime)
  const corePort = await listen(core)
  t.after(() => closeServer(core))
  const prefix = `/api/channels/personal-wechat/accounts/pwx_gateway/remote-view/session`
  const root = `http://127.0.0.1:${corePort}${prefix}`

  const initial = await fetch(`${root}/?token=viewer-secret`)
  assert.equal(initial.status, 200)
  const html = await initial.text()
  assert.match(html, new RegExp(`<base href="${prefix}/">`))
  assert.match(html, new RegExp(`href="${prefix}/Info"`))
  const setCookie = initial.headers.get('set-cookie')
  assert.match(setCookie, /jiuli_pwx_viewer=viewer-secret/)
  assert.match(setCookie, new RegExp(`Path=${prefix}/`))
  assert.match(setCookie, /xpra_session=abc/)
  assert.equal(initial.headers.get('x-frame-options'), null)
  assert.match(initial.headers.get('content-security-policy'), /frame-ancestors 'self'/)
  assert.deepEqual(upstreamRequests[0], { url: '/', host: `127.0.0.1:${xpraPort}` })

  const viewerCookie = setCookie.split(',').find((value) => value.includes('jiuli_pwx_viewer'))
    .trim().split(';')[0]
  const info = await fetch(`${root}/Info?hello=1`, { headers: { Cookie: viewerCookie } })
  assert.equal(info.status, 200)
  assert.deepEqual(await info.json(), { ok: true })
  assert.equal(upstreamRequests[1].url, '/Info?hello=1')

  assert.equal((await fetch(`${root}/Info`)).status, 403)
  assert.equal((await fetch(`${root}/Info?token=wrong`, { headers: { Cookie: viewerCookie } })).status, 403)
  assert.equal((await fetch(`${root}/Info?token=viewer-secret`, { method: 'POST' })).status, 405)

  harness.state.remotePort = 6280
  assert.equal((await fetch(`${root}/?token=viewer-secret`)).status, 503)
  assert.equal(upstreamRequests.length, 2)
  assert.equal(harness.calls.status, 0)
  assert.equal(harness.calls.control, 0)
})

test('Xpra gateway proxies WebSocket frames bidirectionally and rejects absent or wrong tokens', async (t) => {
  const upstream = http.createServer()
  const upstreamWss = new WebSocketServer({ noServer: true })
  upstream.on('upgrade', (request, socket, head) => {
    upstreamWss.handleUpgrade(request, socket, head, (ws) => {
      ws.on('message', (data, isBinary) => ws.send(Buffer.concat([Buffer.from('xpra:'), data]), { binary: isBinary }))
    })
  })
  const xpraPort = await listenOnXpraPort(upstream)
  t.after(() => {
    upstreamWss.close()
    return closeServer(upstream)
  })

  const harness = makeRuntime(xpraPort)
  const core = createAppServer(harness.runtime)
  const corePort = await listen(core)
  t.after(() => closeServer(core))
  const base = `ws://127.0.0.1:${corePort}/api/channels/personal-wechat/accounts/pwx_gateway/remote-view/session/ws`

  const ws = await wsConnect(`${base}?token=viewer-secret`)
  const reply = new Promise((resolve) => ws.once('message', (data) => resolve(data.toString())))
  ws.send('hello')
  assert.equal(await reply, 'xpra:hello')
  ws.close()

  await assert.rejects(wsConnect(base), (error) => error.statusCode === 403)
  await assert.rejects(wsConnect(`${base}?token=wrong`), (error) => error.statusCode === 403)
  assert.equal(harness.calls.status, 0)
  assert.equal(harness.calls.control, 0)
})
