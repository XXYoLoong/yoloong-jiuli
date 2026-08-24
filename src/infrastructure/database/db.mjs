import { readFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const META_FILE = 'db-meta.json'

export class DatabaseRuntime {
  constructor({ dataDir }) {
    this.dataDir = dataDir
    this.metaPath = join(dataDir, META_FILE)
    this.meta = { migratedAt: null, schemaHash: null, sqlPath: null, tableCount: 0 }
  }

  async load() {
    await mkdir(this.dataDir, { recursive: true })
    try {
      this.meta = JSON.parse(await readFile(this.metaPath, 'utf8'))
    } catch {
      this.meta = { migratedAt: null, schemaHash: null, sqlPath: null, tableCount: 0 }
    }
  }

  async setMigration(schemaHash) {
    this.meta = {
      ...this.meta,
      migratedAt: Date.now(),
      schemaHash,
    }
    const { writeFile } = await import('node:fs/promises')
    await writeFile(this.metaPath, JSON.stringify(this.meta, null, 2), 'utf8')
  }

  status() {
    return {
      ready: Boolean(this.meta.migratedAt),
      migratedAt: this.meta.migratedAt,
      schemaHash: this.meta.schemaHash,
      sqlPath: this.meta.sqlPath || join(this.dataDir, 'platform.db'),
      tableCount: this.meta.tableCount || 0,
      import: this.meta.import || null,
    }
  }
}
