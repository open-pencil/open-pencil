import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { slotScope } from '@open-pencil/scene-graph/slots'

import { layoutAuthoredNodes } from '#core/layout'
import {
  createSpecNode,
  readSpecMarkdown,
  renderSpecMarkdown,
  replaceInMarkdown
} from '#core/specs'
import { prepareGraphFonts } from '#core/text/prepare'

import { nodeOf, type NodeRef } from './behaviours'

/** Where a new spec goes: its parent, top-left corner, and width. */
export interface NewSpec {
  parent?: NodeRef
  x?: number
  y?: number
  width?: number
}

function specOf(graph: SceneGraph, ref: NodeRef): SceneNode {
  const node = nodeOf(graph, ref)
  if (node.type !== 'SPEC') throw new Error(`${node.name} is a ${node.type}, not a spec`)
  return node
}

/** Draws a spec's Markdown and lays it out once the fonts its blocks use are loaded. */
async function draw(graph: SceneGraph, spec: SceneNode, markdown: string): Promise<void> {
  await renderSpecMarkdown(graph, spec.id, markdown)
  await prepareGraphFonts(graph, [spec.id])
  layoutAuthoredNodes(graph, [spec.id])
}

export async function createSpec(
  graph: SceneGraph,
  pageId: string,
  markdown: string,
  options: NewSpec = {}
): Promise<SceneNode> {
  const parent = options.parent ? nodeOf(graph, options.parent) : graph.getNode(pageId)
  if (!parent) throw new Error(`No page ${pageId}`)
  // An instance's or a generated frame's layers come from its template; nothing is added to them.
  const scope = slotScope(graph, parent.id)
  if (scope.kind === 'locked')
    throw new Error(
      `${parent.name} takes no layers of its own; place the spec beside ${scope.owner.name}`
    )
  const spec = createSpecNode(graph, parent.id, {
    x: options.x ?? 0,
    y: options.y ?? 0,
    ...(options.width ? { width: options.width } : {})
  })
  await draw(graph, spec, markdown)
  return spec
}

export function getSpecMarkdown(graph: SceneGraph, ref: NodeRef): Promise<string> {
  return readSpecMarkdown(graph, specOf(graph, ref))
}

export async function writeSpecMarkdown(
  graph: SceneGraph,
  ref: NodeRef,
  markdown: string
): Promise<void> {
  await draw(graph, specOf(graph, ref), markdown)
}

export async function replaceSpecMarkdown(
  graph: SceneGraph,
  ref: NodeRef,
  oldText: string,
  newText: string
): Promise<string> {
  const spec = specOf(graph, ref)
  const markdown = replaceInMarkdown(await readSpecMarkdown(graph, spec), oldText, newText)
  await draw(graph, spec, markdown)
  return markdown
}
