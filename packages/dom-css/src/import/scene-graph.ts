import { pick } from 'es-toolkit'

import { SceneGraph, type Effect, type SceneNode } from '@open-pencil/scene-graph'
import { CODE_SOURCE_ATTRIBUTE, withCodeSource } from '@open-pencil/scene-graph/code-components'
import { parseCSSAlignSelf, parseCSSNumber } from '@open-pencil/scene-graph/css'
import { maxOf } from '@open-pencil/std/arrays'

import type { DesignDocument, DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import { COMPONENT_ATTRIBUTES, isMarked, isRekaPart } from './attributes/component'
import {
  applyBorder,
  applyBoxSizing,
  applyCornerRadii,
  applyFlexGap,
  clipsOverflow,
  applyPadding,
  applyPositioning,
  fillsFromStyle,
  setNodeBox
} from './box'
import { hasBoxStyle } from './boxes'
import { flattenContentsBoxes } from './contents'
import { mergedStyle, pickStyle } from './css-values'
import {
  alignBlocksInFlow,
  type FlowBlock,
  alignBlockLines,
  applyContainerLayout,
  applyFlowSizing,
  elementDisplay,
  flowOf,
  hasContent,
  inheritedTextStyle,
  isInlineLevel,
  hiddenByVisibility,
  hiddenPart,
  splitOutOfFlow,
  isRightToLeft,
  isUnseen,
  textLayerAlign,
  type FlowKind,
  type ParentFlow
} from './flow'
import { alignGridItems, isGrid } from './grid'
import {
  applyImageFill,
  backgroundImageFills,
  recordRasterMask,
  type BackgroundPicture
} from './image-fills'
import { isSVGArtwork, maskSVG } from './pictures'
import {
  applyCapturedLines,
  capturedLayerBox,
  capturedTextBox,
  ownTextBox,
  capturedRunBox,
  splitIndentedRuns,
  placeTopLevelLayers,
  type CapturedBox,
  type CapturedBoxes
} from './placement'
import { applyRing, spreadsByClipping } from './rings'
import { boxShadows, cssShadows, foldShadowCarriers, type CarriedShadows } from './shadow-carriers'
import { stackingOf, type Stackings } from './stacking'
import { applySVGSize, isInlineSVG } from './svg'
import {
  applyCollapsedBorders,
  applyTableLayout,
  collapsesBorders,
  isTable,
  isTableColumn,
  isTableRow,
  layOutRowSpans,
  paintSharedBordersOnce,
  wrapTableGrid
} from './table'
import {
  blockRichText,
  characterStyleFromCSS,
  linkText,
  holdsTextBlocks,
  inlineRichText,
  isInlineContent,
  applyParagraphs,
  keepsSpaces,
  type CSSCharacterStyle
} from './text'
import { decoratedStyle } from './text/decoration'
import { isTextLikeElement, textBoxStyle, textContent, trimCollapsible } from './text/elements'
import { recordCSSTransform, type CSSTransforms } from './transform'
import type { LayerSources } from './variables/bindings'

export interface DesignDocumentToSceneGraphOptions {
  pageName?: string
}

function applyElementStyle(
  graph: SceneGraph,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration,
  pictures: BackgroundPicture[],
  carried: readonly Effect[] = []
): void {
  setNodeBox(node, style)
  applyBoxSizing(node, style)
  applyPositioning(node, style)
  applyPadding(node, style)

  const placedLater = pictures.length
  const fills = [
    ...fillsFromStyle(style, 'background-color'),
    ...backgroundImageFills(graph, node, element, style, pictures)
  ]
  if (fills.length > 0) node.fills = fills
  // The picture an element shows paints over its backgrounds, those placed later too.
  applyImageFill(graph, node, element, style, pictures, placedLater)
  recordRasterMask(graph, node, element, style, pictures)

  applyBorder(node, element, style)

  const shadows = [...boxShadows(pickStyle(style, 'box-shadow')), ...carried]
  const effects = applyRing(node, element, style, shadows)
  if (effects.length > 0) node.effects = effects

  const opacity = parseCSSNumber(pickStyle(style, 'opacity'))
  if (opacity !== null) node.opacity = opacity

  applyCornerRadii(node, style, element.layout?.box ?? node)

  if (clipsOverflow(style) || spreadsByClipping(node, element, style)) node.clipsContent = true

  const alignSelf = parseCSSAlignSelf(pickStyle(style, 'align-self')) ?? 'AUTO'
  if (alignSelf !== 'AUTO') node.layoutAlignSelf = alignSelf
}

const CHARACTER_FIELDS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontVariations',
  'opticalSizeFromFontSize',
  'italic',
  'letterSpacing',
  'lineHeight',
  'fills',
  'textDecoration',
  'textDecorationStyle',
  'textDecorationThickness',
  'textDecorationFills',
  'textDecorationSkipInk',
  'textUnderlineOffset',
  'textCase'
] as const satisfies readonly (keyof CSSCharacterStyle)[]

