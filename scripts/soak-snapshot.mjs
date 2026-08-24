#!/usr/bin/env node

import { execFile } from 'node:child_process'
import { open, mkdir, readlink, rename } from 'node:fs/promises'
import { promisify } from 'node:util'
import Database from 'better-sqlite3'

const execFileAsync = promisify(execFile)
const dataDir = process.env.MIAOMIAO_DATA_DIR || '/var/lib/jiuli-core'
const outputDir = process.env.JIULI_SOAK_DIR || `${dataDir}/soak`
const databasePath = `${dataDir}/platform.db`
const currentRelease = '/opt/yoloong/jiuli/core/current'

function parseSystemdShow(stdout) {
  return Object.fromEntries(
    stdout.trim().split('\n').filter(Boolean).map((line) => {
      const separator = line.indexOf('=')
      return separator === -1 ? [line, ''] : [line.slice(0, separator), line.slice(separator + 1)]
    }),
  )
}

async function unitState(unit) {
  try {
    const { stdout } = await execFileAsync('/usr/bin/systemctl', [
      'show', unit,
      '--property=LoadState,ActiveState,SubState,MainPID,NRestarts,ActiveEnterTimestamp',
    ], { timeout: 4_000 })
    const state = parseSystemdShow(stdout)
    return {
      unit,
      load: state.LoadState || 'unknown',
      active: state.ActiveState || 'unknown',
      sub: state.SubState || 'unknown',
      mainPid: Number(state.MainPID || 0),
      restarts: Number(state.NRestarts || 0),
      activeSince: state.ActiveEnterTimestamp || null,
    }
  } catch (error) {
    return { unit, error: error.message }
  }
}

async function health(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4_000) })
    const contentType = response.headers.get('content-type') || ''
    const body = contentType.includes('application/json')
      ? await response.json()
      : (await response.text()).slice(0, 500)
    return { url, ok: response.ok, status: response.status, body }
  } catch (error) {
    return { url, ok: false, error: error.message }
  }
}

function collectDatabase() {
  const db = new Database(databasePath, { readonly: true, fileMustExist: true })
  try {
    const integrity = db.pragma('integrity_check', { simple: true })
    const configured = (process.env.JIULI_SOAK_ACCOUNTS || '')
      .split(',').map((value) => value.trim()).filter(Boolean)
    const rows = configured.length
      ? configured.map((accountId) => db.prepare(
        'SELECT * FROM wechat_personal_runtime_state WHERE account_id = ?',
      ).get(accountId)).filter(Boolean)
      : db.prepare(
        "SELECT * FROM wechat_personal_runtime_state WHERE desired_state = 'running' ORDER BY account_id",
      ).all()
    const durableEvents = db.prepare('SELECT COUNT(*) AS count FROM observer_events').get().count
    return { integrity, durableEvents, accounts: rows }
  } finally {
    db.close()
  }
}

async function writeSnapshot(snapshot) {
  await mkdir(outputDir, { recursive: true, mode: 0o750 })
  const line = `${JSON.stringify(snapshot)}\n`
  const log = await open(`${outputDir}/snapshots.jsonl`, 'a', 0o640)
  try {
    await log.write(line)
    await log.sync()
  } finally {
    await log.close()
  }
  const temporary = `${outputDir}/latest.json.tmp`
  const latest = await open(temporary, 'w', 0o640)
  try {
    await latest.write(`${JSON.stringify(snapshot, null, 2)}\n`)
    await latest.sync()
  } finally {
    await latest.close()
  }
  await rename(temporary, `${outputDir}/latest.json`)
}

const database = collectDatabase()
const accounts = await Promise.all(database.accounts.map(async (row) => ({
  runtime: row,
  desktop: await unitState(`personal-wechat-desktop@${row.account_id}.service`),
  bridge: await unitState(`personal-wechat-bridge@${row.account_id}.service`),
})))
const [core, legacyCore, localHealth, legacyHealth, publicHealth] = await Promise.all([
  unitState('jiuli-core.service'),
  unitState('miaomiao-core.service'),
  health('http://127.0.0.1:3200/health'),
  health('http://127.0.0.1:3100/health'),
  health('https://jiuli.yoloong.com/health'),
])
const failures = []
if (database.integrity !== 'ok') failures.push(`database:${database.integrity}`)
if (core.active !== 'active') failures.push('jiuli-core:inactive')
if (legacyCore.active !== 'active') failures.push('miaomiao-core:inactive')
for (const result of [localHealth, legacyHealth, publicHealth]) {
  if (!result.ok) failures.push(`health:${result.url}`)
}
for (const account of accounts) {
  if (account.desktop.active !== 'active') failures.push(`desktop:${account.runtime.account_id}`)
}
const warnings = accounts.flatMap((account) => {
  const result = []
  if (account.bridge.active !== 'active') result.push(`bridge-unit:${account.runtime.account_id}`)
  if (account.runtime.bridge_state !== 'healthy') result.push(`bridge-state:${account.runtime.account_id}:${account.runtime.bridge_state}`)
  if (account.runtime.wechat_state !== 'authenticated') result.push(`wechat-state:${account.runtime.account_id}:${account.runtime.wechat_state}`)
  return result
})
let release = null
try {
  release = await readlink(currentRelease)
} catch {}
const snapshot = {
  schema: 1,
  capturedAt: new Date().toISOString(),
  status: failures.length ? 'failed' : warnings.length ? 'warning' : 'healthy',
  failures,
  warnings,
  release,
  database,
  services: { core, legacyCore },
  health: { local: localHealth, legacy: legacyHealth, public: publicHealth },
  accounts,
}
await writeSnapshot(snapshot)
console.log(JSON.stringify({ capturedAt: snapshot.capturedAt, status: snapshot.status, failures, warnings }))
if (failures.length) process.exitCode = 1
