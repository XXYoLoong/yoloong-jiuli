#!/usr/bin/env node
import { realpathSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import Database from 'better-sqlite3'

const accountId = process.argv[2] || ''
const field = process.argv[3] || ''
const allowedFields = new Set(['profile', 'display', 'port', 'generation'])

if (!/^pwx_[A-Za-z0-9-]+$/.test(accountId) || !allowedFields.has(field)) process.exit(64)
if (process.env.MIAOMIAO_SQL_PRIMARY !== 'true') {
  console.error('MIAOMIAO_SQL_PRIMARY must be true')
  process.exit(78)
}

const dataDir = resolve(process.env.MIAOMIAO_DATA_DIR || '/var/lib/miaomiao-core')
const db = new Database(join(dataDir, 'platform.db'), { readonly: true, fileMustExist: true })
let row
try {
  db.pragma('foreign_keys = ON')
  row = db.prepare(`
    SELECT a.id, d.profile_path, r.display_id, r.remote_port,
           r.remote_transport, r.runtime_generation, r.desired_state
    FROM wechat_personal_accounts AS a
    JOIN desktop_instances AS d ON d.instance_id = a.desktop_instance_id
    JOIN wechat_personal_runtime_state AS r ON r.account_id = a.id
    WHERE a.id = ?
  `).get(accountId)
} finally {
  db.close()
}

if (!row || row.desired_state !== 'running' || row.remote_transport !== 'xpra') process.exit(69)
const profilesRoot = realpathSync(resolve(
  process.env.PERSONAL_WECHAT_PROFILE_ROOT || join(dataDir, 'personal-wechat', 'profiles'),
))
const profile = realpathSync(row.profile_path)
const profileRelative = relative(profilesRoot, profile)
if (!profileRelative || profileRelative === '..' || profileRelative.startsWith(`..${sep}`)) process.exit(65)
const profileStat = statSync(profile)
if (!profileStat.isDirectory() || profileStat.uid !== process.getuid()) process.exit(65)
if (!Number.isInteger(row.display_id) || row.display_id < 1 || row.display_id > 9999) process.exit(65)
if (!Number.isInteger(row.remote_port) || row.remote_port < 1 || row.remote_port > 65535) process.exit(65)
if (!Number.isInteger(row.runtime_generation) || row.runtime_generation < 0) process.exit(65)

const values = {
  profile,
  display: String(row.display_id),
  port: String(row.remote_port),
  generation: String(row.runtime_generation),
}
process.stdout.write(`${values[field]}\n`)
