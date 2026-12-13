import { createPostgresCloudDatabase } from '#cloud/runtime/postgres/database'
import { createBetterAuthAdapter, migrateCloudDatabase } from '#cloud/server'
import { defineCommand } from 'citty'

import { loadNodeCloudServerConfig } from '../config'

export default defineCommand({
  meta: { name: 'migrate', description: 'Apply database migrations' },
  async run() {
    const config = await loadNodeCloudServerConfig(process.env)
    // A migration may rewrite a large table, which takes as long as it takes.
    const database = createPostgresCloudDatabase({
      connectionString: config.databaseURL,
      statementTimeoutMs: null
    })
    try {
      const auth = createBetterAuthAdapter(config, database)
      await migrateCloudDatabase(database, { run: auth.migrate, schemaVersion: auth.schemaVersion })
    } finally {
      await database.destroy()
    }
  }
})