function applyTextStyle(node: SceneNode, style: DesignStyleDeclaration): void {
  setNodeBox(node, style)
  applyPositioning(node, style)
  Object.assign(node, characterStyleFromCSS(style, pick(node, CHARACTER_FIELDS)))

  const opacity = parseCSSNumber(pickStyle(style, 'opacity'))
  if (opacity !== null) node.opacity = opacity

  const effects = cssShadows(pickStyle(style, 'text-shadow'))
  if (effects.length > 0) node.effects = effects

  if (isRightToLeft(style)) node.textDirection = 'RTL'
  const align = textLayerAlign(style)
  if (align) node.textAlignHorizontal = align

  // Lays out as one line through its sizing; the line limit is for truncating it, as an
  // export writes it back as `nowrap`.
  if (pickStyle(style, 'white-space') === 'nowrap') node.maxLines = 1

  // An element of text aligns across its flow as a box does; text that runs in a box has only
  // the styles it inherits, which this is not.
  const alignSelf = parseCSSAlignSelf(pickStyle(style, 'align-self')) ?? 'AUTO'
  if (alignSelf !== 'AUTO') node.layoutAlignSelf = alignSelf
}

/**
 * Text and inline elements, or blocks of text, as one text layer: spans become runs, blocks
 * paragraphs, and lists list paragraphs, as Figma holds rich text.
 */
function createRichTextNode(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  style: DesignStyleDeclaration,
  display: string,
  parentFlow: ParentFlow
): SceneNode {
  const node = graph.createNode('TEXT', parentId, { name: 'Text' })
  applyTextStyle(node, style)
  const blocks = holdsTextBlocks(element, isPlainElement, isInlineElement)
  const base = pick(node, CHARACTER_FIELDS)
  const rich = blocks ? blockRichText(element, style, base) : inlineRichText(element, style, base)
  node.text = rich.text
  node.name = rich.text.slice(0, 32) || 'Text'
  node.styleRuns = rich.styleRuns
  if (blocks) applyParagraphs(node, rich)
  applyFlowSizing(graph, node, style, display, parentFlow)
  return node
}

/** Whether an element draws nothing of its own, so its text can join the text around it. */
function isPlainElement(element: DesignElement): boolean {
  return !isMarked(element) && !hasBoxStyle(element, mergedStyle(element))
}

function isInlineElement(element: DesignElement): boolean {
  if (isRekaPart(element)) return false
  const style = mergedStyle(element)
  return elementDisplay(element, style) === 'inline' && !hasBoxStyle(element, style)
}

/** Whether the element's children are text in one layer: inline content, or text blocks. */
function holdsRichText(element: DesignElement): boolean {
  if (!element.children.some((child) => child.type === 'element')) return false
  if (holdsTextBlocks(element, isPlainElement, isInlineElement)) return true
  return isInlineContent(element, isInlineElement)
}

function createTextNode(
  graph: SceneGraph,
  parentId: string,
  text: string,
  style: DesignStyleDeclaration,
  display: string,
  parentFlow: ParentFlow
) {
  const node = graph.createNode('TEXT', parentId, { name: text.slice(0, 32) || 'Text', text })
  applyTextStyle(node, style)
  applyFlowSizing(graph, node, style, display, parentFlow)
  return node
}

/** What building the layers records for laying them out: captured boxes and transforms. */
interface Recorded {
  boxes: CapturedBoxes
  transforms: CSSTransforms
  /**
   * Inline SVG, and images showing SVG, by the frame built for each, for the caller to draw once
   * laid out.
   */
  svgs: Map<string, DesignElement>
  /** The element each layer was built from. */
  sources: LayerSources
  /** Cells of tables with collapsed borders, until their table draws each shared border once. */
  collapsedCells: SceneNode[]
  /** Containers whose children paint in `z-index` order, for `applyStacking` once laid out. */
  stackings: Stackings
  /** Background pictures to place once laid out, by `placeBackgroundPictures`. */
  backgroundPictures: BackgroundPicture[]
  carriedShadows: CarriedShadows
}

