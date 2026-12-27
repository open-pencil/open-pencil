import { orderBy } from 'es-toolkit/array'
import { sumBy } from 'es-toolkit/math'
import * as v from 'valibot'

import type { Effect } from '@open-pencil/scene-graph'
import { colorDistance, colorToHex } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'

import { graphOf } from '#core/figma-api/graph'
import { toolNumber, defineTool } from '#core/tools/schema'

import { analysisLimitInputSchema } from './schema'

/** The effects that draw in their color; a blur's color is unused. */
const SHADOWS = new Set<Effect['type']>(['DROP_SHADOW', 'INNER_SHADOW'])

interface ColorEntry {
  hex: string
  color: Color
  count: number
  variableName: string | null
}

function trackColor(colorMap: Map<string, ColorEntry>, color: Color, variableName: string | null) {
  const hex = colorToHex(color)
  const entry = colorMap.get(hex)
  if (entry) {
    entry.count++
    if (!entry.variableName && variableName) entry.variableName = variableName
  } else {
    colorMap.set(hex, { hex, color, count: 1, variableName })
  }
}

/** Hard-coded colors close enough to merge into `suggestedHex`, the most used of them. */
export interface SimilarColorCluster {
  colors: string[]
  totalCount: number
  suggestedHex: string
}

/** `analyze_colors`: solid fill, stroke, and shadow colors on the page by use. */
export interface AnalyzeColorsResult {
  totalNodes: number
  uniqueColors: number
  /** How many of the unique colors come from a variable at least once. */
  variableColors: number
  colors: { hex: string; count: number; variableName: string | null }[]
  similarClusters?: SimilarColorCluster[]
}

// ─── Analyze tools ────────────────────────────────────────────

export const analyzeColors = defineTool({
  name: 'analyze_colors',
  description:
    'Analyze color palette usage across the current page: solid fills, strokes, and shadow colors. Shows frequency, variable bindings, and optionally clusters similar colors.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    limit: analysisLimitInputSchema,
    show_similar: v.optional(
      v.pipe(v.boolean(), v.description('Include similar-color clusters for potential merging'))
    ),
    threshold: v.optional(
      toolNumber(
        v.pipe(v.number(), v.description('Distance threshold for clustering (0-50, default: 15)'))
      )
    )
  }),
  execute: (figma, args) => {
    const limit = args.limit
    const threshold = args.threshold ?? 15
    const page = figma.currentPage
    const colorMap = new Map<string, ColorEntry>()
    let totalNodes = 0

    page.findAll((node) => {
      totalNodes++
      const raw = graphOf(figma).getNode(node.id)
      if (!raw) return false

      const track = (field: string, color: Color) => {
        const varId = raw.boundVariables[field]
        const variable = varId ? graphOf(figma).variables.get(varId) : undefined
        trackColor(colorMap, color, variable?.name ?? null)
      }
      raw.fills.forEach((fill, i) => {
        if (fill.type === 'SOLID' && fill.visible) track(`fills/${i}/color`, fill.color)
      })
      raw.strokes.forEach((stroke, i) => {
        if (stroke.visible) track(`strokes/${i}/color`, stroke.color)
      })
      raw.effects.forEach((effect, i) => {
        if (effect.visible && SHADOWS.has(effect.type)) track(`effects/${i}/color`, effect.color)
      })
      return false
    })

    const colors = orderBy([...colorMap.values()], ['count'], ['desc']).slice(0, limit)

    const result: AnalyzeColorsResult = {
      totalNodes,
      uniqueColors: colorMap.size,
      variableColors: [...colorMap.values()].filter((c) => c.variableName).length,
      colors: colors.map((c) => ({ hex: c.hex, count: c.count, variableName: c.variableName }))
    }

    if (args.show_similar) {
      const hardcoded = orderBy(
        [...colorMap.values()].filter((c) => !c.variableName),
        ['count'],
        ['desc']
      )
      const used = new Set<string>()
      const clusters: SimilarColorCluster[] = []

      for (const color of hardcoded) {
        if (used.has(color.hex)) continue
        const cluster = [color]
        used.add(color.hex)
        for (const other of hardcoded) {
          if (used.has(other.hex)) continue
          if (colorDistance(color.color, other.color) <= threshold) {
            cluster.push(other)
            used.add(other.hex)
          }
        }
        if (cluster.length > 1) {
          clusters.push({
            colors: cluster.map((c) => c.hex),
            totalCount: sumBy(cluster, (color) => color.count),
            suggestedHex: color.hex
          })
        }
      }

      result.similarClusters = orderBy(clusters, [(cluster) => cluster.colors.length], ['desc'])
    }

    return result
  }
})
