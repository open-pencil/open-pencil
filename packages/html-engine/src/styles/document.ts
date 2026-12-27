import type {
  CSSComputeOptions,
  DesignDocument,
  DesignElement,
  DesignLayout,
  DesignStyleDeclaration,
  DesignViewport
} from '@open-pencil/dom-css'
import { serializeHTML } from '@open-pencil/dom-css/export'
import { parseCSSColor } from '@open-pencil/scene-graph/css'
import { computeBounds } from '@open-pencil/scene-graph/geometry'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { insertAll, maxOf, minOf } from '@open-pencil/std/arrays'

import type { HTMLEngine, HTMLEngineLayout } from '../engine'
import type { HTMLEngineCapture, HTMLEngineLine, HTMLEngineNode } from '../schema'

/** The viewport a document is laid out in when the caller names none, as HTML import uses. */
export const DEFAULT_VIEWPORT: DesignViewport = { width: 1440, height: 900 }

type Box = HTMLEngineCapture['nodes'][number]['box']

function rect(box: NonNullable<Box>): Rect {
  const [x, y, width, height] = box
  return { x, y, width, height }
}

function hasArea(box: NonNullable<Box>): boolean {
  return box[2] > 0 && box[3] > 0
}

/** Children of each captured node that are elements, by the node's index; generated content left out. */
function elementChildren(capture: HTMLEngineCapture): Map<number, number[]> {
  const children = new Map<number, number[]>()
  for (const [index, node] of capture.nodes.entries()) {
    if (node.parent === undefined || node.tag === undefined || node.tag.startsWith('::')) continue
    const siblings = children.get(node.parent) ?? []
    siblings.push(index)
    children.set(node.parent, siblings)
  }
  return children
}

/**
 * Elements the HTML parser inserts around others where the markup leaves them out, such as the
 * `tbody` around a table's rows; a serialized document need not hold them.
 */
/** Elements the HTML parser inserts around others: a table's rows, and a `col` written outside a `colgroup`. */
const IMPLIED_WRAPPERS = new Set(['tbody', 'colgroup'])

/**
 * Each element of the document with the captured element it was laid out as: matched in order
 * and by tag, looking through wrappers the parser inserted. A mismatch ends the matching among
 * those siblings, so it never pairs an element with another's box.
 */
function pairElements(
  document: DesignDocument,
  capture: HTMLEngineCapture
): [DesignElement, HTMLEngineNode][] {
  const children = elementChildren(capture)
  const body = capture.nodes.findIndex((node) => node.tag === 'body')
  const pairs: [DesignElement, HTMLEngineNode][] = []
  const pair = (elements: readonly DesignElement[], parent: number, shaderFrame = false) => {
    const queue = [...(children.get(parent) ?? [])]
    // The serializer writes a shader's still frame as an image ahead of its layer's children.
    const first = queue.at(0)
    if (shaderFrame && first !== undefined && capture.nodes[first].tag === 'img') queue.shift()
    for (const element of elements) {
      let node = queue.shift()
      // The HTML parser keeps SVG's mixed-case names, such as `linearGradient`; the document may not.
      while (node !== undefined && !sameTag(capture.nodes[node].tag, element.tagName)) {
        const tag = capture.nodes[node].tag
        if (tag === undefined || !IMPLIED_WRAPPERS.has(tag)) return
        insertAll(queue, 0, children.get(node) ?? [])
        node = queue.shift()
      }
      if (node === undefined) return
      pairs.push([element, capture.nodes[node]])
      pair(designElements(element.children), node, element.shader?.frame !== undefined)
    }
  }
  if (body !== -1) pair(designElements(document.children), body)
  return pairs
}

function sameTag(captured: string | undefined, tagName: string): boolean {
  return captured?.toLowerCase() === tagName.toLowerCase()
}

function designElements(nodes: DesignDocument['children']): DesignElement[] {
  return nodes.filter((node): node is DesignElement => node.type === 'element')
}

