import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const sourcePath = join(here, '..', 'public', 'js', 'ui-platform.js')
const source = await readFile(sourcePath, 'utf8')

class FakeClassList {
  constructor(value = '') {
    this.values = new Set(String(value).split(/\s+/).filter(Boolean))
  }

  contains(value) { return this.values.has(value) }

  toggle(value, force) {
    const enabled = force === undefined ? !this.values.has(value) : Boolean(force)
    if (enabled) this.values.add(value)
    else this.values.delete(value)
    return enabled
  }
}

class FakeNode {
  constructor({ className = '', ownerDocument = null } = {}) {
    this.classList = new FakeClassList(className)
    this.ownerDocument = ownerDocument
    this.hidden = false
    this.disabled = false
    this.textContent = ''
    this.attributes = new Map()
    this.children = new Map()
  }

  querySelector(selector) { return this.children.get(selector) || null }

  setAttribute(name, value) { this.attributes.set(name, String(value)) }

  getAttribute(name) { return this.attributes.get(name) ?? null }

  closest() { return null }
}

class FakeRoot extends FakeNode {
  constructor() {
    const ownerDocument = { activeElement: null }
    super({ ownerDocument })
    this._innerHTML = ''
    this.nodes = new Map()
    this.listeners = new Map()
  }

  set innerHTML(value) {
    this._innerHTML = String(value)
    this.nodes = new Map()
    if (this._innerHTML.includes('pwx-remote-frame')) {
      const className = this._innerHTML.match(/<iframe class="([^"]+)"/)?.[1] || ''
      const src = this._innerHTML.match(/<iframe[^>]+src="([^"]*)"/)?.[1] || ''
      const frame = new FakeNode({ className, ownerDocument: this.ownerDocument })
      frame.src = src
      frame.messages = []
      frame.contentWindow = { postMessage: (message) => frame.messages.push(message) }
      frame.blur = () => {
        frame.blurred = true
        if (this.ownerDocument.activeElement === frame) this.ownerDocument.activeElement = null
      }
      this.nodes.set('iframe.pwx-remote-frame', frame)

      const shield = new FakeNode({ className: 'pwx-interaction-shield', ownerDocument: this.ownerDocument })
      shield.hidden = true
      shield.children.set('.pwx-viewer-mode-badge', new FakeNode({ className: 'pwx-viewer-mode-badge' }))
      this.nodes.set('.pwx-interaction-shield', shield)

      const manualControl = new FakeNode({ className: 'pwx-manual-control-toggle', ownerDocument: this.ownerDocument })
      manualControl.setAttribute('aria-pressed', 'false')
      this.nodes.set('#pwx-manual-control-toggle', manualControl)

      const overlay = new FakeNode({ className: 'pwx-vnc-overlay' })
      overlay.hidden = true
      overlay.children.set('.pwx-vnc-overlay-msg', new FakeNode())
      this.nodes.set('.pwx-vnc-overlay', overlay)

      this.inlineReconnect = new FakeNode()
      this.fabReconnect = new FakeNode({ className: 'pwx-vnc-reconnect-fab' })
    }
    if (this._innerHTML.includes('pwx-mock-frame')) {
      this.nodes.set('.pwx-mock-frame', new FakeNode({ className: 'pwx-mock-frame' }))
    }
  }

  get innerHTML() { return this._innerHTML }

  querySelector(selector) { return this.nodes.get(selector) || null }

  querySelectorAll(selector) {
    if (selector === '.pwx-vnc-reconnect-fab, #pwx-reconnect-inline' && this.fabReconnect) {
      return [this.fabReconnect, this.inlineReconnect]
    }
    return []
  }

  addEventListener(type, listener) { this.listeners.set(type, listener) }
}

