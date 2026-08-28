import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const [html, css, boot, visuals, platform] = await Promise.all([
  readFile(join(root, 'public', 'index.html'), 'utf8'),
  readFile(join(root, 'public', 'styles.css'), 'utf8'),
  readFile(join(root, 'public', 'boot.js'), 'utf8'),
  readFile(join(root, 'public', 'js', 'home-visuals.js'), 'utf8'),
  readFile(join(root, 'public', 'js', 'ui-platform.js'), 'utf8'),
])

test('production shell uses JiuLi cloud palace identity and local generated asset', async () => {
  assert.match(html, /九璃 · JiuLi Agent Platform/)
  assert.doesNotMatch(html, />MiaoMiao</)
  assert.match(css, /nine-heavens-orbit-v2\.png/)
  await access(join(root, 'public', 'images', 'nine-heavens-orbit-v2.png'))
  assert.match(css, /position: fixed;[\s\S]{0,300}--header-height/)
})

test('production shell cache-busts the coordinated PersonalWeChat assets', () => {
  assert.match(html, /\/styles\.css\?v=2026082701/)
  assert.match(html, /\/js\/ui-platform\.js\?v=2026082701/)
})

test('Home renders exactly three equal orbit modules and no side navigation', () => {
  const start = html.indexOf('<section class="page home-page active" data-page="home"')
  const end = html.indexOf('<section class="page module-page" data-page="agent-center"')
  const home = html.slice(start, end)
  assert.equal((home.match(/data-orbit-module=/g) || []).length, 3)
  assert.doesNotMatch(home, /module-local-nav/)
  assert.match(home, /id="orbit-context"[^>]*aria-live="polite"/)
})

test('orbit has drag, wheel, keyboard and active-only interaction semantics', () => {
  assert.match(visuals, /pointerdown/)
  assert.match(visuals, /pointermove/)
  assert.match(visuals, /wheel/)
  assert.match(visuals, /ArrowLeft/)
  assert.match(visuals, /ArrowRight/)
  assert.match(visuals, /event\.key === 'Enter'/)
  assert.match(visuals, /card\.tabIndex = isActive \? 0 : -1/)
  assert.match(visuals, /card\.style\.pointerEvents = isActive \? 'auto' : 'none'/)
  assert.match(visuals, /18000/)
  assert.match(visuals, /cards\.length !== 3/)
})

test('all core modules own collapsible local navigation with persisted state', () => {
  assert.equal((html.match(/data-module-frame=/g) || []).length, 3)
  assert.equal((html.match(/class="module-local-nav"/g) || []).length, 3)
  assert.match(boot, /jiuli-module-nav-collapsed:/)
  assert.match(boot, /classList\.toggle\('nav-collapsed'\)/)
  assert.match(css, /grid-template-columns: 248px minmax\(0, 1fr\)/)
  assert.match(css, /grid-template-columns: 72px minmax\(0, 1fr\)/)
})

test('PersonalWeChat keeps the real feature surface and leads with Remote View', () => {
  const start = html.indexOf('<section class="page module-page" data-page="personal-wechat"')
  const end = html.indexOf('<section class="page module-page" data-page="clawbot"')
  const page = html.slice(start, end)
  assert.ok(page.indexOf('pwx-viewer-wrap') < page.indexOf('pwx-side-wrap'))
  assert.match(css, /\.pwx-layout \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 340px/)
  assert.match(platform, /\['runtime', 'Runtime'/)
  assert.match(platform, /\['wechat', 'WeChat'/)
  assert.match(platform, /\['bridge', 'Bridge'/)
  assert.match(platform, /\['view', 'Remote view'/)
  assert.match(platform, /id="pwx-group-policy"/)
  assert.match(platform, /data-pwx-mode/)
})

test('GlobalHeader utilities are keyboard accessible and navigate without new backend contracts', () => {
  assert.match(html, /id="global-search-trigger"/)
  assert.match(html, /id="notification-trigger"/)
  assert.match(html, /id="account-trigger"/)
  assert.match(boot, /event\.key\.toLowerCase\(\) === 'k'/)
  assert.match(boot, /event\.key === 'Escape'/)
  assert.match(boot, /window\.JiuLiShell/)
})
