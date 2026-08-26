import { readFile, mkdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

async function openSqlBackend(dbPath) {
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(dbPath)
    return {
      kind: 'node:sqlite',
      exec: (sql) => db.exec(sql),
      prepare: (sql) => db.prepare(sql),
      close: () => db.close(),
      transaction: (fn) => {
        db.exec('BEGIN IMMEDIATE')
        try {
          const result = fn()
          db.exec('COMMIT')
          return result
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      },
      listTables: () => db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      ).all(),
    }
  } catch {
    const { default: Database } = await import('better-sqlite3')
    const db = new Database(dbPath)
    return {
      kind: 'better-sqlite3',
      exec: (sql) => db.exec(sql),
      prepare: (sql) => db.prepare(sql),
      close: () => db.close(),
      transaction: (fn) => db.transaction(fn)(),
      listTables: () => db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      ).all(),
    }
  }
}

export class SqlDatabase {
  constructor({ dataDir }) {
    this.dataDir = dataDir
    this.dbPath = join(dataDir, 'platform.db')
    this.backend = null
  }

  async open() {
    await mkdir(this.dataDir, { recursive: true })
    this.backend = await openSqlBackend(this.dbPath)
    // The PersonalWeChat bridge writes short heartbeat transactions from a
    // separate process. Let SQLite wait for that writer instead of turning a
    // harmless overlap into an API-visible SQLITE_BUSY/ERR_SQLITE_ERROR.
    this.backend.exec('PRAGMA busy_timeout = 5000;')
    this.backend.exec('PRAGMA foreign_keys = ON;')
    this.backend.exec('PRAGMA journal_mode = WAL;')
    return this
  }

  close() {
    if (this.backend) {
      this.backend.close()
      this.backend = null
    }
  }

  async applySchemaFiles(files = []) {
    if (!this.backend) throw new Error('SQL database not open')
    for (const file of files) {
      const sql = await readFile(file, 'utf8')
      this.backend.exec(sql)
    }
  }

  run(sql, params = []) {
    return this.backend.prepare(sql).run(...params)
  }

  get(sql, params = []) {
    return this.backend.prepare(sql).get(...params)
  }

  all(sql, params = []) {
    return this.backend.prepare(sql).all(...params)
  }

  transaction(fn) {
    return this.backend.transaction(fn)
  }

  status() {
    const tables = this.backend.listTables()
    return {
      path: this.dbPath,
      driver: this.backend.kind,
      tables: tables.map((row) => row.name),
      tableCount: tables.length,
    }
  }
}

export function defaultSchemaFiles() {
  return [
    join(here, 'schema.sql'),
    join(here, 'schema-v3-personal.sql'),
    join(here, 'schema-v4-personal-runtime.sql'),
  ]
}
