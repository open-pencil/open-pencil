import { compact, sum } from 'es-toolkit'

import { dimension, parseCSSNumber } from '@open-pencil/scene-graph/css'
import { computeBounds } from '@open-pencil/scene-graph/geometry'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { appendAll } from '@open-pencil/std/arrays'

import { collapsibleEdges } from '../import/text/elements'
import type { DesignElement, DesignLayout } from '../types'

/** The window of the sandboxed document, whose `Text` and `Element` its nodes are instances of. */
type DocumentView = Window & typeof globalThis

/** The attribute the element being measured carries while its boxes are read. */
const MEASURING_ATTRIBUTE = 'data-openpencil-measuring'

/**
 * Transforms move what is drawn, not the layout, so they are switched off while boxes are read;
 * transitions and animations too, so switching them off does not animate. Only in the element
 * being measured: a page that shows the element it copies keeps that element's animations.
 */
const UNTRANSFORMED_CSS =
  [
    `[${MEASURING_ATTRIBUTE}]`,
    `[${MEASURING_ATTRIBUTE}]::before`,
    `[${MEASURING_ATTRIBUTE}]::after`,
    `[${MEASURING_ATTRIBUTE}] *`,
    `[${MEASURING_ATTRIBUTE}] *::before`,
    `[${MEASURING_ATTRIBUTE}] *::after`
  ].join(',') +
  '{transform:none!important;translate:none!important;rotate:none!important;' +
  'scale:none!important;transition:none!important;animation:none!important}'

/** Display values whose box flows in a line, so its text belongs to the lines around it. */
function isInlineFlow(display: string): boolean {
  return display === 'inline' || display === 'contents'
}

/** The point boxes are measured from. */
type LayoutOrigin = Pick<DOMRectReadOnly, 'left' | 'top'>

function toRect(rect: DOMRectReadOnly, origin: LayoutOrigin): Rect {
  return {
    x: rect.left - origin.left,
    y: rect.top - origin.top,
    width: rect.width,
    height: rect.height
  }
}

function hasArea(rect: DOMRectReadOnly): boolean {
  return rect.width > 0 && rect.height > 0
}

/** The text nodes an element lays out in its own lines: its own, and its inline descendants'. */
function lineTextNodes(element: Element, view: DocumentView): Text[] {
  const texts: Text[] = []
  for (const child of Array.from(element.childNodes)) {
    if (child instanceof view.Text) {
      if (child.data.trim().length > 0) texts.push(child)
    } else if (child instanceof view.Element) {
      if (isInlineFlow(view.getComputedStyle(child).display)) {
        appendAll(texts, lineTextNodes(child, view))
      }
    }
  }
  return texts
}

/** A run of text on one line: its inline box, and where its baseline is. */
interface Run {
  box: Rect
  baseline: number
}

/** Runs on one line overlap vertically by more than half, so they group into lines. */
function groupIntoLines<T extends Run>(runs: readonly T[]): T[][] {
  const lines: T[][] = []
  for (const run of [...runs].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
    const line = lines.find((group) => {
      const span = computeBounds(group.map((member) => member.box))
      const overlap =
        Math.min(span.y + span.height, run.box.y + run.box.height) - Math.max(span.y, run.box.y)
      return overlap > Math.min(span.height, run.box.height) / 2
    })
    if (line) line.push(run)
    else lines.push([run])
  }
  return lines
}

/** The properties that decide where a run's glyphs sit in its line box, and how tall that is. */
const LINE_FONT_PROPERTIES = [
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-stretch',
  'line-height'
] as const

/** A line box set in one font and line height, relative to its top. */
interface LineMetrics {
  /** Where the glyphs start, which is where a range reports them: half the leading, rounded. */
  glyphs: number
  baseline: number
  height: number
}

interface LineMeasure {
  /** The line box of text set in an element's font, by its element and a sample of the text. */
  metrics: (element: Element, sample: string) => LineMetrics
  remove: () => void
}

/**
 * Measures line boxes on one line set in each font and line height, so they round as the browser
 * rounds the leading, and remembers them per font. The line is laid out in a shadow root of its
 * own, which the page's stylesheets do not reach, with only its font set.
 */
