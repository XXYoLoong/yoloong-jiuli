import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { SqlDatabase, defaultSchemaFiles } from './sql-db.mjs'
import { importPlatformJson } from './platform-json-import.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const projectRoot = join(here, '..', '..', '..')

export async function migrate(options = {}) {
  const dataDir = options.dataDir || process.env.MIAOMIAO_DATA_DIR || join(projectRoot, 'data')
  const metaPath = join(dataDir, 'db-meta.json')
  const schemaFiles = defaultSchemaFiles()
  const schemaHashBuilder = createHash('sha256')
  for (const schemaFile of schemaFiles) {
    schemaHashBuilder.update(await readFile(schemaFile, 'utf8'))
  }
  const schemaHash = schemaHashBuilder.digest('hex')

  const sqlDb = new SqlDatabase({ dataDir })
  await sqlDb.open()
  let importResult
  let sqlStatus
  try {
    await sqlDb.applySchemaFiles(schemaFiles)
    importResult = await importPlatformJson(sqlDb, dataDir)
    sqlStatus = sqlDb.status()
  } finally {
    sqlDb.close()
  }

  await mkdir(dataDir, { recursive: true })
  const meta = {
    migratedAt: Date.now(),
    schemaHash,
    sqlPath: join(dataDir, 'platform.db'),
    import: importResult,
    tableCount: sqlStatus.tableCount,
  }
  await writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8')

  return {
    ready: true,
    migratedAt: meta.migratedAt,
    schemaHash,
    sql: sqlStatus,
    import: importResult,
  }
}

if (process.argv[1]?.endsWith('migrate.mjs')) {
  const result = await migrate()
  console.log(JSON.stringify({ ok: true, database: result }))
}
