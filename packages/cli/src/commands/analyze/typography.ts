import { defineCommand } from 'citty'

import type { AnalyzeTypographyResult } from '@open-pencil/core/tools'
import { standardStyleName } from '@open-pencil/scene-graph/font-style'

import { pageOptions } from '#cli/app/target'
import { bold, fmtHistogram, fmtSummary, printError } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

const GROUPS = ['family', 'size', 'weight'] as const
type Group = (typeof GROUPS)[number]

const GROUP_TITLES: Record<Group, string> = {
  family: 'Font families',
  size: 'Font sizes',
  weight: 'Font weights'
}

function groupOption(value: string | undefined): Group | undefined {
  if (value === undefined) return undefined
  const group = GROUPS.find((candidate) => candidate === value)
  if (!group) {
    printError(`--group-by must be one of: ${GROUPS.join(', ')}`)
    process.exit(1)
  }
  return group
}

/** The bars to print: each style, or each family, size, or weight the tool grouped by. */
function histogram(data: AnalyzeTypographyResult): { label: string; value: number }[] {
  if ('styles' in data) {
    return data.styles.map((s) => {
      const lh = s.lineHeight !== 'auto' ? ` / ${s.lineHeight}` : ''
      return {
        label: `${s.family} ${s.size}px ${standardStyleName(s.weight)}${lh}`,
        value: s.count
      }
    })
  }
  return data.groups.map((group) => {
    if ('family' in group) return { label: group.family, value: group.count }
    if ('size' in group) return { label: `${group.size}px`, value: group.count }
    return { label: `${group.weight} ${standardStyleName(group.weight)}`, value: group.count }
  })
}

export default defineCommand({
  meta: { name: 'typography', description: 'Analyze typography usage' },
  args: {
    file: {
      type: 'positional',
      description: '.fig file path (omit to connect to running app)',
      required: false
    },
    'group-by': {
      type: 'string',
      description: 'Group by: family, size, weight (default: show all styles)'
    },
    limit: { type: 'string', description: 'Max styles to show', default: '30' },
    ...pageOptions('current page'),
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const groupBy = groupOption(args['group-by'])
    const data = await loadToolResult<AnalyzeTypographyResult>(
      args.file,
      'analyze_typography',
      { limit: Number(args.limit), group_by: groupBy },
      args
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    if (data.totalTextNodes === 0) {
      console.log('No text nodes found.')
      return
    }

    console.log('')
    console.log(bold(`  ${groupBy ? GROUP_TITLES[groupBy] : 'Typography styles'}`))
    console.log('')
    console.log(fmtHistogram(histogram(data)))
    console.log('')
    console.log(
      fmtSummary({
        ...('uniqueStyles' in data ? { 'unique styles': data.uniqueStyles } : {}),
        'text nodes': data.totalTextNodes
      })
    )
    console.log('')
  }
})
