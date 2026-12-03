import { orderBy, sortBy } from 'es-toolkit/array'
import { meanBy } from 'es-toolkit/math'
import * as v from 'valibot'

import { maxOf, minOf } from '@open-pencil/std/arrays'

import { graphOf } from '#core/figma-api/graph'
import { toolNumber, defineTool } from '#core/tools/schema'

interface SizedItem {
  width: number
  height: number
  childCount: number
}

export function calcClusterConfidence(nodes: SizedItem[]): number {
  if (nodes.length < 2) return 100
  const base = nodes[0]
  let score = 0
  for (const node of nodes.slice(1)) {
    const sizeDiff = Math.abs(node.width - base.width) + Math.abs(node.height - base.height)
    const childDiff = Math.abs(node.childCount - base.childCount)
    if (sizeDiff <= 4 && childDiff === 0) score++
    else if (sizeDiff <= 10 && childDiff <= 1) score += 0.8
    else if (sizeDiff <= 20 && childDiff <= 2) score += 0.6
    else score += 0.4
  }
  return Math.round((score / (nodes.length - 1)) * 100)
}

/** Layers of one structural signature: type, size to 10 px, and child types. */
export interface LayerCluster {
  signature: string
  count: number
  avgWidth: number
  avgHeight: number
  widthRange: number
  heightRange: number
  /** How alike the layers are, 0 to 100. */
  confidence: number
  examples: { id: string; name: string }[]
}

/** `analyze_clusters`: repeated structures on the page, most repeated first. */
export interface AnalyzeClustersResult {
  totalNodes: number
  clusters: LayerCluster[]
}

export const analyzeClusters = defineTool({
  name: 'analyze_clusters',
  description:
    'Find repeated design patterns (potential components). Groups nodes by structural signature — type, size, and child structure.',
  execution: { kind: 'sync', mutation: 'none' },
  exposure: { webmcp: false },
  input: v.strictObject({
    min_count: v.optional(
      toolNumber(v.pipe(v.number(), v.description('Min instances to form a cluster (default: 2)')))
    ),
    min_size: v.optional(
      toolNumber(v.pipe(v.number(), v.description('Min node size in px (default: 30)')))
    ),
    limit: v.optional(
      toolNumber(v.pipe(v.number(), v.description('Max clusters to return (default: 20)')))
    )
  }),
  execute: (figma, args) => {
    const minCount = args.min_count ?? 2
    const minSize = args.min_size ?? 30
    const limit = args.limit ?? 20
    const page = figma.currentPage

    const signatureMap = new Map<
      string,
      {
        id: string
        name: string
        type: string
        width: number
        height: number
        childCount: number
      }[]
    >()
    let totalNodes = 0

    page.findAll((node) => {
      totalNodes++
      const raw = graphOf(figma).getNode(node.id)
      if (!raw) return false
      if (raw.width < minSize || raw.height < minSize) return false
      if (raw.type === 'CANVAS' || raw.type === 'INSTANCE') return false

      const childTypes = new Map<string, number>()
      for (const childId of raw.childIds) {
        const child = graphOf(figma).getNode(childId)
        if (child) childTypes.set(child.type, (childTypes.get(child.type) ?? 0) + 1)
      }

      const width = Math.round(raw.width / 10) * 10
      const height = Math.round(raw.height / 10) * 10
      const childSignature = sortBy([...childTypes.entries()], [([type]) => type])
        .map(([type, count]) => `${type}:${count}`)
        .join(',')
      const signature = `${raw.type}:${width}x${height}|${childSignature}`

      const list = signatureMap.get(signature) ?? []
      list.push({
        id: raw.id,
        name: raw.name,
        type: raw.type,
        width: raw.width,
        height: raw.height,
        childCount: raw.childIds.length
      })
      signatureMap.set(signature, list)
      return false
    })

    const clusters = orderBy(
      [...signatureMap.entries()]
        .filter(([, nodes]) => nodes.length >= minCount)
        .map(([signature, nodes]) => {
          const avgWidth = meanBy(nodes, (node) => node.width)
          const avgHeight = meanBy(nodes, (node) => node.height)
          const widths = nodes.map((node) => node.width)
          const heights = nodes.map((node) => node.height)
          const widthRange = maxOf(widths) - minOf(widths)
          const heightRange = maxOf(heights) - minOf(heights)
          const confidence = calcClusterConfidence(nodes)

          return {
            signature,
            count: nodes.length,
            avgWidth: Math.round(avgWidth),
            avgHeight: Math.round(avgHeight),
            widthRange: Math.round(widthRange),
            heightRange: Math.round(heightRange),
            confidence,
            examples: nodes.slice(0, 3).map((node) => ({ id: node.id, name: node.name }))
          }
        }),
      ['count'],
      ['desc']
    ).slice(0, limit)

    const result: AnalyzeClustersResult = { totalNodes, clusters }
    return result
  }
})
