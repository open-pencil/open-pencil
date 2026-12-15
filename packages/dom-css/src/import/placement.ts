import { isEqual, pick } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { computeBounds } from '@open-pencil/scene-graph/geometry'
import {
  autoLayoutSizingFields,
  includedStrokeWeights,
  layoutSizing,
  layoutSizingUpdates
} from '@open-pencil/scene-graph/layout'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { minOf } from '@open-pencil/std/arrays'

import type { DesignElement, DesignNode, DesignText } from '../types'
import { contentInsets } from './box'
import { mergedStyle, pickStyle } from './css-values'
import { isOutOfFlow } from './flow'

/**
 * Where the engine that styled the document laid a layer out. For text, `box` is the box its
 * lines stack in, `lines` how many there are, and `extent` the box the words themselves take.
 */
export interface CapturedBox {
  box: Rect
  lines?: number
  extent?: Rect
  /** The element's own box, when the layer's box is another, as a text layer's lines are. */
  element?: Rect
  /**
   * The room balanced text had across, its element's content box, when the layer is narrowed to
   * its widest line: see `widenOverwrapped`.
   */
  room?: Rect
}

/** Captured boxes by the id of the layer built for them. */
export type CapturedBoxes = Map<string, CapturedBox>

/**
 * How far, in CSS pixels, a laid-out layer may sit from its captured box and still match: less
 * than a pixel, so an off-by-one, such as a border counted once, is still corrected.
 */
const TOLERANCE = 0.5

const SIZE_FIELDS = [
  'width',
  'height',
  'layoutGrow',
  'layoutAlignSelf',
  'textAutoResize',
  'primaryAxisSizing',
  'counterAxisSizing'
] as const satisfies readonly (keyof SceneNode)[]

/** The fields that say how a layer sizes, as opposed to the size it has. */
const SIZING_MODE_FIELDS = SIZE_FIELDS.filter((field) => field !== 'width' && field !== 'height')

const PAGE_ORIGIN: Rect = { x: 0, y: 0, width: 0, height: 0 }

/** How far past its rounded box a line may reach and still be in it, in pixels. */
const ROUNDING = 1

/** The element's own box, when its layout was recorded, and the extent of its words. */
export function capturedBox(element: DesignElement): CapturedBox | undefined {
  const layout = element.layout
  if (!layout) return undefined
  // An inline element's text runs along its fragments, one on each line it spans.
  const lines = layout.lines ?? layout.fragments ?? []
  return lines.length > 0
    ? { box: layout.box, lines: lines.length, extent: computeBounds(lines) }
    : { box: layout.box }
}

/**
 * The lines of the text an element holds: its own, or, for text blocks one text layer joins, as a
 * heading and its description are, those of the blocks it holds.
 */
function textLines(element: DesignElement): Rect[] {
  const own = element.layout?.lines
  if (own && own.length > 0) return own
  // A block taken out of the flow becomes a layer of its own, not part of this text.
  return element.children.flatMap((child) =>
    child.type === 'element' && !isOutOfFlow(child) ? textLines(child) : []
  )
}

/**
 * The box of the text an element holds: across, its content box, inside its padding and
 * borders, which its lines wrap to; down, the lines themselves, which start lower than the
 * content box when the element aligns its content, as a table cell does by `vertical-align`.
 * The words take less when they do not fill a line, as a layer that fills its parent's width
 * is wider than its words. Text the browser balances, or wraps to avoid a lone last word, breaks
 * where it would not by filling each line, so it is as wide as its widest line, where filling
 * each line breaks it the same way.
 */