function lineMeasure(host: Element, view: DocumentView): LineMeasure {
  const document = host.ownerDocument
  const probe = document.createElement('openpencil-line-probe')
  probe.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;visibility:hidden'
  const root = probe.attachShadow({ mode: 'open' })
  host.append(probe)
  const known = new Map<string, LineMetrics>()
  const metrics = (element: Element, sample: string): LineMetrics => {
    const style = view.getComputedStyle(element)
    const font = LINE_FONT_PROPERTIES.map((property) => style.getPropertyValue(property))
    const key = [...font, sample].join('|')
    const remembered = known.get(key)
    if (remembered) return remembered
    const line = document.createElement('div')
    line.style.cssText = 'all:initial;display:block;white-space:pre'
    for (const [index, property] of LINE_FONT_PROPERTIES.entries()) {
      line.style.setProperty(property, font[index])
    }
    const text = document.createTextNode(sample)
    // An empty inline-block sits with its bottom on the baseline.
    const baseline = document.createElement('span')
    baseline.style.cssText = 'all:initial;display:inline-block;width:0;height:0'
    line.append(text, baseline)
    root.append(line)
    const range = document.createRange()
    range.selectNodeContents(text)
    const top = line.getBoundingClientRect().top
    const glyphs = range.getBoundingClientRect().top - top
    const baselineY = baseline.getBoundingClientRect().bottom - top
    // The marker can make a line shorter than its font taller, so it goes before the height.
    baseline.remove()
    const measured = { glyphs, baseline: baselineY, height: line.getBoundingClientRect().height }
    line.remove()
    known.set(key, measured)
    return measured
  }
  return { metrics, remove: () => probe.remove() }
}

/**
 * The characters a run's line box is measured with: a Latin letter, or the run's first character
 * where that is not ASCII, since a fallback font sets it with metrics of its own.
 */
function sampleOf(text: string): string {
  const first = text.trim().charAt(0)
  return first && first.charCodeAt(0) > 0x7f ? first : 'x'
}

/** The inline boxes a text node's glyphs sit in, innermost first, up to its block. */
function inlineAncestors(text: Text, block: Element, view: DocumentView): Element[] {
  const chain: Element[] = []
  for (let element = text.parentElement; element && element !== block;) {
    // `display: contents` makes no box of its own.
    if (view.getComputedStyle(element).display === 'inline') chain.push(element)
    element = element.parentElement
  }
  return chain
}

/**
 * How far an inline box's `vertical-align` raises its baseline above its parent's, or `null` for
 * a keyword other than `baseline`, which places it by metrics the browser does not expose.
 */
function baselineShift(element: Element, view: DocumentView, measure: LineMeasure): number | null {
  const align = view.getComputedStyle(element).verticalAlign
  if (align === 'baseline') return 0
  const length = dimension(align)
  if (!length) return null
  if (length.unit === '%') return (length.number / 100) * measure.metrics(element, 'x').height
  // A computed length is in pixels.
  return length.number
}

/** The inline box an element's fragment on one line is set in, by the element's line height. */
function inlineBox(fragment: Rect, font: LineMetrics): Run {
  const top = fragment.y - font.glyphs
  return { box: { ...fragment, y: top, height: font.height }, baseline: top + font.baseline }
}