/** Shorthands a browser runtime reports, `overflow` and `gap`, built from their captured longhands. */
function withShorthands(style: DesignStyleDeclaration): DesignStyleDeclaration {
  // Captures leave initial values out.
  const value = (property: string, initial: string) =>
    Object.hasOwn(style, property) ? style[property] : initial
  const pair = (first: string, second: string) => (first === second ? first : `${first} ${second}`)
  const shorthands: DesignStyleDeclaration = {}
  if (Object.hasOwn(style, 'overflow-x') || Object.hasOwn(style, 'overflow-y')) {
    shorthands.overflow = pair(value('overflow-x', 'visible'), value('overflow-y', 'visible'))
  }
  if (Object.hasOwn(style, 'row-gap') || Object.hasOwn(style, 'column-gap')) {
    shorthands.gap = pair(value('row-gap', 'normal'), value('column-gap', 'normal'))
  }
  return { ...style, ...shorthands }
}

/** White space values that keep spaces, so a line of them takes room as a line of words does. */
const PRESERVED_WHITE_SPACE = new Set(['pre', 'pre-wrap', 'break-spaces'])

/**
 * A line as a browser's text rects make it: across its words, leaving out inline boxes, and
 * nothing for a line without text. Where white space is kept, a line of spaces counts too.
 */
function textLine(line: HTMLEngineLine, keepsSpaces: boolean): Rect | null {
  const texts = line.runs.filter((run) => 'text' in run && run.text.length > 0)
  const words = keepsSpaces ? texts : texts.filter((run) => 'text' in run && run.text.trim() !== '')
  if (words.length === 0) return null
  const left = minOf(words.map((run) => run.x))
  const right = maxOf(words.map((run) => run.x + run.width))
  return { x: left, y: line.y, width: right - left, height: line.height }
}

function layoutOf(node: HTMLEngineNode): DesignLayout | undefined {
  if (!node.box) return undefined
  const layout: DesignLayout = { box: rect(node.box) }
  const fragments = node.fragments?.filter(hasArea)
  if (fragments && fragments.length > 0) {
    layout.fragments = fragments.map(rect)
    // An inline element's box is the one around its fragments, as getBoundingClientRect gives.
    layout.box = computeBounds(layout.fragments)
    return layout
  }
  const whiteSpace = node.style?.['white-space']
  const keepsSpaces = whiteSpace !== undefined && PRESERVED_WHITE_SPACE.has(whiteSpace)
  const lines = (node.lines ?? [])
    .map((line) => textLine(line, keepsSpaces))
    .filter((line) => line !== null)
  if (lines.length > 0) layout.lines = lines
  return layout
}

export function documentHTML(body: string, cssText: string): string {
  // `</style` would end the stylesheet early.
  const css = cssText.replaceAll(/<\/(style)/gi, '<\\/$1')
  return `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`
}

/**
 * A CSS runtime that styles and lays documents out with the HTML engine, as a browser would,
 * without one: computed styles and, when asked, the boxes, inline fragments, and text lines a
 * browser runtime records, before transforms. Documents are parsed and serialized by dom-css.
 */
/** The `::before` and `::after` nodes of each captured element, by the element's index. */
function generatedChildren(capture: HTMLEngineCapture): Map<number, number[]> {
  const generated = new Map<number, number[]>()
  for (const [index, node] of capture.nodes.entries()) {
    if (node.parent === undefined || !node.tag?.startsWith('::')) continue
    generated.set(node.parent, [...(generated.get(node.parent) ?? []), index])
  }
  return generated
}

/** The text a captured node holds directly, as a pseudo-element's generated content. */
/** Each captured node's own text, its text children's joined in order, by the node's index. */
function ownTexts(capture: HTMLEngineCapture): Map<number, string> {
  const texts = new Map<number, string>()
  for (const node of capture.nodes) {
    if (node.text === undefined || node.parent === undefined) continue
    texts.set(node.parent, (texts.get(node.parent) ?? '') + node.text)
  }
  return texts
}