export function capturedTextBox(element: DesignElement): CapturedBox | undefined {
  const box = element.layout?.box
  const lines = textLines(element)
  if (!box || lines.length === 0) return undefined
  const layout = { box, lines }
  const style = mergedStyle(element)
  const insets = contentInsets(style)
  const extent = computeBounds(layout.lines)
  const wrapStyle = pickStyle(style, 'text-wrap-style')?.trim()
  const narrowed = layout.lines.length > 1 && (wrapStyle === 'balance' || wrapStyle === 'pretty')
  // The engine rounds boxes to the nearest whole pixel but not the lines it sets in them, and the
  // editor sizes text up to the next whole pixel: where that leaves the widest line up to a pixel
  // past the box, the box takes it, or a line that fit on the page wraps. Lines further past it,
  // as with a wrapped line's trailing space, stay as the page has them. The editor measures the
  // lines from where the text starts, which may lie between pixels.
  const x = layout.box.x + insets.left
  const content = layout.box.width - insets.left - insets.right
  const reach = Math.ceil(extent.x + extent.width - x)
  const rounded = reach - content <= ROUNDING
  const room = {
    x,
    y: extent.y,
    width: rounded ? Math.max(content, reach) : content,
    height: extent.height
  }
  return {
    box: narrowed ? { ...room, x: extent.x, width: Math.ceil(extent.width) } : room,
    lines: layout.lines.length,
    extent,
    ...(narrowed && { room })
  }
}

/**
 * Widens text narrowed to its widest line where the editor's font sets it a little wider than
 * the page's, so a word that fit there wraps onto a line the page did not have: it takes the
 * room the page had across instead, where its lines may break elsewhere but are no more than the
 * page's. Returns whether it widened.
 */
function widenOverwrapped(node: SceneNode, captured: CapturedBox): boolean {
  const { room, lines } = captured
  if (node.type !== 'TEXT' || !room || !lines) return false
  const lineHeight = captured.box.height / lines
  if (node.height <= captured.box.height + lineHeight / 2) return false
  // Moved with its box, which a transform recorded for it reads once placement is done.
  node.x += room.x - captured.box.x
  captured.box = { ...captured.box, x: room.x, width: room.width }
  delete captured.room
  return true
}

/**
 * The box of the layer built for an element: a text layer the element itself became takes the box
 * its lines are in, which balanced text narrows to its widest line; any other layer the element's.
 */
export function capturedLayerBox(element: DesignElement, isText: boolean): CapturedBox | undefined {
  const text = isText ? capturedTextBox(element) : undefined
  return text && element.layout ? { ...text, element: element.layout.box } : capturedBox(element)
}

/**
 * The box a run of text that is a flex or grid item of its own was laid out in: the extent of its
 * container's lines, which are that run's alone.
 */
export function capturedLinesBox(element: DesignElement): CapturedBox | undefined {
  const lines = element.layout?.lines
  if (!lines || lines.length === 0) return undefined
  const extent = computeBounds(lines)
  return { box: extent, lines: lines.length, extent }
}

/**
 * The box a run of text among other elements was laid out in, from the boxes of its words: a run
 * beside an inline box or a forced break holds only part of its element's lines.
 */
export function capturedRunBox(text: DesignText): CapturedBox | undefined {
  if (!text.lines || text.lines.length === 0) return undefined
  const extent = computeBounds(text.lines)
  return { box: extent, lines: text.lines.length, extent }
}

/** How far right of the lines after it, in pixels, a run's first line starts to stand apart. */
const INDENT_TOLERANCE = 1

/**
 * An element's children with each run of text split where one text layer could not hold it: a
 * run that starts partway along a line, after an inline box, and wraps onto lines that start
 * further left becomes its first line and the rest, each a run with its own lines. Only runs
 * placed at their own words split: text that takes its element's lines indents its first line.
 */
export function splitIndentedRuns(children: readonly DesignNode[]): DesignNode[] {
  return children.flatMap((child): DesignNode[] => {
    const { lines, lineStarts } = child.type === 'text' ? child : {}
    if (child.type !== 'text' || !lines || !lineStarts || lines.length < 2) return [child]
    const [first, ...rest] = lines
    const at = lineStarts[1] ?? 0
    if (first.x - minOf(rest.map((line) => line.x)) <= INDENT_TOLERANCE || at <= 0) return [child]
    return [
      { type: 'text', text: child.text.slice(0, at), lines: [first], lineStarts: [lineStarts[0]] },
      {
        type: 'text',
        text: child.text.slice(at),
        lines: rest,
        lineStarts: lineStarts.slice(1).map((start) => start - at)
      }
    ]
  })
}

