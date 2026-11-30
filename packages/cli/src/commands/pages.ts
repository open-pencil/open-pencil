import { defineCommand } from 'citty'

import type { ListPagesResult } from '@open-pencil/core/tools'

import { appTargetOptions } from '#cli/app/target'
import { bold, fmtList, entity } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

export default defineCommand({
  meta: { description: 'List pages in a document' },
  args: {
    file: {
      type: 'positional',
      description: 'Document file path (omit to connect to running app)',
      required: false
    },
    ...appTargetOptions,
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const data = await loadToolResult<ListPagesResult>(args.file, 'list_pages', {}, args)

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    const { pages } = data
    console.log('')
    console.log(bold(`  ${pages.length} page${pages.length !== 1 ? 's' : ''}`))
    console.log('')
    console.log(
      fmtList(
        pages.map((page) => ({
          header: entity('page', page.name, page.id)
        })),
        { compact: true }
      )
    )
    console.log('')
  }
})