/** Remembers where the layer's element was laid out, and how many lines its text took. */
function record(
  graph: SceneGraph,
  recorded: Recorded,
  node: SceneNode,
  captured: CapturedBox | undefined
) {
  if (!captured) return
  recorded.boxes.set(node.id, captured)
  applyCapturedLines(graph, node, captured)
}

/** Remembers the element's box, and its transform, for the layer built for it. */
function recordElement(
  graph: SceneGraph,
  recorded: Recorded,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration
) {
  const captured = capturedLayerBox(element, node.type === 'TEXT')
  record(graph, recorded, node, captured)
  recorded.sources.set(node.id, element)
  // An element a code component rendered says where its source writes it.
  node.pluginData = withCodeSource(node, element.attrs[CODE_SOURCE_ATTRIBUTE])
  recordCSSTransform(recorded.transforms, node.id, style, captured)
}

/**
 * The text layer an element is when it only styles its words, or null when it draws a box. A
 * part of a control, such as a dialog's title, is a slot, which needs a box of its own.
 */
function textLayer(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  at: { style: DesignStyleDeclaration; display: string; parentFlow: ParentFlow; recorded: Recorded }
): SceneNode | null {
  const { style, display, parentFlow, recorded } = at
  if (isRekaPart(element) || recorded.carriedShadows.has(element)) return null
  if (
    isTextLikeElement(element) &&
    !hasBoxStyle(element, textBoxStyle(element, style), parentFlow) &&
    element.children.every((child) => child.type === 'text')
  ) {
    const text = createTextNode(graph, parentId, textContent(element), style, display, parentFlow)
    linkText(text, element)
    recordElement(graph, recorded, text, element, style)
    return text
  }
  if (hasBoxStyle(element, style, parentFlow) || !holdsRichText(element)) return null
  const text = createRichTextNode(graph, parentId, element, style, display, parentFlow)
  recordElement(graph, recorded, text, element, style)
  return text
}

function createElementNode(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  parentFlow: ParentFlow,
  recorded: Recorded,
  around: DesignStyleDeclaration
): SceneNode | null {
  const style = decoratedStyle(element, around)
  const display = elementDisplay(element, style)
  if (display === 'none' || isTableColumn(display) || isUnseen(element)) return null
  if (isInlineSVG(element) || isSVGArtwork(element))
    return createSVGFrame(graph, parentId, element, parentFlow, recorded)
  const text = textLayer(graph, parentId, element, { style, display, parentFlow, recorded })
  if (text) return text

  const node = graph.createNode('FRAME', parentId, {
    name: element.attrs.id || element.attrs.class || element.tagName,
    clipsContent: false
  })
  const carried = recorded.carriedShadows.get(element)
  applyElementStyle(graph, node, element, style, recorded.backgroundPictures, carried)
  applyCollapsedBorders(node, element, style, display)
  recordElement(graph, recorded, node, element, style)
  // A box without content keeps its own size, as an image does, unless it declares a layout.
  const flow = hasContent(element) || flowOf(display) === 'flex' ? flowOf(display) : null
  if (flow) {
    applyContainerLayout(node, element, style, flow)
    if (flow === 'flex') applyFlexGap(node, style)
    applyTableLayout(node, style, display)
  }
  applyFlowSizing(graph, node, style, display, parentFlow)

  if (display === 'table-cell' && collapsesBorders(style)) recorded.collapsedCells.push(node)
  const ownCells = recorded.collapsedCells.length
  const parts = createChildLayers(graph, node, element, style, flow, recorded, isGrid(display))
  layOutTablesAndGrids(graph, node, style, display, parts, recorded, ownCells)
  const stacking = stackingOf(node, style, parts)
  if (stacking) recorded.stackings.push(stacking)
  return node
}

/**
 * What tables and grids add once their children are layers: a table draws each collapsed border
 * once, its cells' from `cellsFrom` on, and boxes its captions; a row lays out cells that span
 * rows; a grid aligns its items.
 */
function layOutTablesAndGrids(
  graph: SceneGraph,
  node: SceneNode,
  style: DesignStyleDeclaration,
  display: string,
  parts: FlowBlock[],
  recorded: Recorded,
  cellsFrom: number
): void {
  if (isTable(display)) {
    const cells = recorded.collapsedCells.splice(cellsFrom)
    if (collapsesBorders(style)) paintSharedBordersOnce(cells, recorded.boxes)
    wrapTableGrid(graph, node, parts, recorded.boxes)
  }
  if (isTableRow(display)) layOutRowSpans(node, parts, recorded.boxes)
  if (isGrid(display)) alignGridItems(graph, node, parts, style, recorded.boxes)
}

