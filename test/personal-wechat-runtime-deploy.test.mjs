import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const runtimeDir = join(root, 'deploy', 'runtime')
const systemdDir = join(root, 'deploy', 'systemd')

function bashPath(path) {
  if (process.platform !== 'win32') return path
  return path.replace(/^([A-Za-z]):\\/, (_, drive) => `/mnt/${drive.toLowerCase()}/`).replaceAll('\\', '/')
}

test('runtime deployment shell scripts pass bash syntax validation', () => {
  const scripts = [
    join(runtimeDir, 'runtime-desktop.sh'),
    join(runtimeDir, 'runtime-xpra-session.sh'),
    join(runtimeDir, 'wechat-inner-launch.sh'),
    join(runtimeDir, 'wait-session-env.sh'),
    join(runtimeDir, 'runtime-bridge.sh'),
    join(runtimeDir, 'jiuli-pwx-runtime-ctl'),
    join(root, 'deploy', 'install-jiuli-core.sh'),
    join(root, 'deploy', 'install-personal-wechat-runtime.sh'),
  ]
  for (const script of scripts) {
    execFileSync('bash', ['-n', bashPath(script)], { stdio: 'pipe' })
  }
  execFileSync(process.execPath, ['--check', join(runtimeDir, 'pwx-runtime-config.mjs')], { stdio: 'pipe' })
  execFileSync(process.execPath, ['--check', join(root, 'scripts', 'soak-snapshot.mjs')], { stdio: 'pipe' })
})

test('soak timer records evidence without controlling either runtime', async () => {
  const snapshot = await readFile(join(root, 'scripts', 'soak-snapshot.mjs'), 'utf8')
  const service = await readFile(join(systemdDir, 'jiuli-soak-snapshot.service'), 'utf8')
  const timer = await readFile(join(systemdDir, 'jiuli-soak-snapshot.timer'), 'utf8')
  assert.match(snapshot, /integrity_check/)
  assert.match(snapshot, /personal-wechat-desktop@/)
  assert.match(snapshot, /personal-wechat-bridge@/)
  assert.match(snapshot, /snapshots\.jsonl/)
  assert.doesNotMatch(snapshot, /systemctl[^\n]*(start|stop|restart)/)
  assert.match(service, /Type=oneshot/)
  assert.match(service, /NoNewPrivileges=true/)
  assert.match(timer, /OnUnitActiveSec=5min/)
})

test('desktop unit owns the runtime directory and bridge follows desktop lifecycle', async () => {
  const desktop = await readFile(join(systemdDir, 'personal-wechat-desktop@.service'), 'utf8')
  const bridge = await readFile(join(systemdDir, 'personal-wechat-bridge@.service'), 'utf8')
  assert.match(desktop, /User=jiuli/)
  assert.match(desktop, /RuntimeDirectory=personal-wechat-%i/)
  assert.match(desktop, /KillMode=control-group/)
  assert.doesNotMatch(desktop, /miaomiao-core\.service/)
  assert.match(bridge, /Requires=personal-wechat-desktop@%i\.service/)
  assert.match(bridge, /PartOf=personal-wechat-desktop@%i\.service/)
  assert.doesNotMatch(bridge, /^RuntimeDirectory=/m)
})

test('core installer preserves direct systemd runtime entrypoints', async () => {
  const installer = await readFile(join(root, 'deploy', 'install-jiuli-core.sh'), 'utf8')
  assert.match(installer, /deploy\/runtime.*! -name '\*\.sudoers'.*chmod 0755/)
})

