import type { SceneGraph } from '../graph'
import type { Color } from '../primitives'
import { readSpecBlock } from '../specs/model'
import type { SpecBlockKind } from '../specs/schema'
import { percentLength } from '../text/lengths'
import type { Effect, Fill, SceneNode } from '../types'
import type { GeneratedFrameKind } from './kind'

/**
 * A spec as OpenPencil draws it: a white page of fixed width that grows to fit its blocks, one
 * sublayer per block of its Markdown, stacked by a vertical auto layout.
 */
export const SPEC_WIDTH = 720
const SPEC_PADDING_X = 56
const SPEC_PADDING_Y = 48
const SPEC_BLOCK_GAP = 16
const SPEC_RADIUS = 16

export const SPEC_FONT_FAMILY = 'Inter'
export const SPEC_FONT_SIZE = 16
export const SPEC_FONT_WEIGHT = 400
export const SPEC_CODE_FONT_FAMILY = 'Roboto Mono'
export const SPEC_CODE_FONT_SIZE = 14
const SPEC_CODE_PADDING = 16
const SPEC_CODE_RADIUS = 8

const INK: Color = { r: 0.118, g: 0.118, b: 0.118, a: 1 }
const MUTED_INK: Color = { r: 0.459, g: 0.459, b: 0.459, a: 1 }
const CODE_BACKGROUND: Color = { r: 0.96, g: 0.96, b: 0.96, a: 1 }
const RULE: Color = { r: 0.9, g: 0.9, b: 0.9, a: 1 }
const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 }

function solid(color: Color): Fill {
  return { type: 'SOLID', color: { ...color }, opacity: 1, visible: true }
}

function shadow(y: number, radius: number, alpha: number): Effect {
  return {
    type: 'DROP_SHADOW',
    color: { r: 0, g: 0, b: 0, a: alpha },
    offset: { x: 0, y },
    radius,
    spread: 0,
    visible: true,
    blendMode: 'NORMAL',
    showShadowBehindNode: false
  }
}

/** The spec's own fields: the page, its padding, and the auto layout that stacks its blocks. */
export function specFrameFields(): Partial<SceneNode> {
  return {
    layoutMode: 'VERTICAL',
    primaryAxisAlign: 'MIN',
    counterAxisAlign: 'MIN',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    itemSpacing: SPEC_BLOCK_GAP,
    paddingTop: SPEC_PADDING_Y,
    paddingBottom: SPEC_PADDING_Y,
    paddingLeft: SPEC_PADDING_X,
    paddingRight: SPEC_PADDING_X,
    cornerRadius: SPEC_RADIUS,
    clipsContent: false,
    fills: [solid(WHITE)],
    effects: [shadow(1, 3, 0.08), shadow(4, 12, 0.06)]
  }
}

/** A prose block's text: as wide as the page allows and as tall as its text. */
export function specTextFields(kind: SpecBlockKind): Partial<SceneNode> {
  const code = kind === 'code' || kind === 'raw'
  return {
    fontFamily: code ? SPEC_CODE_FONT_FAMILY : SPEC_FONT_FAMILY,
    fontWeight: SPEC_FONT_WEIGHT,
    fontSize: code ? SPEC_CODE_FONT_SIZE : SPEC_FONT_SIZE,
    lineHeight: percentLength(150),
    textAlignHorizontal: 'LEFT',
    textAlignVertical: 'TOP',
    textAutoResize: 'HEIGHT',
    layoutAlignSelf: 'STRETCH',
    fills: [solid(kind === 'raw' || kind === 'quote' ? MUTED_INK : INK)],
    italic: kind === 'quote'
  }
}

/** Heading sizes by level, 1 to 6; levels past the list take the last. */
const HEADING_SIZES = [32, 24, 20, 17, 16, 16] as const

/** A heading's own style, which its text is set in and its Markdown is written relative to. */
export function specHeadingFields(
  level: number
): Pick<SceneNode, 'fontSize' | 'fontWeight' | 'lineHeight'> {
  const size = HEADING_SIZES[Math.min(Math.max(level, 1), HEADING_SIZES.length) - 1]
  return { fontSize: size, fontWeight: level <= 2 ? 700 : 600, lineHeight: percentLength(130) }
}

/** The frame a code block's text sits in. */
export function specCodeFrameFields(): Partial<SceneNode> {
  return {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    layoutAlignSelf: 'STRETCH',
    paddingTop: SPEC_CODE_PADDING,
    paddingBottom: SPEC_CODE_PADDING,
    paddingLeft: SPEC_CODE_PADDING,
    paddingRight: SPEC_CODE_PADDING,
    cornerRadius: SPEC_CODE_RADIUS,
    clipsContent: true,
    fills: [solid(CODE_BACKGROUND)]
  }
}

/** A node block's frame: as wide as the page, holding its copy where the copy has its layers. */
export function specEmbedFrameFields(): Partial<SceneNode> {
  return { layoutAlignSelf: 'STRETCH', clipsContent: true, fills: [] }
}

/** A horizontal rule: a hairline as wide as the page. */
export function specRuleFields(): Partial<SceneNode> {
  return { height: 1, layoutAlignSelf: 'STRETCH', fills: [solid(RULE)] }
}

/** The text a block's sublayer is edited through: the sublayer itself or the text inside it. */
function blockText(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  if (layer.type === 'TEXT') return layer
  return graph.getChildren(layer.id).find((child) => child.type === 'TEXT')
}

const PROSE: ReadonlySet<SpecBlockKind> = new Set(['heading', 'paragraph', 'list', 'quote', 'code'])

/** The spec's sublayer that `node` is or sits in. */
export function specBlockLayer(
  graph: SceneGraph,
  spec: SceneNode,
  node: SceneNode
): SceneNode | undefined {
  return graph.closest(node.id, (candidate) => candidate.parentId === spec.id)
}

/** The text of a spec's block typed into in place, or none for blocks drawn otherwise. */
export function specBlockText(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  const block = readSpecBlock(layer)
  return block && PROSE.has(block.kind) ? blockText(graph, layer) : undefined
}

/**
 * A spec is edited block by block, in the text of the block a double-click lands on; it resizes
 * only in width, its height following its blocks.
 */
export const SPEC_KIND: GeneratedFrameKind = {
  complete: () => true,
  text: (graph, frame, sublayer) => {
    if (sublayer) {
      const layer = specBlockLayer(graph, frame, sublayer)
      return layer ? specBlockText(graph, layer) : undefined
    }
    for (const layer of graph.getChildren(frame.id)) {
      const text = specBlockText(graph, layer)
      if (text) return text
    }
    return undefined
  },
  // An instance block is an instance as anywhere else; Markdown records what is done to it.
  embeds: (child) => readSpecBlock(child)?.kind === 'instance',
  rotates: true,
  resizes: true,
  namedByText: false,
  textSelection: 'caret'
}