/** A fragment's border box without its padding and borders, which do not take room in a line. */
function contentRect(fragment: Rect, style: CSSStyleDeclaration): Rect {
  const px = (value: string) => parseCSSNumber(value) ?? 0
  const top = px(style.paddingTop) + px(style.borderTopWidth)
  const bottom = px(style.paddingBottom) + px(style.borderBottomWidth)
  return { ...fragment, y: fragment.y + top, height: fragment.height - top - bottom }
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** A run of text on one line, with the inline boxes around it and the baseline of its block. */
interface LineRun extends Run {
  /** The block's baseline on the run's line, or `null` when the run's alignment hides it. */
  blockBaseline: number | null
}

/**
 * The line boxes of the text an element lays out. Each is around the inline boxes on it: each
 * run's, and those of the inline elements around it, which can be taller. It is at least the
 * element's own line box, its strut, set on the element's baseline, as CSS sets a line no shorter
 * than the block's line height however small its runs' are. A run raised or lowered by a keyword
 * other than `baseline` leaves where that baseline is unknown, so its own baseline stands in.
 */
function lineRects(
  element: Element,
  origin: LayoutOrigin,
  view: DocumentView,
  measure: LineMeasure
): Rect[] {
  const document = element.ownerDocument
  const fragments = new Map<Element, Rect[]>()
  const fragmentsOf = (inline: Element) => {
    let known = fragments.get(inline)
    if (!known) {
      const style = view.getComputedStyle(inline)
      known = Array.from(inline.getClientRects())
        .filter(hasArea)
        .map((rect) => contentRect(toRect(rect, origin), style))
      fragments.set(inline, known)
    }
    return known
  }
  const runs = lineTextNodes(element, view).flatMap((text): LineRun[] => {
    const range = document.createRange()
    range.selectNodeContents(text)
    const glyphs = Array.from(range.getClientRects()).filter(hasArea)
    if (glyphs.length === 0 || !text.parentElement) return []
    const sample = sampleOf(text.data)
    const font = measure.metrics(text.parentElement, sample)
    const ancestors = inlineAncestors(text, element, view)
    const shifts = ancestors.map((inline) => baselineShift(inline, view, measure))
    const shift = shifts.some((s) => s === null) ? null : sum(shifts.map((s) => s ?? 0))
    return glyphs.map((rect) => {
      const glyphBox = toRect(rect, origin)
      const own = inlineBox(glyphBox, font)
      const boxes = ancestors.flatMap((inline) =>
        fragmentsOf(inline)
          .filter((fragment) => intersects(fragment, glyphBox))
          .map((fragment) => inlineBox(fragment, measure.metrics(inline, sample)).box)
      )
      return {
        box: computeBounds([own.box, ...boxes]),
        baseline: own.baseline,
        blockBaseline: shift === null ? null : own.baseline + shift
      }
    })
  })
  if (runs.length === 0) return []
  const strut = measure.metrics(element, 'x')
  return groupIntoLines(runs).map((line) => {
    const span = computeBounds(line.map((run) => run.box))
    const baseline =
      line.find((run) => run.blockBaseline !== null)?.blockBaseline ?? line[0].baseline
    const strutBox = { x: span.x, y: baseline - strut.baseline, width: 0, height: strut.height }
    return computeBounds([span, strutBox])
  })
}

function measureElement(
  element: Element,
  origin: LayoutOrigin,
  view: DocumentView,
  measure: LineMeasure
): DesignLayout {
  const layout: DesignLayout = { box: toRect(element.getBoundingClientRect(), origin) }
  if (isInlineFlow(view.getComputedStyle(element).display)) {
    const fragments = Array.from(element.getClientRects()).filter(hasArea)
    if (fragments.length > 0) layout.fragments = fragments.map((rect) => toRect(rect, origin))
    return layout
  }
  const lines = lineRects(element, origin, view, measure)
  if (lines.length > 0) layout.lines = lines
  return layout
}

/** White space that keeps spaces, so they take room as words do (`white-space-collapse`). */
const SPACE_KEEPING = new Set(['preserve', 'break-spaces', 'preserve-spaces', 'pre', 'pre-wrap'])

/** Whether text in `style` keeps its spaces, at the ends of its lines too. */
function keepsSpaces(style: CSSStyleDeclaration): boolean {
  const collapse = style.getPropertyValue('white-space-collapse') || style.whiteSpace
  return SPACE_KEEPING.has(collapse.trim())
}

/** A text node's words on each line they are on, and where in its text each line's first word starts. */
interface TextLines {
  lines: Rect[]
  starts: number[]
}

/**
 * The boxes of a text node's words, one on each line they are on, without the spaces at their
 * ends unless the text keeps its spaces: each line's glyphs in the line box of the text's font, as `lineRects` boxes a run. Each
 * line starts at the first character the browser draws on it, found by halving, as the lines
 * only move down along the text.
 */
function textLines(
  text: Text,
  origin: LayoutOrigin,
  view: DocumentView,
  measure: LineMeasure
): TextLines {
  const parent = text.parentElement
  const keeps = parent !== null && keepsSpaces(view.getComputedStyle(parent))
  const edges = keeps ? { start: 0, end: 0 } : collapsibleEdges(text.data)
  const start = edges.start
  const end = text.data.length - edges.end
  if (end <= start || !parent) return { lines: [], starts: [] }
  const range = text.ownerDocument.createRange()
  range.setStart(text, start)
  range.setEnd(text, end)
  const font = measure.metrics(parent, sampleOf(text.data))
  const runs = Array.from(range.getClientRects())
    .filter(hasArea)
    .map((rect) => inlineBox(toRect(rect, origin), font))
  const lines = groupIntoLines(runs).map((line) => computeBounds(line.map((run) => run.box)))
  // The line each character is drawn on, which only grows along the text: every one where spaces
  // are kept, else those that are not white space CSS collapses.
  const characters = Array.from(
    text.data.matchAll(keeps ? /./gsu : /[^ \t\n\r\f]/gu),
    (match) => match.index
  )
  const lineOf = (offset: number) => {
    range.setStart(text, offset)
    range.setEnd(text, offset + 1)
    const glyph = range.getBoundingClientRect()
    const middle = glyph.top - origin.top + glyph.height / 2
    return lines.findIndex((box) => middle >= box.y && middle <= box.y + box.height)
  }
  const starts = lines.map((_, line) => {
    if (line === 0) return start
    let low = 0
    let high = characters.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (lineOf(characters[middle]) >= line) high = middle
      else low = middle + 1
    }
    return characters.at(low) ?? start
  })
  return { lines, starts }
}