/** Text the page set on one line, which keeps to one line and measures its own width. */
function isSingleLine(node: SceneNode, captured: CapturedBox): boolean {
  return node.type === 'TEXT' && captured.lines === 1
}

/**
 * Prepares a text layer for its captured lines: text the page set on one line sizes to its
 * words, so a fallback font a little wider than the page's does not wrap it. It hugs them on
 * both axes, opting out of a stretch its parent gives its children, rather than filling its
 * parent, which would make it wrapping text of the parent's width again.
 */
export function applyCapturedLines(
  graph: SceneGraph,
  node: SceneNode,
  captured: CapturedBox
): void {
  if (!isSingleLine(node, captured)) return
  for (const axis of ['HORIZONTAL', 'VERTICAL'] as const) {
    Object.assign(node, layoutSizingUpdates(graph, node, axis, 'HUG'))
  }
  // Each axis's update reads the other's sizing as it was, so the text's own resizing is set last.
  node.textAutoResize = 'WIDTH_AND_HEIGHT'
}

function offset(rect: Rect, origin: Rect): Rect {
  return { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height }
}

function near(a: number, b: number, slack = 0): boolean {
  return Math.abs(a - b) <= TOLERANCE + slack
}

/**
 * How far, across and down, a layer's laid-out size may be from its captured one because text it
 * sizes to is measured in the editor's fonts, which set words a pixel or more wider or narrower
 * than the page's. A box that hugs its text grows or shrinks with it, as it would in the page,
 * rather than being fixed at a size that clips a longer text.
 */
interface Slack {
  width: number
  height: number
}

const NO_SLACK: Slack = { width: 0, height: 0 }

/** The slack of each laid-out layer, and of what each container lays out, for one comparison. */
function slackOf(graph: SceneGraph, boxes: CapturedBoxes) {
  const own = new Map<string, Slack>()
  /** What a stack's children differ by: along it, all of theirs added up; across, the widest. */
  const content = (node: SceneNode): Slack => {
    const mode = node.layoutMode
    if (mode !== 'HORIZONTAL' && mode !== 'VERTICAL') return NO_SLACK
    const along = mode === 'HORIZONTAL' ? 'width' : 'height'
    const across = mode === 'HORIZONTAL' ? 'height' : 'width'
    const slack = { width: 0, height: 0 }
    for (const child of graph.getChildren(node.id)) {
      if (!child.visible || child.layoutPositioning === 'ABSOLUTE') continue
      const each = layer(child)
      slack[along] += each[along]
      // Wrapped lines stack across, so theirs add up too.
      slack[across] =
        node.layoutWrap === 'WRAP'
          ? slack[across] + each[across]
          : Math.max(slack[across], each[across])
    }
    return slack
  }
  const layer = (node: SceneNode): Slack => {
    const known = own.get(node.id)
    if (known) return known
    const slack = node.type === 'TEXT' ? textSlack(node, boxes.get(node.id)) : hugged(node)
    own.set(node.id, slack)
    return slack
  }
  const hugged = (node: SceneNode): Slack => {
    const slack = content(node)
    const hugs = (axis: 'HORIZONTAL' | 'VERTICAL') => layoutSizing(graph, node, axis) === 'HUG'
    return {
      width: hugs('HORIZONTAL') ? slack.width : 0,
      height: hugs('VERTICAL') ? slack.height : 0
    }
  }
  return { layer, content }
}

/**
 * How far text sized to its words is from the words the page set: a single line's width, and
 * the height of lines it measures itself. Words a fraction of a pixel wide leave the boxes around
 * them up to a pixel off their sum, as the page snaps their edges to whole pixels.
 */
function textSlack(node: SceneNode, captured: CapturedBox | undefined): Slack {
  if (!captured) return NO_SLACK
  const words = captured.extent ?? captured.box
  const snapped = Number.isInteger(words.width) ? 0 : 1
  return {
    width: isSingleLine(node, captured) ? Math.abs(node.width - words.width) + snapped : 0,
    height: node.textAutoResize === 'NONE' ? 0 : Math.abs(node.height - captured.box.height)
  }
}

