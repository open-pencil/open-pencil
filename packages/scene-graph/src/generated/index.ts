import { CONNECTOR_KIND } from '../connectors/sublayers'
import type { SceneGraph } from '../graph'
import type { NodeType, SceneNode } from '../types'
import { COMPONENT_RENDER_KIND } from './component-render'
import type { GeneratedFrameKind } from './kind'
import { SHAPE_WITH_TEXT_KIND } from './shape-with-text'
import { SPEC_KIND } from './spec'
import { STICKY_KIND } from './sticky'

/**
 * Layers Figma generates from a template, which it calls immutable frames: their sublayers come
 * from the type and its settings, and a user edits them only through the frame. A sticky note's
 * body and author are such sublayers. They are real children here, so layout, drawing and text
 * editing treat them as any other layer, but nothing may add, move or remove them.
 *
 * Each type is described once, here; the editor and file formats ask it instead of testing for
 * the type.
 */
const GENERATED_FRAME_KINDS = {
  SHAPE_WITH_TEXT: SHAPE_WITH_TEXT_KIND,
  STICKY: STICKY_KIND,
  CONNECTOR: CONNECTOR_KIND,
  SPEC: SPEC_KIND,
  COMPONENT_RENDER: COMPONENT_RENDER_KIND
} satisfies Partial<Record<NodeType, GeneratedFrameKind>>

/** The layer types that are generated frames, for tables that must cover each of them. */
export type GeneratedFrameType = keyof typeof GENERATED_FRAME_KINDS

export const GENERATED_FRAME_TYPES: ReadonlySet<NodeType> = new Set(
  Object.keys(GENERATED_FRAME_KINDS) as GeneratedFrameType[]
)

/** What a generated frame's type says about it, or undefined for any other layer. */
export function generatedFrameKind(node: Pick<SceneNode, 'type'>): GeneratedFrameKind | undefined {
  return isGeneratedFrame(node) ? GENERATED_FRAME_KINDS[node.type] : undefined
}

export function isGeneratedFrame<N extends Pick<SceneNode, 'type'>>(
  node: N
): node is N & { type: GeneratedFrameType } {
  return GENERATED_FRAME_TYPES.has(node.type)
}

/**
 * Whether `child` of the generated frame `frame` is a layer of its own, which the frame embeds
 * rather than draws (`GeneratedFrameKind.embeds`).
 */
export function embedsLayer(frame: SceneNode, child: SceneNode): boolean {
  return generatedFrameKind(frame)?.embeds?.(child) ?? false
}

/**
 * The generated frame a layer belongs to, if it is one of the sublayers the frame draws: none for
 * a layer in or under one the frame embeds.
 */
export function generatedFrameOwner(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  if (!node.parentId) return undefined
  // The frame's child the layer is or sits in, which tells whether the frame embeds it.
  let child = node
  const frame = graph.closest(node.parentId, (candidate) => {
    if (isGeneratedFrame(candidate)) return true
    child = candidate
    return false
  })
  return frame && !embedsLayer(frame, child) ? frame : undefined
}

/** Whether a generated frame lets the layers it draws be selected and read, never changed. */
export function showsDrawnLayers(frame: SceneNode): boolean {
  return generatedFrameKind(frame)?.inspects === true
}

/**
 * The generated frame a layer is drawn by when the frame lets its sublayers be selected and read
 * (`GeneratedFrameKind.inspects`): the layer is looked at, and never changed.
 */
export function inspectedFrame(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const frame = generatedFrameOwner(graph, node)
  return frame && showsDrawnLayers(frame) ? frame : undefined
}

/** Whether any of the layers is one a generated frame drew and lets be read. */
export function holdsInspectedLayer(graph: SceneGraph, ids: Iterable<string>): boolean {
  for (const id of ids) {
    const node = graph.getNode(id)
    if (node && inspectedFrame(graph, node)) return true
  }
  return false
}

/**
 * The text a generated frame edits in place: a sticky note's body, a connector's label, or the
 * block of a spec that holds `sublayer`.
 */
export function generatedFrameText(
  graph: SceneGraph,
  node: SceneNode,
  sublayer?: SceneNode
): SceneNode | undefined {
  return generatedFrameKind(node)?.text(graph, node, sublayer)
}

/**
 * `changes` with what a width or height in them also sets on a generated frame
 * (`GeneratedFrameKind.sized`); fields `changes` sets itself, such as an undo restoring them, win.
 */
export function withGeneratedFrameSize(
  node: SceneNode,
  changes: Partial<SceneNode>
): Partial<SceneNode> {
  const kind = generatedFrameKind(node)
  if (!kind?.sized || (changes.width === undefined && changes.height === undefined)) return changes
  return { ...kind.sized(changes, node), ...changes }
}

/** A deck's slides, and the rows and grid that lay them out: their size and place are the deck's. */
export const DECK_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  'SLIDE',
  'SLIDE_ROW',
  'SLIDE_GRID'
])

/** Whether a layer is placed by its X and Y: any but a deck's slides, rows, and grid. */
export function layerMoves(node: Pick<SceneNode, 'type'>): boolean {
  return !DECK_TYPES.has(node.type)
}

/** Whether a layer turns: any layer but a generated frame that stays upright, or a deck's slides. */
export function layerRotates(node: Pick<SceneNode, 'type'>): boolean {
  return !DECK_TYPES.has(node.type) && (generatedFrameKind(node)?.rotates ?? true)
}

/**
 * Whether a layer's auto layout is the person's to arrange, with its outlines and spacing
 * handles: not a generated frame's, which places its own sublayers, nor a deck's rows and grid.
 */
export function layoutIsArranged(node: Pick<SceneNode, 'type'>): boolean {
  return !DECK_TYPES.has(node.type) && !generatedFrameKind(node)
}

/** Whether a layer's resize handles and W and H fields resize it freely. */
export function layerResizes(node: Pick<SceneNode, 'type'>): boolean {
  return !DECK_TYPES.has(node.type) && (generatedFrameKind(node)?.resizes ?? true)
}

export type { GeneratedFrameKind } from './kind'
export * from './shape-with-text'
export * from './spec'
export * from './sticky'
