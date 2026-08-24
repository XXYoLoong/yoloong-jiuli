import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRuntime, createAppServer } from '../src/server.mjs'

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`))
  })
}

function close(server) {
  return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
}

test('platform APIs expose overview models tools and system without secrets', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-platform-'))
  const runtime = await buildRuntime({ dataDir, disableWorkers: true })
  const server = createAppServer(runtime)
  const base = await listen(server)
  try {
    const overview = await (await fetch(`${base}/api/overview`)).json()
    assert.equal(overview.services.agent, 'ok')
    assert.ok(overview.metrics)

    const models = await (await fetch(`${base}/api/models`)).json()
    assert.equal(models.providers[0].providerId, 'deepseek')
    assert.notEqual(models.providers[0].apiKey, process.env.DEEPSEEK_API_KEY)

    const tools = await (await fetch(`${base}/api/tools`)).json()
    assert.ok(Array.isArray(tools.tools))
    assert.ok(tools.tools.length >= 1)

    const system = await (await fetch(`${base}/api/system`)).json()
    assert.equal(system.ilinkBaseUrl, 'https://ilinkai.weixin.qq.com')
    assert.equal(system.ilinkBotType, 3)
  } finally {
    runtime.shutdown?.()
    await close(server)
    await rm(dataDir, { recursive: true, force: true })
  }
})