/**
 * Whether a layer is the size it was captured at, give or take its slack. Text's height follows
 * its lines as it measures them, and a single line's width follows its font, so neither is
 * compared.
 */
function sizeMatches(node: SceneNode, captured: CapturedBox, slack: Slack = NO_SLACK): boolean {
  if (isSingleLine(node, captured)) return true
  if (!near(node.width, captured.box.width, slack.width)) return false
  return node.type === 'TEXT' || near(node.height, captured.box.height, slack.height)
}

/**
 * Whether a single line of text starts where its words did. Centered or right-aligned words
 * move by up to the difference between the two fonts' widths, so that much is allowed, and by
 * as much as the text around it moves them.
 */
function lineMatches(node: SceneNode, captured: CapturedBox, origin: Rect, shift: number): boolean {
  const words = offset(captured.extent ?? captured.box, origin)
  return near(node.x, words.x, Math.abs(node.width - words.width) + shift)
}

/**
 * Whether a layer sits where it was captured relative to `origin`, give or take `shift`: how far
 * the text its siblings and its parent size to moves it.
 */
function matches(
  node: SceneNode,
  captured: CapturedBox,
  origin: Rect,
  slack: Slack,
  shift: Slack
): boolean {
  const rect = offset(captured.box, origin)
  if (!near(node.y, rect.y, shift.height)) return false
  if (isSingleLine(node, captured)) return lineMatches(node, captured, origin, shift.width)
  return near(node.x, rect.x, shift.width) && sizeMatches(node, captured, slack)
}

/** Whether a layer lays its children out, as a stack or a grid, rather than holding them where they are. */
function laysOutChildren(node: SceneNode): boolean {
  return node.layoutMode !== 'NONE'
}

/** Gives a layer the size it was captured at, and returns whether that changed it. */
function fixSize(node: SceneNode, captured: CapturedBox): boolean {
  const before = pick(node, SIZE_FIELDS)
  node.layoutGrow = 0
  if (node.layoutAlignSelf === 'STRETCH') node.layoutAlignSelf = 'AUTO'
  if (node.type === 'TEXT') {
    if (!isSingleLine(node, captured)) {
      node.width = captured.box.width
      node.textAutoResize = 'HEIGHT'
    }
  } else {
    node.width = captured.box.width
    node.height = captured.box.height
    const mode = node.layoutMode
    if (mode !== 'NONE' && mode !== 'GRID') {
      Object.assign(node, autoLayoutSizingFields(mode, 'FIXED', 'FIXED'))
    }
  }
  return !isEqual(pick(node, SIZE_FIELDS), before)
}

/**
 * Moves a layer to where it was captured relative to `origin`, a single line where its words
 * were, and gives it its captured size unless it already has it, give or take its slack. Placed,
 * it no longer fills its parent.
 */
function place(node: SceneNode, captured: CapturedBox, origin: Rect, slack?: Slack): void {
  const rect = offset(captured.box, origin)
  const words =
    isSingleLine(node, captured) && captured.extent ? offset(captured.extent, origin) : rect
  node.x = words.x
  node.y = rect.y
  if (!slack || !sizeMatches(node, captured, slack)) {
    fixSize(node, captured)
    return
  }
  node.layoutGrow = 0
  if (node.layoutAlignSelf === 'STRETCH') node.layoutAlignSelf = 'AUTO'
}

/**
 * Places the page's top-level layers where the page had them, at the size it gave them. A box
 * keeps how it sizes, so one that hugs its content, as an inline-level box does, still hugs it
 * where layout reproduces its size; `placeLayersFromLayout` fixes the size of one it does not.
 */
export function placeTopLevelLayers(graph: SceneGraph, pageId: string, boxes: CapturedBoxes): void {
  for (const node of graph.getChildren(pageId)) {
    const captured = boxes.get(node.id)
    if (!captured) continue
    const sizing = pick(node, SIZING_MODE_FIELDS)
    place(node, captured, PAGE_ORIGIN)
    if (node.type !== 'TEXT') Object.assign(node, sizing)
  }
}

/**
 * Positions a container's children where they were captured, instead of by auto layout. A child
 * already its captured size keeps how it sizes, so a button among them still hugs its label.
 */
