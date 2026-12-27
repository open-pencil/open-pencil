import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { graphOf } from '#core/figma-api/graph'
import { collectNodeFontFaceRefs } from '#core/text/requirements/collect'
import { defineTool } from '#core/tools/schema'

export interface DocumentPageInfo {
  id: string
  name: string
  /** Layers on the page, the page itself not counted. */
  nodes: number
}

export interface DocumentInfoResult {
  pages: DocumentPageInfo[]
  totalNodes: number
  types: Record<string, number>
  fonts: string[]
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
    let totalNodes = 0
    const types: Record<string, number> = {}
    const fonts = new Set<string>()

    const countNode = (node: SceneNode) => {
      totalNodes++
      types[node.type] = (types[node.type] ?? 0) + 1
      for (const face of collectNodeFontFaceRefs(node)) fonts.add(face.family)
    }

    const pages = graph.getPages().map((page) => {
      const beforePage = totalNodes
      for (const childId of page.childIds) walkNodes(graph, childId, countNode)
      return { id: page.id, name: page.name, nodes: totalNodes - beforePage }
    })

    return { pages, totalNodes, types, fonts: [...fonts].sort() }
  }
})
