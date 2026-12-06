import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TEXT_METRIC_FIELDS } from '@open-pencil/scene-graph/fields'

import {
  autoWidthWrapWidth,
  getTextMeasurer,
  measureAutoWidthText,
  measureTextForLayout,
  measuringTextOf
} from './text-measurement'

const WRAP_WIDTH_KEYS = ['minWidth', 'maxWidth'] as const satisfies readonly (keyof SceneNode)[]

/** Case and direction change what the lines hold, so how wide they are and where they break. */
const TEXT_CONTENT_FIELDS = ['textCase', 'textDirection'] as const

export const TEXT_AUTO_RESIZE_KEYS = new Set<keyof SceneNode>([
  ...TEXT_METRIC_FIELDS,
  ...TEXT_CONTENT_FIELDS,
  ...WRAP_WIDTH_KEYS,
  'lineHeight',
  'textAutoResize',
  'textTruncation',
  'width',
  'maxLines'
])

const TEXT_AUTO_WIDTH_KEYS = new Set<keyof SceneNode>([
  ...TEXT_METRIC_FIELDS,
  ...TEXT_CONTENT_FIELDS,
  ...WRAP_WIDTH_KEYS,
  'textAutoResize',
  'textTruncation',
  'maxLines'
])

export function hasTextAutoResizeChange(changes: Partial<SceneNode>): boolean {
  return Object.keys(changes).some((key) => TEXT_AUTO_RESIZE_KEYS.has(key as keyof SceneNode))
}

function hasTextAutoWidthChange(changes: Partial<SceneNode>): boolean {
  return Object.keys(changes).some((key) => TEXT_AUTO_WIDTH_KEYS.has(key as keyof SceneNode))
}

type TextSizeChanges = Partial<
  Pick<SceneNode, 'width' | 'height' | 'derivedLayout' | 'derivedTextGlyphs' | 'derivedTextHeight'>
>

/** Whether a text keeps its box's size, so its lines are measured at its width and may draw past it. */
export function isFixedSizeText(node: SceneNode): boolean {
  return (
    node.type === 'TEXT' &&
    !node.textPathData &&
    node.textAutoResize !== 'HEIGHT' &&
    node.textAutoResize !== 'WIDTH_AND_HEIGHT'
  )
}

/** How far a fixed-size text's lines reach in its fonts; undefined while they cannot be measured. */
export function measuredFixedTextReach(
  graph: SceneGraph,
  node: SceneNode
): number | null | undefined {
  const measured = isFixedSizeText(node)
    ? measuringTextOf(graph, () => getTextMeasurer()?.(node, node.width))
    : null
  return measured ? measured.height || null : undefined
}

/** The size `changes` give `graph`'s text `node`, measured as that document's text. */
export function textAutoResizeChanges(
  graph: SceneGraph,
  node: SceneNode | undefined,
  changes: Partial<SceneNode>
): TextSizeChanges {
  return measuringTextOf(graph, () => sizeChanges(node, changes))
}

function sizeChanges(node: SceneNode | undefined, changes: Partial<SceneNode>): TextSizeChanges {
  if (node?.type !== 'TEXT' || !hasTextAutoResizeChange(changes)) return {}
  // Path text is laid out along its path (derivedTextGlyphs on textPathBox),
  // not by paragraph auto-resize. Running the measurement here would null the
  // derived glyphs — destroying the on-path lettering — whenever an imported
  // TEXT_PATH carries textAutoResize HEIGHT/WIDTH_AND_HEIGHT and a keystroke
  // can't reflow (font outlines or the layout path unavailable). pathTextEditChanges
  // owns path-text reflow; leave its glyphs alone.
  if (node.textPathData) return {}

  const next = { ...node, ...changes }
  const mode = next.textAutoResize
  // A fixed-size box keeps its size; its lines are measured at its width, since they draw past it.
  if (isFixedSizeText(next)) {
    return { derivedTextHeight: measureTextForLayout(next, next.width).height || null }
  }

  const measured =
    mode === 'HEIGHT'
      ? measureTextForLayout(next, next.width)
      : measureAutoWidthText(next, autoWidthWrapWidth(next))
  const resized: TextSizeChanges = {
    derivedLayout: null,
    derivedTextGlyphs: null,
    derivedTextHeight: null
  }

  if (mode === 'WIDTH_AND_HEIGHT' && hasTextAutoWidthChange(changes) && measured.width > 0)
    resized.width = measured.width
  // A line height of zero makes text 0 px tall, as in Figma.
  if (measured.height >= 0) resized.height = measured.height

  return resized
}

/**
 * Measures the text under `rootId` that resizes to its content; `wrappingOnly` measures only text
 * that wraps, at the width it has now. Auto layout measures the text it holds when it lays out;
 * text anywhere else keeps the size it was created with otherwise. Reports whether a size changed.
 */
export function sizeAutoResizingText(
  graph: SceneGraph,
  rootId: string,
  wrappingOnly = false
): boolean {
  let changed = false
  const stack = [rootId]
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    const node = graph.getNode(id)
    if (!node) continue
    for (const childId of node.childIds) stack.push(childId)
    if (node.type !== 'TEXT' || (wrappingOnly && node.textAutoResize !== 'HEIGHT')) continue
    // Wrapping text the source gave no width wraps at the width its content takes.
    const unsized = node.textAutoResize === 'HEIGHT' && node.width <= 0
    const changes = textAutoResizeChanges(graph, node, {
      textAutoResize: unsized ? 'WIDTH_AND_HEIGHT' : node.textAutoResize
    })
    const resized =
      (changes.width !== undefined && changes.width !== node.width) ||
      (changes.height !== undefined && changes.height !== node.height)
    // A fixed-size box only learns how far its lines reach, which needs no layout.
    const measured =
      changes.derivedTextHeight !== undefined &&
      changes.derivedTextHeight !== node.derivedTextHeight
    if (resized || measured) graph.updateNode(id, changes)
    changed ||= resized
  }
  return changed
}