/** The text nodes of each captured element, in order, by the element's index. */
function textChildren(capture: HTMLEngineCapture): Map<number, HTMLEngineNode[]> {
  const texts = new Map<number, HTMLEngineNode[]>()
  for (const node of capture.nodes) {
    if (node.text === undefined || node.parent === undefined) continue
    texts.set(node.parent, [...(texts.get(node.parent) ?? []), node])
  }
  return texts
}

/**
 * Gives each run of text an element holds the boxes its words were laid out in, pairing the
 * element's text with the captured text nodes in order and by their text, which the parser
 * keeps as written.
 */
function placeTexts(
  capture: HTMLEngineCapture,
  pairs: readonly [DesignElement, HTMLEngineNode][]
): void {
  const indexes = new Map(capture.nodes.map((node, index) => [node, index]))
  const texts = textChildren(capture)
  for (const [element, node] of pairs) {
    const index = indexes.get(node)
    const queue = [...((index === undefined ? undefined : texts.get(index)) ?? [])]
    for (const child of element.children) {
      if (child.type !== 'text') continue
      const captured = queue.find((each) => each.text === child.text)
      if (!captured) continue
      queue.splice(0, queue.indexOf(captured) + 1)
      const lines = captured.rects?.filter(([, , width, height]) => width > 0 && height > 0)
      if (!lines || lines.length === 0) continue
      child.lines = lines.map(([x, y, width, height]) => ({ x, y, width, height }))
      child.lineStarts = lines.map(([, , , , start]) => start)
    }
  }
}

/** A captured node's computed styles, every property's value filled in. */
function capturedStyle(capture: HTMLEngineCapture, node: HTMLEngineNode): DesignStyleDeclaration {
  return withShorthands({ ...capture.initial, ...node.style, ...node.computed })
}

/** What a node is in each further mode the layout captured, by its engine id. */
class ModeCaptures {
  readonly #captures: readonly HTMLEngineCapture[]
  readonly #nodes: Map<number, HTMLEngineNode>[]

  constructor(captures: readonly HTMLEngineCapture[]) {
    this.#captures = captures
    this.#nodes = captures.map((capture) => new Map(capture.nodes.map((node) => [node.id, node])))
  }

  /** Writes the node's styles in each mode on its element, or clears them without modes. */
  apply(element: DesignElement, node: HTMLEngineNode): void {
    if (this.#captures.length === 0) {
      delete element.modes
      return
    }
    element.modes = this.#nodes.map((nodes, index) => {
      const same = nodes.get(node.id)
      return same
        ? { computedStyle: capturedStyle(this.#captures[index], same), references: same.references }
        : {}
    })
  }
}

/**
 * Shows each element's `::before` and `::after` as elements of their own, first and last among its
 * children, with the style, box, and text the engine generated for them, so they are imported as
 * any element is. Returns the elements it made.
 */
function showGeneratedContent(
  capture: HTMLEngineCapture,
  pairs: readonly [DesignElement, HTMLEngineNode][],
  layout: boolean,
  modes: ModeCaptures
): DesignElement[] {
  const made: DesignElement[] = []
  const indexes = new Map(capture.nodes.map((node, index) => [node, index]))
  const generated = generatedChildren(capture)
  const texts = ownTexts(capture)
  for (const [element, node] of pairs) {
    const index = indexes.get(node)
    for (const pseudo of (index === undefined ? undefined : generated.get(index)) ?? []) {
      const captured = capture.nodes[pseudo]
      const text = texts.get(pseudo) ?? ''
      const child: DesignElement = {
        type: 'element',
        tagName: captured.tag ?? '::before',
        attrs: {},
        children: text ? [{ type: 'text', text }] : [],
        computedStyle: capturedStyle(capture, captured)
      }
      if (layout) child.layout = layoutOf(captured)
      if (captured.references) child.references = captured.references
      modes.apply(child, captured)
      // A field's value is its text: a textarea's own text is what it started with.
      if (captured.tag === '::value') {
        element.children = element.children.filter((each) => each.type !== 'text')
      }
      if (captured.tag === '::after') element.children.push(child)
      else element.children.unshift(child)
      made.push(child)
    }
  }
  return made
}