function placeChildren(
  graph: SceneGraph,
  node: SceneNode,
  own: CapturedBox,
  boxes: CapturedBoxes,
  slack: (layer: SceneNode) => Slack
) {
  const sizes = graph.getChildren(node.id).map((child) => slack(child))
  node.layoutMode = 'NONE'
  node.width = own.box.width
  node.height = own.box.height
  for (const [index, child] of graph.getChildren(node.id).entries()) {
    const captured = boxes.get(child.id)
    if (captured) place(child, captured, own.box, sizes[index])
  }
}

type PaddingField = 'paddingTop' | 'paddingRight' | 'paddingBottom' | 'paddingLeft'

/**
 * The stacks each import has spaced as the page did, so each is spaced once and placed after.
 * Kept per import by its captured boxes.
 */
const respacedLayers = new WeakMap<CapturedBoxes, Set<string>>()

/**
 * Spaces a stack's children as the page did, where their margins, collapsed or negative, left
 * the same gap between each two: that gap is its spacing, the room before the first its start
 * padding, and, when it hugs its children, the room after the last its end padding. Returns
 * whether that changed it. A stack that wraps, aligns its children other than at the start, or
 * runs right to left keeps its spacing, and placement puts its children.
 */
function respace(graph: SceneGraph, node: SceneNode, own: CapturedBox, boxes: CapturedBoxes) {
  const mode = node.layoutMode
  if (mode !== 'HORIZONTAL' && mode !== 'VERTICAL') return false
  if (node.layoutWrap === 'WRAP' || node.primaryAxisAlign !== 'MIN') return false
  if (node.layoutDirection === 'RTL') return false
  const horizontal = mode === 'HORIZONTAL'
  const spans: [number, number][] = []
  for (const child of graph.getChildren(node.id)) {
    if (!child.visible || child.layoutPositioning === 'ABSOLUTE') continue
    const captured = boxes.get(child.id)
    if (!captured) return false
    const rect = offset(captured.box, own.box)
    spans.push(horizontal ? [rect.x, rect.x + rect.width] : [rect.y, rect.y + rect.height])
  }
  const first = spans.at(0)
  const last = spans.at(-1)
  if (!first || !last) return false
  const gaps = spans.slice(1).map(([start], index) => start - spans[index][1])
  const gap = gaps.at(0) ?? node.itemSpacing
  if (gaps.some((each) => !near(each, gap))) return false
  const [start, end]: [PaddingField, PaddingField] = horizontal
    ? ['paddingLeft', 'paddingRight']
    : ['paddingTop', 'paddingBottom']
  const fields = ['itemSpacing', start, end] as const
  const before = pick(node, fields)
  node.itemSpacing = gap
  const stroke = includedStrokeWeights(node)
  node[start] = first[0] - (horizontal ? stroke.left : stroke.top)
  if (node.primaryAxisSizing === 'HUG') {
    const size = horizontal ? own.box.width : own.box.height
    node[end] = size - last[1] - (horizontal ? stroke.right : stroke.bottom)
  }
  return !isEqual(pick(node, fields), before)
}

/**
 * The layers each import has corrected the size of without changing how they size, so a second
 * such correction is known to be layout imposing the size: a parent sizing its child, which
 * placing the parent's children settles. Kept per import by its captured boxes.
 */
const resizedLayers = new WeakMap<CapturedBoxes, Set<string>>()

/**
 * Whether a container's children land where the page had them. A box out of the flow takes no
 * part in auto layout, and its siblings do not move it, so it is placed where it was while auto
 * layout keeps laying out the rest; `placed` counts those.
 */