/**
 * Gives each run of text an element holds the boxes its words were laid out in, pairing the
 * element's text with the DOM's text nodes in order and by their text.
 */
function measureTexts(
  designElement: DesignElement,
  domElement: Element,
  origin: LayoutOrigin,
  view: DocumentView,
  measure: LineMeasure
): void {
  const queue = Array.from(domElement.childNodes).filter((node) => node instanceof view.Text)
  for (const child of designElement.children) {
    if (child.type !== 'text') continue
    const text = queue.find((each) => each.data === child.text)
    if (!text) continue
    queue.splice(0, queue.indexOf(text) + 1)
    const { lines, starts } = textLines(text, origin, view, measure)
    if (lines.length === 0) continue
    child.lines = lines
    child.lineStarts = starts
  }
}

/**
 * The fixed box that places `element` against the viewport, itself or one it is in, rather than
 * in the flow of `origin`, which holds it; nothing for an element in that flow. Transforms, which
 * would make a fixed box's ancestor hold it instead, are off while boxes are read.
 */
function viewportHolder(
  element: Element,
  origin: Element,
  view: DocumentView,
  known: Map<Element, Element | undefined>
): Element | undefined {
  if (element === origin) return undefined
  if (known.has(element)) return known.get(element)
  const fixed =
    view.getComputedStyle(element).position === 'fixed' && !heldWithin(element, origin, view)
  const parent = element.parentElement
  const inherited = parent ? viewportHolder(parent, origin, view, known) : undefined
  const holder = fixed ? element : inherited
  known.set(element, holder)
  return holder
}

/** How far the measured element moves to show which fixed boxes move with it. */
const FLOW_PROBE_PX = 8

/** The axes along which a fixed box keeps its place in the flow, having no inset there. */
interface FlowAxes {
  across: boolean
  down: boolean
}

/**
 * Along which axes each of `holders` follows `origin` rather than the viewport. A fixed box with
 * no inset on an axis stays where the flow would put it, and its computed insets do not say so:
 * they resolve to lengths either way. So `origin` moves, and what moved with it is in its flow.
 */
function flowAxes(
  holders: ReadonlySet<Element>,
  origin: Element,
  view: DocumentView
): Map<Element, FlowAxes> {
  const axes = new Map<Element, FlowAxes>()
  if (holders.size === 0 || !(origin instanceof view.HTMLElement)) return axes
  const before = new Map(Array.from(holders, (each) => [each, each.getBoundingClientRect()]))
  const computed = view.getComputedStyle(origin)
  const from = {
    left: Number.parseFloat(computed.left) || 0,
    top: Number.parseFloat(computed.top) || 0
  }
  const { style } = origin
  const inline = PROBED_PROPERTIES.map((property) => ({
    property,
    value: style.getPropertyValue(property),
    priority: style.getPropertyPriority(property)
  }))
  // Important, so a rule of the page's that is important too does not hold the element still.
  if (computed.position === 'static') style.setProperty('position', 'relative', 'important')
  style.setProperty('left', `${from.left + FLOW_PROBE_PX}px`, 'important')
  style.setProperty('top', `${from.top + FLOW_PROBE_PX}px`, 'important')
  try {
    for (const [holder, rect] of before) {
      const moved = holder.getBoundingClientRect()
      axes.set(holder, { across: moved.left !== rect.left, down: moved.top !== rect.top })
    }
  } finally {
    for (const { property, value, priority } of inline) {
      if (value === '') style.removeProperty(property)
      else style.setProperty(property, value, priority)
    }
  }
  return axes
}

