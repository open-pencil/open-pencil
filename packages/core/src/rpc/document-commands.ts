import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import type { DocumentFontStatus } from '#core/text/font/status'
import { prepareGraphFonts } from '#core/text/prepare'

import type { RPCCommand } from './types'

/** Calls `fn` on a layer and its descendants. */
function walkNodes(graph: SceneGraph, rootId: string, fn: (node: SceneNode) => void): void {
  const node = graph.getNode(rootId)
  if (!node) return
  fn(node)
  for (const childId of node.childIds) walkNodes(graph, childId, fn)
}

export interface InfoResult {
  pages: number
  totalNodes: number
  types: Record<string, number>
  fonts: string[]
  pageCounts: Record<string, number>
}

/** The document's page count, layer counts by type and page, and the font families it uses. */
export const infoCommand: RPCCommand<void, InfoResult> = {
  name: 'info',
  execute: (graph) => {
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
      for (const cid of page.childIds) walkNodes(graph, cid, countNode)
      pageCounts[page.name] = totalNodes - beforePage
    }

    return { pages: pages.length, totalNodes, types, fonts: [...fonts].sort(), pageCounts }
  }
}

/** Whether every font the document uses loads, after loading them, across every page. */
export const fontStatusCommand: RPCCommand<void, DocumentFontStatus> = {
  name: 'font-status',
  execute: async (graph) => {
    const pageIds = graph.getPages().map((page) => page.id)
    return prepareGraphFonts(graph, pageIds.length > 0 ? pageIds : [graph.rootId])
  }
}
