import { orderBy } from 'es-toolkit/array'
import * as v from 'valibot'

import { counterAxisSpacingOf } from '@open-pencil/scene-graph/layout'

import { graphOf } from '#core/figma-api/graph'
import { toolNumber, defineTool } from '#core/tools/schema'

/** A gap or padding value, how many times the page uses it, and whether it is on the grid. */
export interface SpacingValue {
  value: number
  count: number
  onGrid: boolean
}

/** `analyze_spacing`: the auto-layout gaps and paddings on the page, checked against a grid. */
export interface AnalyzeSpacingResult {
  totalNodes: number
  gridSize: number
  gaps: SpacingValue[]
  paddings: SpacingValue[]
  offGridGaps: number[]
  offGridPaddings: number[]
}

function count(map: Map<number, number>, value: number | null) {
  if (value !== null && value > 0) map.set(value, (map.get(value) ?? 0) + 1)
}

export const analyzeSpacing = defineTool({
  name: 'analyze_spacing',
  description:
    'Analyze the spacing values of auto-layout frames (gap, wrap gap, padding) across the current page. Checks grid compliance.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    grid: v.optional(
      toolNumber(
        v.pipe(
          v.number(),
          v.gtValue(0),
          v.description('Base grid size to check against (default: 8)')
        )
      )
    )
  }),
  execute: (figma, args) => {
    const gridSize = args.grid ?? 8
    const page = figma.currentPage
    const gapMap = new Map<number, number>()
    const paddingMap = new Map<number, number>()
    let totalNodes = 0

    page.findAll((node) => {
      totalNodes++
      const raw = graphOf(figma).getNode(node.id)
      if (!raw) return false

      // Gaps and padding lay out children only in auto layout; elsewhere they are left over.
      if (raw.layoutMode === 'NONE') return false
      count(gapMap, raw.itemSpacing)
      // The space between wrapped lines lays out nothing in a frame that does not wrap.
      if (raw.layoutWrap === 'WRAP') count(gapMap, counterAxisSpacingOf(raw))
      for (const padding of [
        raw.paddingTop,
        raw.paddingRight,
        raw.paddingBottom,
        raw.paddingLeft
      ]) {
        count(paddingMap, padding)
      }
      return false
    })

    const gaps = orderBy([...gapMap.entries()], [(entry) => entry[1]], ['desc']).map(
      ([value, count]) => ({ value, count, onGrid: value % gridSize === 0 })
    )

    const paddings = orderBy([...paddingMap.entries()], [(entry) => entry[1]], ['desc']).map(
      ([value, count]) => ({ value, count, onGrid: value % gridSize === 0 })
    )

    const offGridGaps = gaps.filter((gap) => !gap.onGrid)
    const offGridPaddings = paddings.filter((padding) => !padding.onGrid)

    const result: AnalyzeSpacingResult = {
      totalNodes,
      gridSize,
      gaps,
      paddings,
      offGridGaps: offGridGaps.map((gap) => gap.value),
      offGridPaddings: offGridPaddings.map((padding) => padding.value)
    }
    return result
  }
})
