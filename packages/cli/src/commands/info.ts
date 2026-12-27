import { defineCommand } from 'citty'

import type { DocumentInfoResult } from '@open-pencil/core/tools'

import { documentArgs } from '#cli/app/target'
import { bold, fmtHistogram, fmtSummary, kv } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

export default defineCommand({
  meta: { name: 'info', description: 'Show document info (pages, node counts, fonts)' },
  args: documentArgs,
  async run({ args }) {
    const data = await loadToolResult<DocumentInfoResult>(
      args.file,
      'get_document_info',
      {},
      args,
      'all'
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    console.log('')
    console.log(bold(`  ${data.pages.length} pages, ${data.totalNodes} nodes`))
    console.log('')

    const pageItems = data.pages.map((page) => ({ label: page.name, value: page.nodes }))
    console.log(fmtHistogram(pageItems, { unit: ' nodes' }))

    console.log('')
    console.log(fmtSummary(data.types))

    if (data.fonts.length > 0) {
      console.log('')
      console.log(kv('Fonts', data.fonts.join(', ')))
    }
    console.log('')
  }
})
