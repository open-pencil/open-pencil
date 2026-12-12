import { isEqual } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { besideContent } from '@open-pencil/scene-graph/coordinate'
import { slotScope } from '@open-pencil/scene-graph/slots'

import { layoutAuthoredNodes } from '#core/layout'
import {
  assertSpecMarkdownLength,
  createSpecNode,
  drawSpecBlocks,
  parseSpecBlocks,
  readSpecMarkdown,
  renderSpecMarkdown,
  replaceInMarkdown,
  specBlockState
} from '#core/specs'
import { prepareGraphFonts } from '#core/text/prepare'

import { nodeOf, type NodeRef } from './behaviours'

/**
 * Where a new spec goes: its parent, top-left corner, and width. Without a corner it goes to the
 * right of what the parent holds, so it never covers the designs it describes.
 */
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

/** Lays a spec out once the fonts its blocks use are loaded. */
async function layOut(graph: SceneGraph, spec: SceneNode): Promise<void> {
  await prepareGraphFonts(graph, [spec.id])
  layoutAuthoredNodes(graph, [spec.id])
}

/** Draws a spec's Markdown and lays it out. */
async function draw(graph: SceneGraph, spec: SceneNode, markdown: string): Promise<void> {
  await renderSpecMarkdown(graph, spec.id, markdown)
  await layOut(graph, spec)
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
  // Refused before the spec exists, so a script that catches it is left no empty spec.
  assertSpecMarkdownLength(markdown)
  const beside = besideContent(graph, parent.id)
  const spec = createSpecNode(graph, parent.id, {
    x: options.x ?? beside.x,
    y: options.y ?? beside.y,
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
  const typed = blocksState(graph, spec)
  const markdown = replaceInMarkdown(await readSpecMarkdown(graph, spec), oldText, newText)
  assertSpecMarkdownLength(markdown)
  const blocks = await parseSpecBlocks(markdown)
  // Someone typed into the spec while Comark read and parsed it: drawing the replacement would
  // undo what they typed.
  if (!isEqual(blocksState(graph, spec), typed))
    throw new Error('The spec changed while it was edited; read it again with get_spec')
  await drawSpecBlocks(graph, spec.id, blocks)
  await layOut(graph, spec)
  return markdown
}

/** What each block of a spec shows, to tell whether any changed. */
function blocksState(graph: SceneGraph, spec: SceneNode) {
  return graph.getChildren(spec.id).map((layer) => specBlockState(graph, layer))
}
