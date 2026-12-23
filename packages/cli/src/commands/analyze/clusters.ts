import { defineCommand } from 'citty'
import { sumBy } from 'es-toolkit'

import type { AnalyzeClustersResult } from '@open-pencil/core/tools'

import { pageOptions } from '#cli/app/target'
import { bold, fmtList, fmtSummary } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

function formatSignature(sig: string): string {
  const [typeSize, children] = sig.split('|')
  const type = typeSize.split(':')[0]
  if (!type) return sig
  const typeName = type.charAt(0) + type.slice(1).toLowerCase()
  if (!children) return typeName

  const childParts = children.split(',').map((c) => {
    const [t, count] = c.split(':')
    if (!t) return ''
    const name = t.charAt(0) + t.slice(1).toLowerCase()
    return Number(count) > 1 ? `${name}×${count}` : name
  })

  return `${typeName} > [${childParts.join(', ')}]`
}

export default defineCommand({
  meta: { name: 'clusters', description: 'Find repeated design patterns (potential components)' },
  args: {
    file: {
      type: 'positional',
      description: '.fig file path (omit to connect to running app)',
      required: false
    },
    limit: { type: 'string', description: 'Max clusters to show', default: '20' },
    'min-size': { type: 'string', description: 'Min node size in px', default: '30' },
    'min-count': { type: 'string', description: 'Min instances to form cluster', default: '2' },
    ...pageOptions('current page'),
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const data = await loadToolResult<AnalyzeClustersResult>(
      args.file,
      'analyze_clusters',
      {
        limit: Number(args.limit),
        min_size: Number(args['min-size']),
        min_count: Number(args['min-count'])
      },
      args
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    if (data.clusters.length === 0) {
      console.log('No repeated patterns found.')
      return
    }

    console.log('')
    console.log(bold('  Repeated patterns'))
    console.log('')

    const items = data.clusters.map((c) => {
      const name = c.examples.at(0)?.name ?? ''
      const type = c.signature.split(':')[0].toLowerCase()
      const spread = Math.max(c.widthRange, c.heightRange)
      const size =
        spread <= 4 ? `${c.avgWidth}×${c.avgHeight}` : `${c.avgWidth}×${c.avgHeight} (±${spread}px)`
      return {
        header: `${c.count}× ${type} "${name}" (${c.confidence}% match)`,
        details: {
          size,
          structure: formatSignature(c.signature),
          examples: c.examples.map((n) => n.id).join(', ')
        }
      }
    })

    console.log(fmtList(items, { numbered: true }))

    const clusteredNodes = sumBy(data.clusters, (c) => c.count)
    console.log('')
    console.log(
      fmtSummary({
        clusters: data.clusters.length,
        'total nodes': data.totalNodes,
        clustered: clusteredNodes
      })
    )
    console.log('')
  }
})