function loadPlatform() {
  const messageListeners = []
  const storage = new Map()
  const windowRef = {
    MiaoMiaoUtils: {
      escapeHtml: (value) => String(value ?? ''),
      formatTime: () => '',
      statusBadge: () => '',
    },
    MiaoMiaoVisuals: { initHomeVisuals() {}, destroyHomeVisuals() {} },
    localStorage: {
      getItem: (key) => storage.get(key) || null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    location: { origin: 'https://jiuli.test' },
    addEventListener(type, listener) {
      if (type === 'message') messageListeners.push(listener)
    },
    setTimeout,
    clearTimeout,
  }
  windowRef.window = windowRef
  vm.runInNewContext(source, {
    window: windowRef,
    URL,
    Date,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  }, { filename: sourcePath })
  return { platform: windowRef.MiaoMiaoPlatform, windowRef, messageListeners }
}

test('normalizes new remoteView contract and legacy viewer fallbacks', () => {
  const { platform } = loadPlatform()
  const xpra = platform.normalizeRemoteWechatView({
    id: 'pwx_1',
    remoteView: { transport: 'xpra', url: '/api/pwx_1/remote-view/' },
    viewer: { novncUrl: '/legacy' },
  })
  assert.equal(xpra.transport, 'xpra')
  assert.equal(xpra.url, '/api/pwx_1/remote-view/')

  const novnc = platform.normalizeRemoteWechatView({ id: 'pwx_2', viewer: { novncUrl: '/novnc/vnc.html' } })
  assert.equal(novnc.transport, 'novnc')

  const mock = platform.normalizeRemoteWechatView({ id: 'pwx_3', viewer: { viewerUrl: '/mock.svg' } })
  assert.equal(mock.transport, 'mock')
})

test('selected account remains stable when API account order changes', () => {
  const { platform } = loadPlatform()
  const first = platform.selectPwxAccount([{ id: 'pwx_a' }, { id: 'pwx_b' }])
  assert.equal(first.id, 'pwx_a')
  const reordered = platform.selectPwxAccount([{ id: 'pwx_b' }, { id: 'pwx_a' }])
  assert.equal(reordered.id, 'pwx_a')
})

test('RemoteWechatView requires an explicit click gate before MANUAL input is enabled', async () => {
  const { platform } = loadPlatform()
  const root = new FakeRoot()
  const states = []
  const controlChanges = []
  const view = platform.createRemoteWechatView({
    root,
    onStateChange: (state) => states.push(state),
    onManualControlChange: async (enabled) => {
      controlChanges.push(enabled)
      return { mode: 'MANUAL', uiLock: { state: 'idle' } }
    },
  })
  const descriptor = { accountId: 'pwx_1', transport: 'novnc', url: '/novnc/vnc.html?token=one' }

  view.attach(descriptor, { mode: 'AGENT', uiLock: null })
  const firstFrame = root.querySelector('iframe.pwx-remote-frame')
  assert.ok(firstFrame)
  assert.equal(root.querySelector('.pwx-interaction-shield').hidden, false)
  assert.equal(firstFrame.messages.at(-1).value, true)

  view.attach(descriptor, { mode: 'MANUAL', uiLock: { state: 'idle' } })
  assert.equal(root.querySelector('iframe.pwx-remote-frame'), firstFrame)
  assert.equal(root.querySelector('.pwx-interaction-shield').hidden, false)
  assert.equal(firstFrame.messages.at(-1).value, true)

  assert.equal(await view.setManualControl(true), true)
  assert.equal(root.querySelector('.pwx-interaction-shield').hidden, true)
  assert.equal(firstFrame.messages.at(-1).value, false)
  assert.equal(root.querySelector('#pwx-manual-control-toggle').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(controlChanges, [true])

  root.ownerDocument.activeElement = firstFrame
  view.updateInteraction({ mode: 'MANUAL', uiLock: { state: 'held' } })
  assert.equal(firstFrame.blurred, true)
  assert.equal(root.querySelector('.pwx-interaction-shield').hidden, false)
  assert.equal(root.querySelector('.pwx-interaction-shield').querySelector('.pwx-viewer-mode-badge').textContent, '自动操作中…')
  assert.equal(root.querySelector('#pwx-manual-control-toggle').getAttribute('aria-pressed'), 'false')

  await view.reconnect()
  assert.match(firstFrame.src, /[?&]_t=\d+/)
  assert.ok(states.includes('reconnecting'))
  view.detach()
})

test('RemoteWechatView switches transport, preserves mock, and detach removes the view', () => {
  const { platform } = loadPlatform()
  const root = new FakeRoot()
  const states = []
  const view = platform.createRemoteWechatView({ root, onStateChange: (state) => states.push(state) })

  view.attach({ accountId: 'pwx_1', transport: 'novnc', url: '/novnc/vnc.html' }, { mode: 'VIEW' })
  const novncFrame = root.querySelector('iframe.pwx-remote-frame')
  view.attach({ accountId: 'pwx_1', transport: 'xpra', url: '/api/pwx_1/remote-view/' }, { mode: 'VIEW' })
  const xpraFrame = root.querySelector('iframe.pwx-remote-frame')
  assert.notEqual(xpraFrame, novncFrame)
  assert.match(root.innerHTML, /pwx-xpra/)

  view.attach({ accountId: 'pwx_1', transport: 'mock', url: '/mock.svg' }, { mode: 'MANUAL' })
  assert.ok(root.querySelector('.pwx-mock-frame'))
  assert.equal(root.querySelector('iframe.pwx-remote-frame'), null)

  view.detach()
  assert.equal(root.innerHTML, '')
  assert.equal(states.at(-1), 'detached')
})

test('RemoteWechatView rejects cross-origin transport URLs', () => {
  const { platform } = loadPlatform()
  const root = new FakeRoot()
  const states = []
  const view = platform.createRemoteWechatView({ root, onStateChange: (state) => states.push(state) })
  const attached = view.attach({
    accountId: 'pwx_1',
    transport: 'xpra',
    url: 'http://127.0.0.1:6204/',
  }, { mode: 'VIEW' })
  assert.equal(attached, false)
  assert.equal(root.querySelector('iframe.pwx-remote-frame'), null)
  assert.equal(states.at(-1), 'error')
})

test('reconnect and route destroy contain no runtime or logout side effects', () => {
  const reconnectBody = source.match(/async function reconnect\(\) \{([\s\S]*?)\n    function detach\(\)/)?.[1] || ''
  assert.ok(reconnectBody)
  assert.doesNotMatch(reconnectBody, /fetchJson|login\/resume|logout|runtime\/(?:start|stop|restart)/)

  const destroyBody = source.match(/function destroyPersonalWechatPage\(\) \{([\s\S]*?)\n  \}/)?.[1] || ''
  assert.match(destroyBody, /pwxRemoteView\?\.detach\(\)/)
  assert.doesNotMatch(destroyBody, /fetchJson|login\/resume|logout|runtime\/(?:start|stop|restart)/)
})

test('Xpra iframe load is treated as a connected same-origin view', async () => {
  const source = await readFile(new URL('../public/js/ui-platform.js', import.meta.url), 'utf8')
  assert.match(source, /activeFrame\.addEventListener\('load'/)
  assert.match(source, /setState\('connected'\)/)
})

test('Xpra Remote View uses a fixed 8:5 full-desktop viewport', async () => {
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\.pwx-viewer-body\s*\{[^}]*aspect-ratio:\s*8\s*\/\s*5/s)
  assert.match(source, /pwx-manual-control-toggle/)
})
