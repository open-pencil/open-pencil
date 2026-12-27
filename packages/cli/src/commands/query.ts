import { defineCommand } from 'citty'

import type { QueryNodesResult } from '@open-pencil/core/tools'

import { pageOptions } from '#cli/app/target'
import { printNodeResults } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

export default defineCommand({
  meta: {
    name: 'query',
    description: 'Query nodes using XPath selectors'
  },
  args: {
    file: {
      type: 'positional',
      description: 'Document file path (omit to connect to running app)',
      required: false
    },
    selector: {
      type: 'positional',
      description: 'XPath selector (e.g., //FRAME[@width < 300], //TEXT[contains(@name, "Label")])',
      required: true
    },
    limit: { type: 'string', description: 'Max results (default: 1000)', default: '1000' },
    ...pageOptions('current page'),
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const data = await loadToolResult<QueryNodesResult>(
      args.file,
      'query_nodes',
      {
        selector: args.selector,
        limit: args.limit ? Number(args.limit) : undefined
      },
      args
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    printNodeResults(data.nodes)
  }
})