/**
 * Inline SVG as a frame with the element's box and style and none of its shapes, recorded for
 * the caller to draw into once layout has sized it.
 */
function createSVGFrame(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  parentFlow: ParentFlow,
  recorded: Recorded
): SceneNode {
  const style = mergedStyle(element)
  const node = graph.createNode('FRAME', parentId, {
    name: element.attrs.id || element.attrs.class || element.tagName,
    clipsContent: false
  })
  applyElementStyle(graph, node, element, style, recorded.backgroundPictures)
  // A mask's background shows through its shapes only, which the artwork paints.
  if (maskSVG(element)) node.fills = []
  applySVGSize(node, element, style)
  recordElement(graph, recorded, node, element, style)
  recorded.svgs.set(node.id, element)
  applyFlowSizing(graph, node, style, elementDisplay(element, style), parentFlow)
  return node
}

/**
 * An element's text as one layer, the boxes out of the flow inside it as layers of their own, or
 * null when its children are not text: a flex container's and a grid's children are items, each
 * a layer its container aligns, so only outside them is the element split.
 */
function createTextChildLayers(
  graph: SceneGraph,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration,
  flow: FlowKind | null,
  recorded: Recorded
): FlowBlock[] | null {
  const { inFlow, outOfFlow } = splitOutOfFlow(element)
  if (!holdsRichText(inFlow)) return null
  const textStyle = inheritedTextStyle(style)
  const textDisplay = flow === 'inline' ? 'inline' : 'block'
  const text = createRichTextNode(graph, node.id, inFlow, textStyle, textDisplay, flow ?? 'none')
  record(graph, recorded, text, capturedTextBox(element))
  recorded.sources.set(text.id, element)
  if (flow === 'block') alignBlockLines(graph, node, style, true)
  return outOfFlow.flatMap((box) => {
    const layer = createDesignNode(graph, node.id, box, flow ?? 'none', recorded, style)
    return layer ? [{ layer, element: box, style: mergedStyle(box) }] : []
  })
}

/**
 * A box's children as layers: blocks of text in its own flow as one text, since a flex box's
 * children are items, or each child as a layer of its own. Returns the layers of its child
 * elements, with their styles.
 */
function createChildLayers(
  graph: SceneGraph,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration,
  flow: FlowKind | null,
  recorded: Recorded,
  grid = false
): FlowBlock[] {
  const text =
    flow !== 'flex' && !grid
      ? createTextChildLayers(graph, node, element, style, flow, recorded)
      : null
  if (text) return text
  const textBox = ownTextBox(element, flow === 'flex' || grid)
  // Whether everything the element holds sits in its lines, which its `text-align` aligns.
  let inlineContent = true
  const blocks: FlowBlock[] = []
  const parts: FlowBlock[] = []
  // A box hidden by `visibility` hides the text it holds itself, though a child may show again.
  const textHidden = hiddenByVisibility(style)
  for (const child of textBox ? element.children : splitIndentedRuns(element.children)) {
    const layer = createDesignNode(graph, node.id, child, flow ?? 'none', recorded, style)
    // Text the element holds directly sits in its lines; an element that became text has its own box.
    if (layer?.type === 'TEXT' && child.type === 'text') {
      record(graph, recorded, layer, textBox ?? capturedRunBox(child))
      recorded.sources.set(layer.id, element)
      if (textHidden) layer.visible = false
    }
    if (child.type !== 'element' || !layer) continue
    const childStyle = mergedStyle(child)
    parts.push({ layer, element: child, style: childStyle })
    // An absolutely positioned box is out of the flow, in no line and no block of its own.
    if (layer.layoutPositioning === 'ABSOLUTE') continue
    if (isInlineLevel(elementDisplay(child, childStyle))) continue
    inlineContent = false
    if (layer.type === 'FRAME') blocks.push({ layer, element: child, style: childStyle })
  }
  if (flow === 'block') {
    alignBlocksInFlow(graph, node, blocks, style)
    alignBlockLines(graph, node, style, inlineContent)
  }
  return parts
}

