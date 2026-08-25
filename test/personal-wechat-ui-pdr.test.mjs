import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const [html, css, platform] = await Promise.all([
  readFile(join(root, 'public', 'index.html'), 'utf8'),
  readFile(join(root, 'public', 'styles.css'), 'utf8'),
  readFile(join(root, 'public', 'js', 'ui-platform.js'), 'utf8'),
])

test('product shell keeps three peer modules in a persistent global header', () => {
  assert.match(html, /class="sidebar global-header"/)
  assert.match(html, /data-page="clawbot"/)
  assert.match(html, /data-page="personal-wechat"/)
  assert.match(html, /data-page="agent-center"/)
  assert.match(html, /class="skip-link"/)
})

test('PersonalWeChat exposes four independent states and a dedicated RemoteWechatView stage', () => {
  assert.match(platform, /\['runtime', 'Runtime'/)
  assert.match(platform, /\['wechat', 'WeChat'/)
  assert.match(platform, /\['bridge', 'Bridge'/)
  assert.match(platform, /\['view', 'Remote view'/)
  assert.match(html, /pwx-viewer-wrap/)
  assert.match(html, /RemoteWechatView/)
})

test('mode, Agent binding, and group policy stay visible outside collapsed details', () => {
  assert.match(platform, /pwx-quick-controls/)
  assert.match(platform, /id="pwx-agent"/)
  assert.match(platform, /id="pwx-group-policy"/)
  assert.match(platform, /data-pwx-mode/)
  assert.doesNotMatch(platform, /<details[^>]*>[\s\S]{0,500}id="pwx-agent"/)
})

test('account selector groups real states and supports large-list filtering', () => {
  assert.match(platform, /在线账号/)
  assert.match(platform, /等待登录/)
  assert.match(platform, /pwx-account-filter/)
  assert.match(platform, /shortPwxId/)
  assert.match(platform, /\/runtime`/)
})

test('event closure shows identity, conversation type, mention, route and send result', () => {
  assert.match(platform, /conversationType === 'group'/)
  assert.match(platform, /event\.mentioned/)
  assert.match(platform, /routeStatus/)
  assert.match(platform, /ackStatus/)
  assert.match(platform, /data-failed/)
})

test('mobile layout puts controls before a bounded remote viewer', () => {
  const mobile = css.slice(css.indexOf('@media (max-width: 820px)'))
  assert.match(mobile, /\.pwx-layout \{ grid-template-columns: 1fr; \}/)
  assert.match(mobile, /height: min\(50dvh, 520px\)/)
  assert.doesNotMatch(mobile, /\.pwx-viewer-wrap \{ order: -1/)
})
