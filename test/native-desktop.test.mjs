import test from 'node:test'
import assert from 'node:assert/strict'
import { DesktopInstanceManager } from '../src/desktop/instance-manager.mjs'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { mkdtemp, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NativeDesktopRunner } from '../src/desktop/native-desktop-runner.mjs'

test('native mode getViewerInfo exposes novncUrl when vncPort set', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-native-viewer-'))
  const store = new PlatformStore(dataDir)
  await store.load()
  const mgr = new DesktopInstanceManager({ store, dataDir, mode: 'native', nativeRunner: null })
  const instance = await mgr.createInstance()
  await store.updateDesktopInstance(instance.instanceId, {
    status: 'running',
    vncPort: 5999,
    viewerToken: 'testtoken',
  })
  const info = mgr.getViewerInfo(instance.instanceId, 'testtoken')
  assert.equal(info.streamType, 'vnc')
  assert.ok(info.novncUrl?.includes('/novnc/vnc.html'))
  assert.ok(info.novncUrl?.includes('vnc/ws'))
  assert.ok(info.novncUrl?.includes('token=testtoken'))
  await rm(dataDir, { recursive: true, force: true })
})

test('vnc.html client page is shipped for noVNC viewer', async () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const vncHtml = join(here, '..', 'public', 'novnc', 'vnc.html')
  const vncBoot = join(here, '..', 'public', 'novnc', 'vnc-boot.js')
  await access(vncHtml)
  await access(vncBoot)
  const { readFile } = await import('node:fs/promises')
  const html = await readFile(vncHtml, 'utf8')
  assert.match(html, /src="\/novnc\/vnc-boot\.js(?:\?[^\"]*)?"/)
  assert.doesNotMatch(html, /<script[^>]*>\s*const errEl/)
})

test('native desktop runner ensureAvailable throws when deps missing', async () => {
  const runner = new NativeDesktopRunner({ logger: console })
  if (process.platform === 'win32') {
    await assert.rejects(() => runner.ensureAvailable(), (error) => error.code === 'native_desktop_deps_missing')
  }
})
