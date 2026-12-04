import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { graphOf } from '#core/figma-api/graph'
import { defineTool } from '#core/tools/schema'

export interface DocumentInfoResult {
  pages: number
  totalNodes: number
  types: Record<string, number>
  fonts: string[]
  pageCounts: Record<string, number>
}

/** Calls `fn` on a layer and its descendants. */
function walkNodes(graph: SceneGraph, rootId: string, fn: (node: SceneNode) => void): void {
  const node = graph.getNode(rootId)
  if (!node) return
  fn(node)
  for (const childId of node.childIds) walkNodes(graph, childId, fn)
}

export const getDocumentInfo = defineTool({
  name: 'get_document_info',
  description:
    'Summarize the whole document: page count, layer counts by type and by page, and the font families it uses.',
  execution: { kind: 'sync', mutation: 'none' },
  exposure: { ai: false, webmcp: false },
  input: v.strictObject({}),
  execute: (figma): DocumentInfoResult => {
    const graph = graphOf(figma)
    const pages = graph.getPages()
    let totalNodes = 0
    const types: Record<string, number> = {}
    const fonts = new Set<string>()
    const pageCounts: Record<string, number> = {}

    const countNode = (node: SceneNode) => {
      totalNodes++
      types[node.type] = (types[node.type] ?? 0) + 1
      if (node.fontFamily) fonts.add(node.fontFamily)
    }

    for (const page of pages) {
      const beforePage = totalNodes
      for (const childId of page.childIds) walkNodes(graph, childId, countNode)
      pageCounts[page.name] = totalNodes - beforePage
    }

    return { pages: pages.length, totalNodes, types, fonts: [...fonts].sort(), pageCounts }
  }
})
