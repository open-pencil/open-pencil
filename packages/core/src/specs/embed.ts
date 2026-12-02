import type { ElementNode } from 'comark/core'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { specTextFields } from '@open-pencil/scene-graph/generated'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'

import { markdownAttribute } from '#core/text/markdown/tree'

/** Layer types a copy keeps only as frames: it is no main component and no spec of its own. */
const FLATTENED = new Set<SceneNode['type']>(['COMPONENT', 'COMPONENT_SET', 'SPEC'])

/**
 * The layer a node block names by its `id`, unless it holds the spec, which a copy of it would
 * hold again; null when it is gone or holds the spec.
 */
export function embeddedLayer(
  graph: SceneGraph,
  spec: SceneNode,
  node: ElementNode
): SceneNode | null {
  const id = markdownAttribute(node, 'id')
  const target = id ? graph.getNode(id) : undefined
  if (!target || target.type === 'CANVAS') return null
  if (target.id === spec.id || graph.isDescendant(spec.id, target.id)) return null
  return target
}

/** Every layer under `root`, deepest first, so a change to one leaves its parent to walk. */
function descendants(graph: SceneGraph, root: SceneNode): SceneNode[] {
  return graph.getChildren(root.id).flatMap((child) => [...descendants(graph, child), child])
}

/**
 * Turns a copy into plain layers: an instance of a component copied with it is detached, as that
 * component becomes a frame, and so do copied specs, whose blocks are then their layers alone.
 */
function flatten(graph: SceneGraph, copy: SceneNode): void {
  const layers = [...descendants(graph, copy), copy]
  for (const layer of layers) {
    const main = layer.type === 'INSTANCE' && layer.componentId ? layer.componentId : null
    if (main && (main === copy.id || graph.isDescendant(main, copy.id)))
      graph.detachInstance(layer.id)
  }
  for (const layer of layers) {
    if (FLATTENED.has(layer.type)) graph.updateNode(layer.id, { type: 'FRAME' })
  }
}

/**
 * Fills a node block's frame with a copy of `target` at its top-left, shrunk to fit `width` but
 * never grown, the frame as tall as the copy; whatever it held before goes.
 */
export function drawEmbed(
  graph: SceneGraph,
  frame: SceneNode,
  target: SceneNode,
  width: number
): void {
  for (const child of graph.getChildren(frame.id)) graph.deleteNode(child.id)
  const copy = graph.cloneTree(target.id, frame.id, { x: 0, y: 0, locked: false, visible: true })
  if (!copy) return
  flatten(graph, copy)
  const scale = target.width > width ? width / target.width : 1
  if (scale < 1) rescaleNodeTree(graph, copy.id, scale)
  const drawn = graph.getNode(copy.id) ?? copy
  graph.updateNode(frame.id, { height: Math.max(drawn.height, 1) })
}

/** Shows a node block's Markdown in its frame, as a block whose layer is gone is drawn. */
function drawMarkdown(graph: SceneGraph, frame: SceneNode, source: string): void {
  for (const child of graph.getChildren(frame.id)) graph.deleteNode(child.id)
  const text = graph.createNode('TEXT', frame.id, {
    name: 'Markdown',
    width: frame.width,
    textAutoResize: 'HEIGHT',
    ...specTextFields('raw'),
    text: source
  })
  graph.updateNode(frame.id, { height: Math.max(text.height, 1) })
}

/**
 * Draws a spec's node block again from the layer it copies, at the width the spec gives it, or
 * as its Markdown once that layer is gone or holds the spec; false for a layer that is no node
 * block of a spec.
 */
export function redrawEmbed(graph: SceneGraph, frame: SceneNode): boolean {
  const block = readSpecBlock(frame)
  const spec = frame.parentId ? graph.getNode(frame.parentId) : undefined
  if (block?.kind !== 'node' || !block.target || spec?.type !== 'SPEC') return false
  const target = graph.getNode(block.target)
  if (!target || target.id === spec.id || graph.isDescendant(spec.id, target.id)) {
    drawMarkdown(graph, frame, block.source)
  } else {
    drawEmbed(graph, frame, target, frame.width)
  }
  return true
}

/**
 * The node blocks of every spec, by the layer each copies: a change in that layer, or in any
 * layer it holds, draws them again.
 */
export function specEmbedsByTarget(graph: SceneGraph): Map<string, SceneNode[]> {
  const embeds = new Map<string, SceneNode[]>()
  for (const node of graph.getAllNodes()) {
    const target = node.type === 'FRAME' ? readSpecBlock(node)?.target : undefined
    if (target) embeds.set(target, [...(embeds.get(target) ?? []), node])
  }
  return embeds
}

/** The layer a node block copies, for `layer` or any layer of its copy; null elsewhere. */
export function specEmbedTargetOf(graph: SceneGraph, layer: SceneNode): string | null {
  const frame = graph.closest(layer.id, (node) => readSpecBlock(node)?.target !== undefined)
  return frame ? (readSpecBlock(frame)?.target ?? null) : null
}

/** A layer a spec shows a copy of, by its node block, and the name it has now; null once gone. */
export interface SpecEmbed {
  frameId: string
  targetId: string
  name: string | null
}

/** The layers a spec shows copies of, in its order. */
export function specEmbeds(graph: SceneGraph, spec: SceneNode): SpecEmbed[] {
  return graph.getChildren(spec.id).flatMap((layer) => {
    const target = readSpecBlock(layer)?.target
    if (!target) return []
    return [{ frameId: layer.id, targetId: target, name: graph.getNode(target)?.name ?? null }]
  })
}
