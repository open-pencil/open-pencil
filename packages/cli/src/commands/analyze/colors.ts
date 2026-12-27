import { defineCommand } from 'citty'

import type { AnalyzeColorsResult } from '@open-pencil/core/tools'

import { pageOptions } from '#cli/app/target'
import { bold, fmtHistogram, fmtList, fmtSummary } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

export default defineCommand({
  meta: { name: 'colors', description: 'Analyze color palette usage' },
  args: {
    file: {
      type: 'positional',
      description: '.fig file path (omit to connect to running app)',
      required: false
    },
    limit: { type: 'string', description: 'Max colors to show', default: '30' },
    threshold: {
      type: 'string',
      description: 'Distance threshold for clustering similar colors (0–50)',
      default: '15'
    },
    similar: { type: 'boolean', description: 'Show similar color clusters' },
    ...pageOptions('current page'),
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const data = await loadToolResult<AnalyzeColorsResult>(
      args.file,
      'analyze_colors',
      {
        limit: Number(args.limit),
        threshold: Number(args.threshold),
        show_similar: args.similar
      },
      args
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    if (data.colors.length === 0) {
      console.log('No colors found.')
      return
    }

    console.log('')
    console.log(bold('  Colors by usage'))
    console.log('')
    console.log(
      fmtHistogram(
        data.colors.map((c) => ({
          label: c.hex,
          value: c.count,
          tag: c.variableName ? `$${c.variableName}` : undefined
        }))
      )
    )

    console.log('')
    console.log(
      fmtSummary({
        'unique colors': data.uniqueColors,
        'from variables': data.variableColors,
        hardcoded: data.uniqueColors - data.variableColors
      })
    )

    const clusters = data.similarClusters ?? []
    if (clusters.length > 0) {
      console.log('')
      console.log(bold('  Similar colors (consider merging)'))
      console.log('')
      console.log(
        fmtList(
          clusters.slice(0, 10).map((cluster) => ({
            header: cluster.colors.join(', '),
            details: { suggest: cluster.suggestedHex, total: `${cluster.totalCount}×` }
          }))
        )
      )
    }

    console.log('')
  }
})
