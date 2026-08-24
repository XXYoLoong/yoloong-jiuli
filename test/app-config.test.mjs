import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAppConfig } from '../src/infrastructure/config/app-config.mjs'

test('background workers remain enabled unless staging explicitly disables them', () => {
  assert.equal(loadAppConfig({}).service.disableWorkers, false)
  assert.equal(loadAppConfig({ MIAOMIAO_DISABLE_WORKERS: 'true' }).service.disableWorkers, true)
  assert.equal(loadAppConfig({ MIAOMIAO_DISABLE_WORKERS: '0' }).service.disableWorkers, false)
})