function checkChildren(
  graph: SceneGraph,
  node: SceneNode,
  own: CapturedBox,
  boxes: CapturedBoxes,
  slack: ReturnType<typeof slackOf>,
  imposed: ReadonlySet<string>
): { misplaced: boolean; placed: number } {
  // Text a child hugs moves the siblings after it, and those its parent centers or ends.
  const shift = slack.content(node)
  let misplaced = false
  let placed = 0
  for (const child of graph.getChildren(node.id)) {
    const captured = boxes.get(child.id)
    if (captured === undefined) continue
    const outOfFlow = child.layoutPositioning === 'ABSOLUTE'
    const moves = outOfFlow ? NO_SLACK : shift
    const fits =
      !imposed.has(child.id) && matches(child, captured, own.box, slack.layer(child), moves)
    if (fits) continue
    if (!outOfFlow) {
      misplaced = true
      continue
    }
    place(child, captured, own.box, slack.layer(child))
    placed++
  }
  return { misplaced, placed }
}

/**
 * Compares laid-out layers with where the page laid their elements out, and keeps auto layout
 * only where it reproduces them: a layer of the wrong size takes its captured size, and a
 * container whose children land elsewhere places them at their captured boxes instead. Sizes come
 * first: a child a little too large moves the siblings after it, and fixing its size keeps its
 * parent's auto layout, so children are placed only once no layer changes how it sizes. Returns
 * how many layers changed, so the caller lays out again until none do.
 */
export function placeLayersFromLayout(graph: SceneGraph, boxes: CapturedBoxes): number {
  const layers = graph
    .getPages()
    .flatMap((page) => graph.flattenTree(page.id).map(({ node }) => node))
    .filter((node) => node.type !== 'CANVAS' && boxes.has(node.id))
  const resizedBefore = resizedLayers.get(boxes) ?? new Set<string>()
  resizedLayers.set(boxes, resizedBefore)
  const imposed = new Set<string>()
  const slack = slackOf(graph, boxes)
  let changed = 0
  let resized = 0
  for (const node of layers) {
    const captured = boxes.get(node.id)
    if (captured && widenOverwrapped(node, captured)) changed++
    const own = boxes.get(node.id)
    if (!own || sizeMatches(node, own, slack.layer(node))) continue
    const sizing = pick(node, SIZING_MODE_FIELDS)
    const changedSize = fixSize(node, own)
    if (!isEqual(pick(node, SIZING_MODE_FIELDS), sizing)) {
      // A layer that sized itself stops doing so.
      changed++
    } else if (changedSize) {
      // Laid out once more at its corrected size, as wrapped text measures its height at a new
      // width; corrected again, its parent imposes the size, and places it below instead.
      if (resizedBefore.has(node.id)) {
        imposed.add(node.id)
      } else {
        resizedBefore.add(node.id)
        resized++
      }
    }
  }
  // Children are placed only once layout has run at the corrected sizes.
  if (changed + resized > 0) return changed + resized
  const respaced = respacedLayers.get(boxes) ?? new Set<string>()
  respacedLayers.set(boxes, respaced)
  for (const node of layers) {
    const own = boxes.get(node.id)
    if (!own || !laysOutChildren(node)) continue
    const { misplaced, placed } = checkChildren(graph, node, own, boxes, slack, imposed)
    changed += placed
    if (!misplaced) continue
    // A stack spaced as the page did is laid out again before its children are placed.
    if (!respaced.has(node.id)) {
      respaced.add(node.id)
      if (respace(graph, node, own, boxes)) {
        changed++
        continue
      }
    }
    placeChildren(graph, node, own, boxes, slack.layer)
    changed++
  }
  return changed
}

/** How many runs of text that show something an element holds among its children. */
function textRuns(element: DesignElement): number {
  return element.children.filter((child) => child.type === 'text' && child.text.trim() !== '')
    .length
}

/**
 * The box an element's own text was laid out in. Text alone in a box takes the box its lines are
 * in, beside boxes out of the flow, such as a link's overlay stretched over its card, which take
 * no part in its lines. Text among the items of a flex container or a grid is an item of its own,
 * its lines the container's only ones, as the items around it lay out as blocks; text among other
 * elements has no box of its own.
 */
export function ownTextBox(element: DesignElement, holdsItems: boolean): CapturedBox | undefined {
  const inFlow = element.children.filter((child) => !isOutOfFlow(child))
  if (inFlow.every((child) => child.type === 'text')) return capturedTextBox(element)
  return holdsItems && textRuns(element) === 1 ? capturedLinesBox(element) : undefined
}