function createDesignNode(
  graph: SceneGraph,
  parentId: string,
  node: DesignNode,
  parentFlow: ParentFlow,
  recorded: Recorded,
  around: DesignStyleDeclaration = {}
): SceneNode | null {
  if (node.type === 'text') {
    if (node.text.trim().length === 0) return null
    // Text runs in block flow and flex containers are blocks of their own, as CSS boxes them.
    const display = parentFlow === 'inline' ? 'inline' : 'block'
    const style = inheritedTextStyle(around)
    // A run placed at its words starts and ends with them, without the spaces CSS collapses there.
    const text = node.lines && !keepsSpaces(style) ? trimCollapsible(node.text) : node.text
    return createTextNode(graph, parentId, text, style, display, parentFlow)
  }
  // A line break moves the text after it to the next line, which its own box places.
  if (node.tagName.toLowerCase() === 'br') return null

  const layer = createElementNode(graph, parentId, node, parentFlow, recorded, around)
  // A box CSS hides keeps its room and its layers, hidden, as a layer is hidden; one a child
  // shows inside paints nothing of its own.
  const hidden = layer ? hiddenPart(node) : 'none'
  if (layer && hidden === 'all') layer.visible = false
  if (layer && hidden === 'own') {
    Object.assign(layer, { fills: [], strokes: [], effects: [] })
    // Its background pictures are its own paint too, which placement would add back.
    recorded.backgroundPictures = recorded.backgroundPictures.filter(
      (picture) => picture.nodeId !== layer.id
    )
  }
  return layer
}

function fitPageToChildren(page: SceneNode, graph: SceneGraph): void {
  const children = graph.getChildren(page.id)
  if (children.length === 0) return
  page.width = maxOf(children.map((child) => child.x + child.width))
  page.height = maxOf(children.map((child) => child.y + child.height))
}

/** Layers built from a styled document, with the boxes its layout was captured at. */
export interface DesignLayers {
  graph: SceneGraph
  /** Empty unless the document's layout was recorded; see `placeLayersFromLayout`. */
  boxes: CapturedBoxes
  /** The elements' transforms, for `applyCSSTransforms` once the layers are laid out. */
  transforms: CSSTransforms
  /**
   * Inline SVG elements by the frame built for each. The frame takes the element's box and
   * style but none of its shapes, which the caller draws into it at the size layout gives it.
   */
  svgs: Map<string, DesignElement>
  /** The element each layer was built from; a text layer's is the element that holds it. */
  sources: LayerSources
  /** Containers whose children paint in `z-index` order, for `applyStacking` once laid out. */
  stackings: Stackings
  /** Background pictures to place once laid out, by `placeBackgroundPictures`. */
  backgroundPictures: BackgroundPicture[]
}

/**
 * The layers a styled document describes. Where its layout was recorded, top-level layers sit
 * at their captured boxes, and `boxes` lets the caller check auto layout against the rest once
 * it has laid the layers out.
 */
export function designDocumentToLayers(
  styled: DesignDocument,
  options: DesignDocumentToSceneGraphOptions = {}
): DesignLayers {
  const { document, carried, originalOf } = foldShadowCarriers(styled)
  const graph = new SceneGraph()
  const page = graph.getPages().find((node) => node.type === 'CANVAS') ?? graph.addPage('DesignDOM')
  const recorded: Recorded = {
    boxes: new Map(),
    transforms: new Map(),
    svgs: new Map(),
    sources: new Map(),
    collapsedCells: [],
    stackings: [],
    backgroundPictures: [],
    carriedShadows: carried
  }

  page.name = options.pageName ?? 'DesignDOM'

  flattenContentsBoxes(document)
  for (const child of document.children) {
    createDesignNode(graph, page.id, child, 'none', recorded)
  }
  placeTopLevelLayers(graph, page.id, recorded.boxes)

  fitPageToChildren(page, graph)
  const { boxes, transforms, svgs, stackings, backgroundPictures } = recorded
  const sources = new Map(
    [...recorded.sources].map(([id, element]) => [id, originalOf(element)] as const)
  )
  return { graph, boxes, transforms, svgs, sources, stackings, backgroundPictures }
}

export function designDocumentToSceneGraph(
  document: DesignDocument,
  options: DesignDocumentToSceneGraphOptions = {}
): SceneGraph {
  return designDocumentToLayers(document, options).graph
}

export { elementSVG, imagePicture, type ElementSVG, type ImagePicture } from './pictures'
export { placeLayersFromLayout, type CapturedBox, type CapturedBoxes } from './placement'
export { COMPONENT_ATTRIBUTES, isMarked, isUnseen }
export { bindThemeVariables, type LayerSources } from './variables/bindings'
export type { HTMLTheme, ThemeMode } from './variables/theme'
export { applyCSSTransforms, type CSSTransform, type CSSTransforms } from './transform'
export { applyStacking, type Stacking, type Stackings } from './stacking'
export { pictureRect, placeBackgroundPictures } from './background-placement'
export type { BackgroundArtwork, SVGPictureSize } from './background-placement'
export type { BackgroundPicture } from './image-fills'

export type { DesignDocumentToSceneGraphOptions as ToSceneGraphOptions }
