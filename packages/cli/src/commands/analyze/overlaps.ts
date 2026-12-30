import { defineCommand } from 'citty'

import type { AnalyzeOverlapsResult } from '@open-pencil/core/tools'

import { pageOptions } from '#cli/app/target'
import { bold, fmtList, fmtSummary, kv } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

/** A numeric option as the tool takes it; a value that is not a number fails the tool's check. */
function numberOption(value: string | undefined): number | undefined {
  return value === undefined ? undefined : Number(value)
}

export default defineCommand({
  meta: { name: 'overlaps', description: 'Detect visual overlaps and layout overflows' },
  args: {
    file: {
      type: 'positional',
      description: '.fig file path (omit to connect to running app)',
      required: false
    },
    scope: {
      type: 'string',
      description:
        'Which pairs to inspect: all, same-parent, cross-parent, top-level, inside-parent',
      default: 'all'
    },
    category: {
      type: 'string',
      description: 'Comma-separated categories: sibling-overlap, parent-overflow, overlay'
    },
    severity: {
      type: 'string',
      description: 'Minimum severity to include: critical, major, minor, info',
      default: 'info'
    },
    'min-area': {
      type: 'string',
      description: 'Minimum overlap area in square pixels'
    },
    'min-ratio': {
      type: 'string',
      description: 'Minimum overlap ratio relative to the smaller node, 0.0–1.0'
    },
    'include-hidden': {
      type: 'boolean',
      description: 'Include hidden nodes in the analysis'
    },
    'include-locked': {
      type: 'boolean',
      description: 'Include locked nodes in the analysis'
    },
    'include-absolute': {
      type: 'boolean',
      description: 'Include absolutely-positioned nodes in the analysis'
    },
    ...pageOptions('first page'),
    type: {
      type: 'string',
      description: 'Comma-separated node types to analyze, e.g. FRAME,TEXT'
    },
    limit: {
      type: 'string',
      description: 'Maximum overlap findings to show',
      default: '100'
    },
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const data = await loadToolResult<AnalyzeOverlapsResult>(
      args.file,
      'analyze_overlaps',
      {
        scope: args.scope.toLowerCase(),
        severity: args.severity.toLowerCase(),
        limit: Number(args.limit),
        category: args.category?.toLowerCase(),
        min_area: numberOption(args['min-area']),
        min_ratio: numberOption(args['min-ratio']),
        include_hidden: args['include-hidden'],
        include_locked: args['include-locked'],
        include_absolute: args['include-absolute'],
        type: args.type
      },
      args
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    if (data.summary.overlapCount === 0) {
      console.log(kv('status', 'No overlaps found'))
      console.log(fmtSummary({ 'analyzed nodes': data.summary.analyzedNodes }))
      return
    }

    const showing = data.overlaps.length
    const total = data.summary.overlapCount
    const header =
      showing === total
        ? `  Overlaps — ${total} found`
        : `  Overlaps — ${total} found (${showing} shown)`

    console.log('')
    console.log(bold(header))
    console.log('')

    console.log(
      fmtList(
        data.overlaps.map((overlap) => ({
          header: `[${overlap.severity}] ${overlap.category}`,
          details: {
            message: overlap.message,
            area: `${overlap.area}px`,
            ratio: `${(overlap.ratio * 100).toFixed(1)}%`,
            a: `${overlap.nodeA.type} "${overlap.nodeA.name}" (${overlap.nodeA.id})`,
            b: `${overlap.nodeB.type} "${overlap.nodeB.name}" (${overlap.nodeB.id})`,
            suggestion: overlap.suggestion
          }
        }))
      )
    )

    console.log('')
    console.log(
      fmtSummary({
        'analyzed nodes': data.summary.analyzedNodes,
        'total nodes': data.summary.totalNodes
      })
    )
    console.log(
      kv(
        'by category',
        Object.entries(data.summary.byCategory)
          .filter(([, count]) => count > 0)
          .map(([k, count]) => `${k}: ${count}`)
          .join(', ') || 'none'
      )
    )
    console.log(
      kv(
        'by severity',
        Object.entries(data.summary.bySeverity)
          .filter(([, count]) => count > 0)
          .map(([k, count]) => `${k}: ${count}`)
          .join(', ') || 'none'
      )
    )
    console.log('')
  }
})
