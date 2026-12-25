import { defineCommand } from 'citty'

import type { ListVariablesResult } from '@open-pencil/core/tools'

import { appTargetOptions } from '#cli/app/target'
import { bold, entity, fmtList, fmtSummary } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

/** Document, filters, and output shared by the commands that read variables. */
export const variableCommandArgs = {
  file: {
    type: 'positional',
    description: 'Document file path (omit to connect to running app)',
    required: false
  },
  collection: { type: 'string', description: 'Filter by collection name' },
  type: {
    type: 'string',
    description: 'Filter by type: COLOR, FLOAT, STRING, BOOLEAN, EASING, TIMING'
  },
  ...appTargetOptions,
  json: { type: 'boolean', description: 'Output as JSON' }
} as const

/** The `--collection` and `--type` filters as the variable tools take them. */
export function variableFilters(args: { collection?: string; type?: string }) {
  return { collection: args.collection, type: args.type?.toUpperCase() }
}

export default defineCommand({
  meta: { name: 'variables', description: 'List design variables and collections' },
  args: variableCommandArgs,
  async run({ args }) {
    const data = await loadToolResult<ListVariablesResult>(
      args.file,
      'list_variables',
      variableFilters(args),
      args,
      'none'
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    if (data.count === 0) {
      console.log('No variables found.')
      return
    }

    console.log('')

    for (const collection of data.collections) {
      console.log(bold(entity(collection.name, collection.modes.join(', '))))
      console.log('')
      console.log(
        fmtList(
          data.variables
            .filter((variable) => variable.collectionId === collection.id)
            .map((variable) => ({
              header: variable.name,
              details: { value: variable.value, type: variable.type.toLowerCase() }
            })),
          { compact: true }
        )
      )
      console.log('')
    }

    console.log(
      fmtSummary({
        variables: data.count,
        collections: data.collections.length
      })
    )
    console.log('')
  }
})
