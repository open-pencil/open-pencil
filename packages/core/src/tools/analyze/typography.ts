import { orderBy, sortBy } from 'es-toolkit/array'
import * as v from 'valibot'

import { formatTextLength } from '@open-pencil/scene-graph/text'

import { graphOf } from '#core/figma-api/graph'
import { defineTool } from '#core/tools/schema'

import { analysisLimitInputSchema } from './schema'

/** A text style the page uses: family, size, weight, and line height, with its use count. */
export interface TypographyStyle {
  family: string
  size: number
  weight: number
  lineHeight: string
  count: number
}

/** `analyze_typography`: the page's text styles, or their counts by one property. */
export type AnalyzeTypographyResult = { totalTextNodes: number } & (
  | { uniqueStyles: number; styles: TypographyStyle[] }
  | { groups: { family: string; count: number }[] }
  | { groups: { size: number; count: number }[] }
  | { groups: { weight: number; count: number }[] }
)

export const analyzeTypography = defineTool({
  name: 'analyze_typography',
  description:
    'Analyze typography usage across the current page. Shows font families, sizes, weights, and their frequencies.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    limit: analysisLimitInputSchema,
    group_by: v.optional(
      v.pipe(v.picklist(['family', 'size', 'weight']), v.description('Group results by a property'))
    )
  }),
  execute: (figma, args): AnalyzeTypographyResult => {
    const limit = args.limit
    const page = figma.currentPage
    const styleMap = new Map<string, TypographyStyle>()
    let totalTextNodes = 0

    page.findAll((node) => {
      if (node.type !== 'TEXT') return false
      totalTextNodes++
      const raw = graphOf(figma).getNode(node.id)
      if (!raw) return false
      const lh = raw.lineHeight === null ? 'auto' : formatTextLength(raw.lineHeight)
      const key = `${raw.fontFamily}|${raw.fontSize}|${raw.fontWeight}|${lh}`
      const entry = styleMap.get(key)
      if (entry) {
        entry.count++
      } else {
        styleMap.set(key, {
          family: raw.fontFamily,
          size: raw.fontSize,
          weight: raw.fontWeight,
          lineHeight: lh,
          count: 1
        })
      }
      return false
    })

    const styles = orderBy([...styleMap.values()], ['count'], ['desc'])

    if (args.group_by === 'family') {
      const byFamily = new Map<string, number>()
      for (const s of styles) byFamily.set(s.family, (byFamily.get(s.family) ?? 0) + s.count)
      return {
        totalTextNodes,
        groups: orderBy([...byFamily.entries()], [(entry) => entry[1]], ['desc']).map(
          ([family, count]) => ({ family, count })
        )
      }
    }

    if (args.group_by === 'size') {
      const bySize = new Map<number, number>()
      for (const s of styles) bySize.set(s.size, (bySize.get(s.size) ?? 0) + s.count)
      return {
        totalTextNodes,
        groups: sortBy([...bySize.entries()], [(entry) => entry[0]]).map(([size, count]) => ({
          size,
          count
        }))
      }
    }

    if (args.group_by === 'weight') {
      const byWeight = new Map<number, number>()
      for (const s of styles) byWeight.set(s.weight, (byWeight.get(s.weight) ?? 0) + s.count)
      return {
        totalTextNodes,
        groups: orderBy([...byWeight.entries()], [(entry) => entry[1]], ['desc']).map(
          ([weight, count]) => ({ weight, count })
        )
      }
    }

    return {
      totalTextNodes,
      uniqueStyles: styleMap.size,
      styles: styles.slice(0, limit)
    }
  }
})