/** The inline properties `flowAxes` sets to move an element, and puts back as they were. */
const PROBED_PROPERTIES = ['position', 'left', 'top'] as const

/** The `contain` keywords under which an element holds its fixed boxes itself. */
const CONTAINS_FIXED_BOXES: ReadonlySet<string> = new Set(['layout', 'paint', 'strict', 'content'])

/** The properties whose `will-change` makes an element hold its fixed boxes itself. */
const WILL_HOLD_FIXED_BOXES: ReadonlySet<string> = new Set([
  'transform',
  'perspective',
  'filter',
  'backdrop-filter'
])

/** Whether a computed value names something, rather than being empty or `none`. */
const isSet = (value: string): boolean => value !== '' && value !== 'none'

/**
 * Whether an element between `element` and `origin`, `origin` included, holds fixed boxes in
 * place of the viewport: one with a filter, a perspective, or containment of its layout or paint.
 */
function heldWithin(element: Element, origin: Element, view: DocumentView): boolean {
  for (let holder = element.parentElement; holder; holder = holder.parentElement) {
    const style = view.getComputedStyle(holder)
    if (
      [style.filter, style.perspective, style.backdropFilter].some(isSet) ||
      style.contain.split(/\s+/).some((keyword) => CONTAINS_FIXED_BOXES.has(keyword)) ||
      style.willChange.split(',').some((name) => WILL_HOLD_FIXED_BOXES.has(name.trim()))
    ) {
      return true
    }
    if (holder === origin) return false
  }
  return false
}

/**
 * Records where each element and the text it holds are laid out, relative to `origin`'s top-left. `styleRoot` receives
 * the stylesheet that switches transforms off while the boxes are read. `viewportOrigin` is the
 * element `origin` is a copy of, laid out elsewhere in the same page: a box placed against the
 * viewport is where it is for both, so it is measured from the original's top-left, as it shows
 * beside the rest of the original.
 */
export function recordLayout(
  pairs: readonly [DesignElement, Element][],
  origin: Element,
  styleRoot: Node & ParentNode,
  viewportOrigin: Element = origin
): void {
  const document = origin.ownerDocument
  const view = document.defaultView
  if (!view) throw new TypeError('Browser CSS runtime requires a window to read layout')
  const untransformed = document.createElement('style')
  untransformed.textContent = UNTRANSFORMED_CSS
  origin.setAttribute(MEASURING_ATTRIBUTE, '')
  styleRoot.append(untransformed)
  const measure = lineMeasure(origin, view)
  try {
    const known = new Map<Element, Element | undefined>()
    const holders = new Map<Element, Element | undefined>()
    if (viewportOrigin !== origin) {
      for (const [, domElement] of pairs) {
        holders.set(domElement, viewportHolder(domElement, origin, view, known))
      }
    }
    const axes = flowAxes(new Set(compact(Array.from(holders.values()))), origin, view)
    const originRect = origin.getBoundingClientRect()
    const viewportRect = viewportOrigin.getBoundingClientRect()
    for (const [designElement, domElement] of pairs) {
      const holder = holders.get(domElement)
      const flows = holder ? axes.get(holder) : undefined
      const from = holder
        ? {
            left: flows?.across ? originRect.left : viewportRect.left,
            top: flows?.down ? originRect.top : viewportRect.top
          }
        : originRect
      designElement.layout = measureElement(domElement, from, view, measure)
      measureTexts(designElement, domElement, from, view, measure)
    }
  } finally {
    measure.remove()
    untransformed.remove()
    origin.removeAttribute(MEASURING_ATTRIBUTE)
  }
}
