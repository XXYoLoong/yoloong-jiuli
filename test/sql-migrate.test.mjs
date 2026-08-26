import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { migrate } from '../src/infrastructure/database/migrate.mjs'
import { PlatformStore } from '../src/infrastructure/database/platform-store.mjs'
import { SqlDatabase, defaultSchemaFiles } from '../src/infrastructure/database/sql-db.mjs'

test('migrate applies sqlite schema and imports platform.json', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-sql-migrate-'))
  const store = new PlatformStore(dataDir)
  await store.load()
  await store.createAgent({ name: 'SQL测试', systemPrompt: 'test' })
  const desktop = await store.createDesktopInstance({
    instanceId: 'desk_json_import',
    profileId: 'profile_json_import',
  })
  await store.createPersonalWechatAccount({
    id: 'pwx_json_import',
    profileId: desktop.profileId,
    desktopInstanceId: desktop.instanceId,
  })

  const prev = process.env.MIAOMIAO_DATA_DIR
  process.env.MIAOMIAO_DATA_DIR = dataDir
  const result = await migrate()
  if (prev) process.env.MIAOMIAO_DATA_DIR = prev
  else delete process.env.MIAOMIAO_DATA_DIR
  assert.equal(result.ready, true)
  assert.ok(result.sql.tableCount >= 20)
  assert.equal(result.import.imported, true)
  assert.ok(result.import.counts.agents >= 1)

  const db = new SqlDatabase({ dataDir })
  await db.open()
  assert.equal(db.get('PRAGMA busy_timeout').timeout, 5000)
  assert.equal(db.get(
    'SELECT desired_state FROM wechat_personal_runtime_state WHERE account_id = ?',
    ['pwx_json_import'],
  ).desired_state, 'stopped')
  db.close()

  await rm(dataDir, { recursive: true, force: true })
})

test('SQL primary mode loads and persists via platform.db', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-sql-primary-'))
  const prev = process.env.MIAOMIAO_DATA_DIR
  const prevSql = process.env.MIAOMIAO_SQL_PRIMARY
  process.env.MIAOMIAO_DATA_DIR = dataDir
  process.env.MIAOMIAO_SQL_PRIMARY = 'true'

  const store = new PlatformStore(dataDir)
  await store.load()
  const agent = await store.createAgent({ name: 'SQL主存储', systemPrompt: 'primary' })
  await migrate()

  const store2 = new PlatformStore(dataDir)
  await store2.load()
  const loaded = store2.getAgent(agent.agentId)
  assert.equal(loaded?.name, 'SQL主存储')

  if (prev) process.env.MIAOMIAO_DATA_DIR = prev
  else delete process.env.MIAOMIAO_DATA_DIR
  if (prevSql) process.env.MIAOMIAO_SQL_PRIMARY = prevSql
  else delete process.env.MIAOMIAO_SQL_PRIMARY

  await rm(dataDir, { recursive: true, force: true })
})

test('runtime migration upgrades v3 additively and is idempotent', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-runtime-upgrade-'))
  const schemaFiles = defaultSchemaFiles()
  const db = new SqlDatabase({ dataDir })
  await db.open()
  await db.applySchemaFiles(schemaFiles.slice(0, 2))
  const now = Date.now()
  db.run(
    `INSERT INTO desktop_instances (
      instance_id, profile_id, mode, status, created_at, updated_at
    ) VALUES (?,?,?,?,?,?)`,
    ['desk_upgrade', 'profile_upgrade', 'native', 'stopped', now, now],
  )
  db.run(
    `INSERT INTO wechat_personal_accounts (
      id, profile_id, display_name, desktop_instance_id, created_at, updated_at
    ) VALUES (?,?,?,?,?,?)`,
    ['pwx_upgrade', 'profile_upgrade', '升级账号', 'desk_upgrade', now, now],
  )
  db.close()

  const first = await migrate({ dataDir })
  const second = await migrate({ dataDir })
  assert.equal(first.schemaHash, second.schemaHash)

  const expectedHash = createHash('sha256')
  for (const file of schemaFiles) expectedHash.update(await readFile(file, 'utf8'))
  assert.equal(first.schemaHash, expectedHash.digest('hex'))

  await db.open()
  const runtime = db.get(
    'SELECT * FROM wechat_personal_runtime_state WHERE account_id = ?',
    ['pwx_upgrade'],
  )
  assert.equal(runtime.desired_state, 'stopped')
  assert.equal(runtime.runtime_state, 'unknown')
  assert.equal(db.get('SELECT COUNT(*) AS count FROM wechat_personal_accounts').count, 1)
  assert.equal(db.get('PRAGMA integrity_check').integrity_check, 'ok')
  assert.deepEqual(db.all('PRAGMA foreign_key_check'), [])
  db.close()
  await rm(dataDir, { recursive: true, force: true })
})

test('runtime state survives account UPSERT and explicit account deletion cascades', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'miaomiao-runtime-state-'))
  const previousSql = process.env.MIAOMIAO_SQL_PRIMARY
  process.env.MIAOMIAO_SQL_PRIMARY = 'true'
  try {
    const store = new PlatformStore(dataDir)
    await store.load()
    const desktop = await store.createDesktopInstance({
      instanceId: 'desk_runtime',
      profileId: 'profile_runtime',
      mode: 'native',
    })
    const account = await store.createPersonalWechatAccount({
      id: 'pwx_runtime',
      profileId: desktop.profileId,
      desktopInstanceId: desktop.instanceId,
      displayName: 'Runtime 账号',
    })

    assert.equal(store.getPersonalWechatRuntimeState(account.id).desiredState, 'stopped')
    const desired = await store.setPersonalWechatDesiredState(account.id, 'running', {
      incrementGeneration: true,
    })
    assert.equal(desired.runtimeGeneration, 1)

    const stale = await store.recordPersonalWechatBridgeHeartbeat(account.id, 0)
    assert.equal(stale, null)
    const healthy = await store.recordPersonalWechatBridgeHeartbeat(account.id, 1, {
      wechatState: 'authenticated',
    })
    assert.equal(healthy.bridgeState, 'healthy')
    assert.equal(healthy.wechatState, 'authenticated')

    await store.updatePersonalWechatAccount(account.id, { displayName: '更新后账号' })
    assert.equal(store.getPersonalWechatRuntimeState(account.id).runtimeGeneration, 1)

    const reloaded = new PlatformStore(dataDir)
    await reloaded.load()
    assert.equal(reloaded.getPersonalWechatRuntimeState(account.id).bridgeState, 'healthy')
    assert.equal(reloaded.getPersonalWechatAccount(account.id).displayName, '更新后账号')

    assert.equal(await reloaded.deletePersonalWechatAccount(account.id), true)
    const db = new SqlDatabase({ dataDir })
    await db.open()
    assert.equal(db.get(
      'SELECT COUNT(*) AS count FROM wechat_personal_runtime_state WHERE account_id = ?',
      [account.id],
    ).count, 0)
    assert.equal(db.get('PRAGMA integrity_check').integrity_check, 'ok')
    assert.deepEqual(db.all('PRAGMA foreign_key_check'), [])
    db.close()
  } finally {
    if (previousSql == null) delete process.env.MIAOMIAO_SQL_PRIMARY
    else process.env.MIAOMIAO_SQL_PRIMARY = previousSql
    await rm(dataDir, { recursive: true, force: true })
  }
})
