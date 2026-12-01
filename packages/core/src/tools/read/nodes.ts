import * as v from 'valibot'

import type { FigmaNodeProxy } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import type { FigmaNodeType } from '#core/figma-api/members'
import {
  toolNumber,
  nodeIdInputSchema,
  defineTool,
  nodeSummary,
  nodeToResult
} from '#core/tools/schema'

/** A layer in `get_page_tree`'s result: its id, type, name, size, text, and children. */
export interface TreeEntry {
  id: string
  type: string
  name: string
  w: number
  h: number
  text?: string
  children?: TreeEntry[]
}

function nodeToTreeEntry(
  node: FigmaNodeProxy,
  level: number,
  maxDepth?: number,
  typeFilter?: Set<string>
): TreeEntry | null {
  const children: TreeEntry[] = []
  if ((maxDepth === undefined || level < maxDepth) && node.children.length > 0) {
    for (const child of node.children) {
      const entry = nodeToTreeEntry(child, level + 1, maxDepth, typeFilter)
      if (entry) children.push(entry)
    }
  }

  const matches = !typeFilter || typeFilter.has(node.type)
  if (!matches && children.length === 0) return null

  const entry: TreeEntry = {
    id: node.id,
    type: node.type,
    name: node.name,
    w: node.width,
    h: node.height
  }
  if (node.type === 'TEXT') entry.text = node.characters
  if (children.length > 0) entry.children = children
  return entry
}

/** `get_page_tree` for a page: the page's name and id and its top-level layers. */
export interface PageTreeResult {
  page: string
  pageId: string
  children: TreeEntry[]
}

export const getPageTree = defineTool({
  name: 'get_page_tree',
  description:
    'Get the node tree of the current page. Returns lightweight hierarchy: id, type, name, size, and text for TEXT nodes. Use depth, root_id, or node_types to keep large pages small. Use get_node for full properties of a specific node.',
  execution: { kind: 'async', mutation: 'none' },
  input: v.strictObject({
    depth: v.optional(
      toolNumber(
        v.pipe(
          v.number(),
          v.minValue(1),
          v.description(
            'Max nesting depth to return (1 = returned root nodes only). Default: unlimited'
          )
        )
      )
    ),
    root_id: v.optional(
      v.pipe(
        v.string(),
        v.description('Return only this node subtree instead of the whole current page')
      )
    ),
    node_types: v.optional(
      v.pipe(
        v.array(v.string()),
        v.minLength(1),
        v.description('Keep only these node types and their ancestors, for example FRAME or TEXT')
      )
    )
  }),
  execute: async (figma, { depth, root_id, node_types }) => {
    const typeFilter = node_types && node_types.length > 0 ? new Set(node_types) : undefined

    if (root_id !== undefined) {
      // A layer on a page not yet visited loads that page, as in Figma's dynamic-page mode.
      const root = await figma.getNodeByIdAsync(root_id)
      if (!root) return { error: `Node "${root_id}" not found` }
      // A page not yet visited has no layers until it loads.
      if (graphOf(figma).getNode(root.id)?.type === 'CANVAS') await root.loadAsync()
      return { root: root.id, tree: nodeToTreeEntry(root, 1, depth, typeFilter) }
    }

    const page = figma.currentPage
    const children: TreeEntry[] = []
    for (const child of page.children) {
      const entry = nodeToTreeEntry(child, 1, depth, typeFilter)
      if (entry) children.push(entry)
    }
    const result: PageTreeResult = { page: page.name, pageId: page.id, children }
    return result
  }
})

/** `get_node`: the layer as Figma's plugin API serializes it, with its parent's summary. */
export type GetNodeResult = Record<string, unknown> & {
  id: string
  name: string
  type: string
  parent: { id: string; name: string; type: string } | null
}

export const getNode = defineTool({
  name: 'get_node',
  description:
    'Get detailed properties of a node by ID. Use depth to limit child recursion (0 = node only, 1 = direct children, etc). Default: unlimited.',
  execution: { kind: 'async', mutation: 'none' },
  input: v.strictObject({
    id: nodeIdInputSchema,
    depth: v.optional(
      toolNumber(
        v.pipe(
          v.number(),
          v.description('Max depth of children to include (0 = no children). Default: unlimited')
        )
      )
    )
  }),
  execute: async (figma, { id, depth }) => {
    // A layer on a page not yet visited loads that page, as in Figma's dynamic-page mode.
    const node = await figma.getNodeByIdAsync(id)
    if (!node) return { error: `Node "${id}" not found` }
    const parent = node.parent
    const result: GetNodeResult = {
      ...nodeToResult(node, depth),
      ...nodeSummary(node),
      parent: parent && parent.type !== 'DOCUMENT' ? nodeSummary(parent) : null
    }
    return result
  }
})

/** The layer types a page holds, as Figma's plugin API names them. */
const LAYER_TYPES = [
  'FRAME',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'ELLIPSE',
  'TEXT',
  'LINE',
  'STAR',
  'POLYGON',
  'VECTOR',
  'BOOLEAN_OPERATION',
  'GROUP',
  'SECTION',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SLOT',
  'CONNECTOR',
  'SHAPE_WITH_TEXT',
  'STICKY',
  'SLIDE',
  'SLIDE_ROW',
  'SLIDE_GRID'
] as const satisfies readonly FigmaNodeType[]

/** `find_nodes`: how many layers match, and the first `limit` of them. */
export interface FindNodesResult {
  count: number
  nodes: { id: string; name: string; type: string }[]
}

export const findNodes = defineTool({
  name: 'find_nodes',
  description: 'Find nodes on the current page by name pattern and/or type.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    name: v.optional(
      v.pipe(v.string(), v.description('Name substring to match (case-insensitive)'))
    ),
    type: v.optional(v.pipe(v.picklist(LAYER_TYPES), v.description('Node type filter'))),
    limit: v.optional(
      toolNumber(
        v.pipe(v.number(), v.minValue(1), v.description('Max nodes to return (default: all)'))
      )
    )
  }),
  execute: (figma, args) => {
    const page = figma.currentPage
    const name = args.name?.toLowerCase()
    const matches = page.findAll((node) => {
      if (args.type && node.type !== args.type) return false
      if (name && !node.name.toLowerCase().includes(name)) return false
      return true
    })
    const result: FindNodesResult = {
      count: matches.length,
      nodes: matches.slice(0, args.limit).map(nodeSummary)
    }
    return result
  }
})
