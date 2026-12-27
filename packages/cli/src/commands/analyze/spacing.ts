import { defineCommand } from 'citty'

import type { AnalyzeSpacingResult } from '@open-pencil/core/tools'

import { pageOptions } from '#cli/app/target'
import { bold, kv, fmtHistogram, fmtSummary } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

export default defineCommand({
  meta: { name: 'spacing', description: 'Analyze spacing values (gap, padding)' },
  args: {
    file: {
      type: 'positional',
      description: '.fig file path (omit to connect to running app)',
      required: false
    },
    grid: { type: 'string', description: 'Base grid size to check against', default: '8' },
    ...pageOptions('current page'),
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const data = await loadToolResult<AnalyzeSpacingResult>(
      args.file,
      'analyze_spacing',
      { grid: Number(args.grid) },
      args
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    console.log('')

    if (data.gaps.length > 0) {
      console.log(bold('  Gap values'))
      console.log('')
      console.log(
        fmtHistogram(
          data.gaps.slice(0, 15).map((g) => ({
            label: `${String(g.value).padStart(4)}px`,
            value: g.count,
            suffix: g.onGrid ? undefined : '⚠'
          }))
        )
      )
      console.log('')
    }

    if (data.paddings.length > 0) {
      console.log(bold('  Padding values'))
      console.log('')
      console.log(
        fmtHistogram(
          data.paddings.slice(0, 15).map((p) => ({
            label: `${String(p.value).padStart(4)}px`,
            value: p.count,
            suffix: p.onGrid ? undefined : '⚠'
          }))
        )
      )
      console.log('')
    }

    if (data.gaps.length === 0 && data.paddings.length === 0) {
      console.log('No auto-layout nodes with spacing found.')
      console.log('')
      return
    }

    console.log(
      fmtSummary({ 'gap values': data.gaps.length, 'padding values': data.paddings.length })
    )

    const { offGridGaps, offGridPaddings } = data
    if (offGridGaps.length > 0 || offGridPaddings.length > 0) {
      console.log('')
      console.log(bold(`  ⚠ Off-grid values (not ÷${data.gridSize}px)`))
      if (offGridGaps.length > 0) {
        console.log(kv('Gaps', offGridGaps.map((value) => `${value}px`).join(', ')))
      }
      if (offGridPaddings.length > 0) {
        console.log(kv('Paddings', offGridPaddings.map((value) => `${value}px`).join(', ')))
      }
    }

    console.log('')
  }
})