test('Xpra 6.5.3 command uses the verified minimal surface', async () => {
  const session = await readFile(join(runtimeDir, 'runtime-xpra-session.sh'), 'utf8')
  const inner = await readFile(join(runtimeDir, 'wechat-inner-launch.sh'), 'utf8')
  const installer = await readFile(join(root, 'deploy', 'install-personal-wechat-runtime.sh'), 'utf8')
  const requiredFlags = [
    '--daemon=no', '--tcp-auth=none', '--html=on', '--resize-display=no', '--xvfb=',
    '--exit-with-children=no', '--exit-with-client=no', '--start-new-commands=no',
    '--file-transfer=no', '--printing=no', '--clipboard=no', '--notifications=no',
    '--webcam=no', '--speaker=disabled', '--microphone=disabled', '--pulseaudio=no',
    '--mdns=no', '--ssh-upgrade=no', '--remote-logging=no', '--sharing=no',
    '--lock=no', '--idle-timeout=0', '--server-idle-timeout=0',
  ]
  for (const flag of requiredFlags) assert.ok(session.includes(flag), `missing ${flag}`)
  assert.match(session, /--bind-tcp="127\.0\.0\.1:/)
  assert.match(session, /Xvfb -screen 0 1280x800x24/)
  assert.match(session, /at-spi\/bus_\$\{PWX_DISPLAY_ID\}/)
  assert.match(session, /PERSONAL_WECHAT_XPRA_VIEW_MODE:-desktop/)
  assert.match(session, /XPRA_SUBCOMMAND=start\b/)
  assert.match(session, /XPRA_SUBCOMMAND=start-desktop/)
  assert.match(session, /exec xpra "\$XPRA_SUBCOMMAND"/)
  assert.match(inner, /PWX_XPRA_VIEW_MODE:-desktop/)
  assert.doesNotMatch(session, /--mmap=no/)
  assert.match(installer, /xpra-common xpra-server xpra-x11 xpra-codecs xpra-client xpra-client-gtk3/)
  assert.doesNotMatch(installer, /for package in xpra xpra-client/)
})

test('resolver, profile lock, helper, and sudoers enforce the command boundary', async () => {
  const resolver = await readFile(join(runtimeDir, 'pwx-runtime-config.mjs'), 'utf8')
  const desktop = await readFile(join(runtimeDir, 'runtime-desktop.sh'), 'utf8')
  const inner = await readFile(join(runtimeDir, 'wechat-inner-launch.sh'), 'utf8')
  const helper = await readFile(join(runtimeDir, 'jiuli-pwx-runtime-ctl'), 'utf8')
  const sudoers = await readFile(join(runtimeDir, 'jiuli-pwx-runtime.sudoers'), 'utf8')
  assert.match(resolver, /MIAOMIAO_SQL_PRIMARY/)
  assert.match(resolver, /wechat_personal_runtime_state/)
  assert.match(resolver, /realpathSync/)
  assert.match(resolver, /PERSONAL_WECHAT_PROFILE_ROOT/)
  assert.match(desktop, /exec flock -n -E 75/)
  assert.match(desktop, /\/opt\/node-v24\/bin\/node/)
  assert.match(desktop, /dbus-run-session/)
  assert.match(desktop, /XDG_CONFIG_HOME/)
  assert.match(desktop, /XDG_DATA_HOME/)
  assert.match(inner, /openbox --sm-disable/)
  assert.match(inner, /xrandr --output screen --mode 1280x800/)
  assert.match(inner, /LIBGL_ALWAYS_SOFTWARE=1/)
  assert.doesNotMatch(inner, /--force-renderer-accessibility/)
  assert.doesNotMatch(inner, /\bpkill\b|kill_other/)
  assert.match(helper, /\^\(start\|stop\|restart\)\$/)
  assert.match(helper, /\^pwx_\[A-Za-z0-9-\]\+\$/)
  assert.match(sudoers, /^jiuli ALL=\(root\) NOPASSWD: \/usr\/local\/sbin\/jiuli-pwx-runtime-ctl$/m)
  assert.doesNotMatch(sudoers, /NOPASSWD:\s*ALL/)
})

test('native sender verifies visible conversation selection before typing', async () => {
  const sender = await readFile(join(root, 'scripts', 'wechat-send.sh'), 'utf8')
  const selector = await readFile(join(root, 'scripts', 'wechat-atspi', 'click_visible_chat.py'), 'utf8')
  const proof = await readFile(join(root, 'scripts', 'wechat-atspi', 'outgoing_bubble_proof.py'), 'utf8')
  assert.match(sender, /click_visible_chat\.py/)
  assert.match(sender, /VISUAL_SELECTED=1/)
  assert.match(sender, /verified conversation selection failed/)
  assert.match(sender, /REQUIRE_VERIFIED_SELECTION/)
  assert.match(sender, /best_area/)
  assert.match(sender, /JIULI_INPUT_NOT_COPIED/)
  assert.match(sender, /native_sent_verified/)
  assert.match(sender, /delivery_unverified/)
  assert.match(sender, /xclip -selection clipboard/)
  assert.match(selector, /selected title mismatch/)
  assert.match(selector, /tesseract/)
  assert.match(selector, /xdotool.*click/)
  assert.match(proof, /green_signature/)
  assert.match(proof, /textEvidence/)
})

test('bridge falls back to unread chat-list OCR on a bounded reconciliation loop', async () => {
  const bridge = await readFile(join(root, 'scripts', 'personal-wechat', 'bridge.py'), 'utf8')
  const runner = await readFile(join(runtimeDir, 'runtime-bridge.sh'), 'utf8')
  assert.match(bridge, /class OcrChatListScanner/)
  assert.match(bridge, /class FallbackScanner/)
  assert.match(bridge, /ocr_chat_list/)
  assert.match(runner, /PERSONAL_WECHAT_RECONCILE_SECONDS:-1/)
})
