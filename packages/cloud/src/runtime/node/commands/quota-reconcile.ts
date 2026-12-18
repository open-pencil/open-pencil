import { createStorageReconciliationService } from '#cloud/server'
import { defineCommand } from 'citty'

import { withNodeCloudDatabase } from './database'

export default defineCommand({
  meta: {
    name: 'quota:reconcile',
    description: 'Recompute stored usage from committed revisions'
  },
  args: {
    'dry-run': { type: 'boolean', description: 'Report the differences without writing them' }
  },
  async run({ args }) {
    const dryRun = args['dry-run'] === true
    const results = await withNodeCloudDatabase((database) =>
      createStorageReconciliationService(database).reconcile({ dryRun })
    )
    console.log(JSON.stringify({ dryRun, results }))
  }
})
