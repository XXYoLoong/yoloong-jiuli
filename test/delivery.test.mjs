import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRuntime, createAppServer } from '../src/server.mjs'

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

function close(server) {
  return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
}

test('Legacy Android bridge endpoints are removed with 410', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-delivery-'))
  const gateway = {
    configured: true,
    model: 'deepseek-v4-pro',
    async generate() {
      return { content: '已收到。', model: 'deepseek-v4-pro' }
    },
  }
  const runtime = await buildRuntime({
    dataDir,
    gateway,
  })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const replyResponse = await fetch(`${base}/wechat/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        eventId: 'evt-delivery-1',
        conversation: { type: 'private', name: '游龙' },
        sender: { name: '游龙' },
        message: { type: 'text', content: '你好' },
        timestamp: Date.now(),
      }),
    })
    const reply = await replyResponse.json()
    assert.equal(replyResponse.status, 410)
    assert.equal(reply.error, 'legacy_android_bridge_removed')

    const ackResponse = await fetch(`${base}/v1/wechat/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventId: 'evt-delivery-1', status: 'verified' }),
    })
    const ack = await ackResponse.json()
    assert.equal(ackResponse.status, 410)
    assert.equal(ack.error, 'legacy_android_bridge_removed')
  } finally {
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})