/**
 * The color the page's canvas is painted, as CSS takes it: the root element's background, or the
 * body's when the root has none.
 */
function canvasBackground(capture: HTMLEngineCapture): string | undefined {
  return canvasNode(capture)?.style?.['background-color']
}

/** The root element, or the body when the root has no background, whose background CSS paints. */
function canvasNode(capture: HTMLEngineCapture): HTMLEngineNode | undefined {
  const painting = (tag: string) => {
    const node = capture.nodes.find((candidate) => candidate.tag === tag)
    const color = node?.style?.['background-color']
    return color && parseCSSColor(color) ? node : undefined
  }
  return painting('html') ?? painting('body')
}

/**
 * The element whose background is the page's canvas, with its styles in every mode, each mode
 * picking its own as CSS does: the root's where it paints one, otherwise the body's. A mode where
 * neither paints takes the root's transparent background. None when no mode paints the canvas.
 */
function canvasElement(capture: HTMLEngineLayout): DesignElement | undefined {
  const captures = [capture, ...capture.modes]
  if (!captures.some((each) => canvasNode(each))) return undefined
  const [base, ...modes] = captures.map((each) => {
    const node = canvasNode(each) ?? each.nodes.find((candidate) => candidate.tag === 'html')
    return node && { computedStyle: capturedStyle(each, node), references: node.references }
  })
  const element: DesignElement = {
    type: 'element',
    tagName: 'html',
    attrs: {},
    children: [],
    computedStyle: base?.computedStyle
  }
  if (base?.references) element.references = base.references
  if (modes.length > 0) element.modes = modes.map((mode) => mode ?? {})
  return element
}

/**
 * `document` with what the engine captured: each element's computed style, and its layout,
 * references, and per-mode styles when asked for, with the content the page generates and the
 * canvas it is drawn on.
 */
export function styledDocument(
  document: DesignDocument,
  capture: HTMLEngineLayout,
  compute: CSSComputeOptions
): {
  styled: DesignDocument
  pairs: [DesignElement, HTMLEngineNode][]
  generated: DesignElement[]
} {
  const modes = new ModeCaptures(capture.modes)
  const styled = structuredClone(document)
  const pairs = pairElements(styled, capture)
  for (const [element, node] of pairs) {
    // Every captured property's computed value, so none falls back to a stale inline one, with
    // sizes and line heights as the page set them rather than as layout resolved them, so the
    // importer tells a size the page fixed from one that fills or hugs and keeps a line height
    // that scales with the font; the boxes layout gave stay in `layout`.
    element.computedStyle = capturedStyle(capture, node)
    if (compute.layout) element.layout = layoutOf(node)
    element.references = node.references
    modes.apply(element, node)
  }
  if (compute.layout) placeTexts(capture, pairs)
  const generated = showGeneratedContent(capture, pairs, compute.layout === true, modes)
  styled.background = canvasBackground(capture)
  styled.canvas = canvasElement(capture)
  styled.customProperties = capture.variables
  if (capture.modes.length > 0) {
    styled.modes = capture.modes.map((other) => ({ customProperties: other.variables }))
  } else {
    delete styled.modes
  }
  return { styled, pairs, generated }
}

/**
 * `document` styled by `cssText` and the `<style>` elements in it, at once: as a runtime's
 * `computeStyles`, but fetching nothing, so a stylesheet's `@import`, a font, or a picture it
 * asks for is left out, and images keep no pictures. `engine` must be one no other layout uses
 * meanwhile (`createHTMLEngine`).
 */
export function computeStylesSync(
  engine: HTMLEngine,
  document: DesignDocument,
  cssText = '',
  compute: CSSComputeOptions = {}
): DesignDocument {
  const capture = engine.layoutSync(documentHTML(serializeHTML(document), cssText), {
    rootAttributes: compute.rootAttributes,
    viewport: compute.viewport ?? DEFAULT_VIEWPORT,
    references: compute.references,
    modes: compute.modes
  })
  return styledDocument(document, capture, compute).styled
}
