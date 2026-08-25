import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)

test('JiuLi Core deploy uses dedicated Jiuli ownership and paths', async () => {
  const unit = await readFile(new URL('deploy/systemd/jiuli-core.service', root), 'utf8')
  const install = await readFile(new URL('deploy/install-jiuli-core.sh', root), 'utf8')

  assert.match(unit, /User=jiuli/)
  assert.match(unit, /EnvironmentFile=\/etc\/jiuli\/core\.env/)
  assert.match(unit, /ExecStart=\/opt\/node-v24\/bin\/node/)
  assert.match(unit, /WorkingDirectory=\/opt\/yoloong\/jiuli\/core\/current/)
  assert.match(install, /set_env PORT 3200/)
  assert.match(install, /set_env JIULI_DATA_DIR "\$DATA_DIR"/)
  assert.match(install, /set_env JIULI_DISABLE_WORKERS true/)
  assert.match(install, /set_env_if_missing PERSONAL_WECHAT_RUNTIME_V2_ACCOUNTS ''/)
  assert.match(install, /set_env PERSONAL_WECHAT_PROFILE_ROOT \/var\/lib\/jiuli-core\/personal-wechat-v2\/profiles/)
  assert.match(install, /SHASUMS256\.txt/)
  assert.match(install, /useradd --system --gid jiuli --home-dir "\$DATA_DIR"/)
  assert.match(install, /install -d -o jiuli -g jiuli -m 0700 \/var\/lib\/jiuli-core\/personal-wechat-v2\/profiles/)
  assert.doesNotMatch(install, /systemctl start jiuli-core/)
  assert.doesNotMatch(install, /systemctl restart jiuli-core/)
})
