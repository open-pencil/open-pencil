import { DOMImplementation, type Document as XMLDocument, type Element } from '@xmldom/xmldom'
import { compact } from 'es-toolkit'
import { find, normalize, svg } from 'property-information'

import { parseCSSURLReferences, parseFragmentReference } from '@open-pencil/scene-graph/css'
import { parseSVGViewBoxValue } from '@open-pencil/scene-graph/parse-path'
import type { Size } from '@open-pencil/scene-graph/primitives'

import { parseSVGFragment } from '#core/io/formats/svg/document'
import { parseSVGGradients, type SVGGradients } from '#core/vector/vectorize/svg/gradients'
import { resolveSVGViewportMapping } from '#core/vector/vectorize/svg/transform'

import { coordinate, lengthAttribute, outermostViewport } from './svg/lengths'
import { maskContentPresentation, maskReference, maskRegion, maskType } from './svg/masks'
import {
  combinedTransform,
  DEFAULT_PRESENTATION,
  inlineStyles,
  isElement,
  normalizeSVGPaint,
  opacityValue,
  presentationFor,
  presentationVisible
} from './svg/presentation'
import { elementLayer, isPastReferenceLimit, type Scope, type Traversal } from './svg/scope'
import { SHAPE_NAMES, shapeToD } from './svg/shapes'
import { textInfo } from './svg/text'
import type {
  IconPathInfo,
  SVGClipPathRegion,
  SVGElementLayer,
  SVGMaskInfo,
  SVGTextInfo
} from './types'

interface SVGElementInput {
  type: string
  props: Readonly<Record<string, unknown>>
  children: readonly (SVGElementInput | string)[]
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

const NON_RENDERED_CONTAINERS = new Set(['defs', 'clipPath', 'mask', 'symbol'])

function appendShapePath(
  tagName: string,
  element: Element,
  scope: Scope,
  layer: SVGElementLayer,
  result: IconPathInfo[]
): void {
  const pathData =
    tagName === 'path' ? element.getAttribute('d') : shapeToD(tagName, element, scope.viewport)
  if (!pathData) return
  const { presentation } = scope
  const strokeWidth = Number.parseFloat(presentation.strokeWidth)
  result.push({
    d: pathData,
    fill: normalizeSVGPaint(presentation.fill, presentation.color),
    stroke: normalizeSVGPaint(presentation.stroke, presentation.color),
    strokeWidth: Number.isFinite(strokeWidth) ? strokeWidth : 1,
    strokeCap: presentation.strokeCap,
    strokeJoin: presentation.strokeJoin,
    fillRule: presentation.fillRule === 'evenodd' ? 'EVENODD' : 'NONZERO',
    fillOpacity: opacityValue(presentation.fillOpacity),
    strokeOpacity: opacityValue(presentation.strokeOpacity),
    transform: scope.transform,
    clipPaths: scope.clipPaths.length > 0 ? scope.clipPaths : undefined,
    elements: [...scope.elements, layer]
  })
}

/**
 * How a `<use>` draws a `<symbol>` with a viewBox (SVG 2 §5.6): the viewBox fits the `<use>`'s
 * width and height, which percentages take of the viewport, else the whole viewport the
 * outermost `<svg>` sets, centered as the default `preserveAspectRatio` (`xMidYMid meet`)
 * centers it. Other targets draw as they are.
 */
function symbolViewBox(use: Element, target: Element, traversal: Traversal): string {
  if ((target.localName || target.tagName) !== 'symbol') return ''
  const viewBox = parseSVGViewBoxValue(target.getAttribute('viewBox'))
  if (!viewBox) return ''
  const svg = traversal.viewport
  const outer = parseSVGViewBoxValue(svg?.getAttribute('viewBox') ?? null)
  const viewportWidth = outer?.width ?? lengthAttribute(svg, 'width')
  const viewportHeight = outer?.height ?? lengthAttribute(svg, 'height')
  const width = lengthAttribute(use, 'width', viewportWidth ?? undefined) ?? viewportWidth
  const height = lengthAttribute(use, 'height', viewportHeight ?? undefined) ?? viewportHeight
  if (!width || !height) return ''
  const scale = Math.min(width / viewBox.width, height / viewBox.height)
  const dx = (width - viewBox.width * scale) / 2 - viewBox.x * scale
  const dy = (height - viewBox.height * scale) / 2 - viewBox.y * scale
  return `translate(${dx} ${dy}) scale(${scale})`
}

/** Where a nested `<svg>` draws its content, and the viewport its content's percentages refer to. */
interface NestedViewport {
  transform: string | null
  viewport: Partial<Size>
  /** The nested `<svg>`'s viewport, which clips what it draws unless its overflow shows. */
  clip?: SVGClipPathRegion
}

/** Whether an element lets what it draws show past its viewport (`overflow` `visible` or `auto`). */
function showsOverflow(element: Element): boolean {
  const overflow = (inlineStyles(element).get('overflow') ?? element.getAttribute('overflow'))
    ?.trim()
    .toLowerCase()
  return overflow === 'visible' || overflow === 'auto'
}

/**
 * How a nested `<svg>` draws its content (SVG 2 §8.2): moved to its `x` and `y`, and its viewBox
 * fitted to its `width` and `height` as its `preserveAspectRatio` says. A length left out, or a
 * percentage, takes the viewport around it, `enclosing`. Its own viewport is its viewBox, or
 * without one its size. It clips what it draws to its viewport unless its overflow shows.
 */
function nestedSVGViewport(
  parent: string | null,
  element: Element,
  enclosing: Partial<Size>
): NestedViewport {
  const x = lengthAttribute(element, 'x', enclosing.width) ?? 0
  const y = lengthAttribute(element, 'y', enclosing.height) ?? 0
  const width = lengthAttribute(element, 'width', enclosing.width) ?? enclosing.width
  const height = lengthAttribute(element, 'height', enclosing.height) ?? enclosing.height
  const placed = [parent, x !== 0 || y !== 0 ? `translate(${x} ${y})` : '']
  const viewBox = parseSVGViewBoxValue(element.getAttribute('viewBox'))
  if (viewBox && width && height) {
    const fitted = resolveSVGViewportMapping(
      viewBox,
      { width, height },
      { preserveAspectRatio: element.getAttribute('preserveAspectRatio') }
    )
    placed.push(
      `translate(${fitted.offsetX} ${fitted.offsetY}) scale(${fitted.scaleX} ${fitted.scaleY})`,
      `translate(${-viewBox.x} ${-viewBox.y})`
    )
  }
  const clip: SVGClipPathRegion | undefined =
    width && height && !showsOverflow(element)
      ? {
          // The element keeps its own id; its viewport's clip is named apart from it.
          id: 'viewport',
          paths: [
            {
              d: `M${x} ${y}h${width}v${height}h${-width}z`,
              fillRule: 'NONZERO',
              transform: parent,
              visible: true
            }
          ],
          units: 'userSpaceOnUse',
          space: parent,
          visible: true
        }
      : undefined
  return {
    transform: compact(placed).join(' ') || null,
    viewport: viewBox ? { width: viewBox.width, height: viewBox.height } : { width, height },
    clip
  }
}

/**
 * How a `<use>` moves what it draws by its `x` and `y`, which its `clip-path` and `mask` move
 * with; empty for any other element.
 */
function useOffset(element: Element, viewport: Partial<Size>): string {
  if ((element.localName || element.tagName) !== 'use') return ''
  const x = coordinate(element, 'x', viewport.width)
  const y = coordinate(element, 'y', viewport.height)
  return x !== 0 || y !== 0 ? `translate(${x} ${y})` : ''
}

function collectUsePaths(
  element: Element,
  scope: Scope,
  traversal: Traversal,
  result: IconPathInfo[]
): void {
  const href = element.getAttribute('href') ?? element.getAttribute('xlink:href')
  const id = parseFragmentReference(href)
  const target = id ? traversal.elementsById.get(id) : null
  const placed = [
    scope.transform,
    useOffset(element, scope.viewport),
    target ? symbolViewBox(element, target, traversal) : ''
  ]
  const transform = compact(placed).join(' ') || null
  if (target && !scope.useStack.has(target) && !isPastReferenceLimit(traversal)) {
    collectPaths(
      target,
      { ...scope, transform, useStack: new Set([...scope.useStack, target]), referenced: true },
      traversal,
      result
    )
  }
}

function collectClipPath(
  value: string | null,
  parentTransform: string | null,
  scope: Pick<Scope, 'useStack' | 'viewport'>,
  traversal: Traversal
): SVGClipPathRegion | 'hides-all' | null {
  const [id] = parseCSSURLReferences(value ?? undefined)
  const target = id ? traversal.elementsById.get(id) : null
  if (!target || (target.localName || target.tagName) !== 'clipPath') return null
  // A clip that leads back to itself, through its shapes or a mask, clips nothing.
  if (scope.useStack.has(target)) return null
  if (isPastReferenceLimit(traversal)) return 'hides-all'

  const units =
    target.getAttribute('clipPathUnits') === 'objectBoundingBox'
      ? 'objectBoundingBox'
      : 'userSpaceOnUse'
  const paths: IconPathInfo[] = []
  collectPaths(
    target,
    {
      presentation: { ...DEFAULT_PRESENTATION, fill: '#000000' },
      transform: units === 'objectBoundingBox' ? null : parentTransform,
      clipPaths: [],
      elements: [],
      useStack: new Set([...scope.useStack, target]),
      referenced: true,
      viewport: scope.viewport
    },
    // Only a clip's shapes are read; its text is no layer of the artwork around it.
    { ...traversal, texts: [] },
    paths
  )
  // Content cut short by the limit would let through the wrong artwork.
  if (isPastReferenceLimit(traversal)) return 'hides-all'
  return {
    id,
    paths: paths.map((path) => ({
      d: path.d,
      fillRule: path.fillRule,
      transform: path.transform,
      visible: isSVGPathShown(path)
    })),
    units,
    space: parentTransform,
    visible: presentationVisible(presentationFor(target, DEFAULT_PRESENTATION))
  }
}

/**
 * The `<mask>` an element refers to, its content placed under `transform`, the element's own user
 * space; null when it names none, or one that leads back to itself, and `hides-all` for one whose
 * region has no size, or that is past the document's limit of references. The content is read as artwork of its own, with the gradients, groups,
 * clips, and masks it draws with.
 */
function collectMask(
  element: Element,
  transform: string | null,
  scope: Pick<Scope, 'useStack' | 'viewport'>,
  traversal: Traversal
): SVGMaskInfo | 'hides-all' | null {
  const target = maskReference(element, traversal)
  if (!target || scope.useStack.has(target)) return null
  if (isPastReferenceLimit(traversal)) return 'hides-all'
  const region = maskRegion(target, transform, scope.viewport)
  if (region === 'empty') return 'hides-all'
  const contentUnits =
    target.getAttribute('maskContentUnits') === 'objectBoundingBox'
      ? 'objectBoundingBox'
      : 'userSpaceOnUse'
  const paths: IconPathInfo[] = []
  const texts: SVGTextInfo[] = []
  collectPaths(
    target,
    {
      presentation: maskContentPresentation(target),
      transform: contentUnits === 'objectBoundingBox' ? null : transform,
      clipPaths: [],
      elements: [],
      useStack: new Set([...scope.useStack, target]),
      referenced: false,
      viewport: scope.viewport
    },
    { ...traversal, root: target, texts },
    paths
  )
  if (isPastReferenceLimit(traversal)) return 'hides-all'
  return {
    type: maskType(target),
    paths,
    texts,
    contentUnits,
    space: transform,
    region,
    visible: presentationVisible(presentationFor(target, DEFAULT_PRESENTATION))
  }
}

/** Whether an element is the `<mask>` whose content is being read. */
function isMaskRoot(element: Element, traversal: Traversal): boolean {
  return element === traversal.root && (element.localName || element.tagName) === 'mask'
}

/** Whether an element is an `<svg>` inside the artwork's outermost one. */
function isNestedSVG(element: Element, traversal: Traversal): boolean {
  const tagName = element.localName || element.tagName
  return tagName === 'svg' && element !== traversal.viewport && element !== traversal.root
}

/**
 * Where an element draws its content: the outermost `<svg>` as the viewport mapping places it, a
 * nested `<svg>` in a viewport of its own, and any other element by its own transform, in the
 * viewport around it.
 */
function elementPlacement(
  element: Element,
  inherited: Scope,
  traversal: Traversal
): NestedViewport {
  const around = { transform: inherited.transform, viewport: inherited.viewport }
  if (element === traversal.viewport) return around
  const own = combinedTransform(inherited.transform, element)
  if (!isNestedSVG(element, traversal)) return { ...around, transform: own }
  return nestedSVGViewport(own, element, inherited.viewport)
}

/**
 * The mask an element shows through and the clip regions its content is drawn in: those around
 * it, its `clip-path`'s, and a nested `<svg>`'s viewport, inside its `clip-path` when it has one.
 * `clip` is the index of the element's own and `innerClip` the viewport's under it; the array is
 * the inherited one where nothing is added, which clip geometry is cached by. `hidden` is set when
 * the mask or clip lets nothing of the element show.
 */
function elementClipping(
  element: Element,
  inherited: Scope,
  { transform, clip: viewportClip }: NestedViewport,
  traversal: Traversal
) {
  // A `<mask>`'s own `clip-path` and `mask` do nothing, as browsers draw it.
  if (isMaskRoot(element, traversal)) {
    return {
      clipPaths: inherited.clipPaths,
      clip: null,
      innerClip: null,
      mask: null,
      hidden: false
    }
  }
  // A nested `<svg>`'s `clip-path` and `mask` are in the space they are referenced from, its
  // parent's, before its viewport moves its content.
  const nested = isNestedSVG(element, traversal)
  const own = nested ? combinedTransform(inherited.transform, element) : transform
  const clipSpace = compact([own, useOffset(element, inherited.viewport)]).join(' ') || null
  const ownClip = collectClipPath(
    element.getAttribute('clip-path'),
    clipSpace,
    inherited,
    traversal
  )
  const clipPath = ownClip === 'hides-all' ? null : ownClip
  const outerClip = clipPath ?? viewportClip ?? null
  const innerClip = clipPath && viewportClip
  const clipPaths = outerClip
    ? compact([...inherited.clipPaths, outerClip, innerClip])
    : inherited.clipPaths
  const mask = collectMask(element, clipSpace, inherited, traversal)
  const hidden = mask === 'hides-all' || ownClip === 'hides-all'
  return {
    clipPaths,
    clip: outerClip ? inherited.clipPaths.length : null,
    innerClip,
    mask: mask === 'hides-all' ? null : mask,
    hidden
  }
}

function collectPaths(
  element: Element,
  inherited: Scope,
  traversal: Traversal,
  result: IconPathInfo[]
): void {
  const tagName = element.localName || element.tagName
  const isRoot = element === traversal.root
  if (NON_RENDERED_CONTAINERS.has(tagName) && !inherited.referenced && !isRoot) return
  if (inherited.useStack.size > 0) traversal.referenced.count++

  const nested = isNestedSVG(element, traversal)
  const placement = elementPlacement(element, inherited, traversal)
  const { transform, viewport } = placement
  const clipping = elementClipping(element, inherited, placement, traversal)
  const { clipPaths, clip, innerClip, mask } = clipping
  const scope: Scope = {
    ...inherited,
    presentation: presentationFor(element, inherited.presentation),
    transform,
    clipPaths,
    viewport
  }

  if (tagName === 'text') {
    const text = textInfo(element, scope, result.length)
    if (text) {
      const layer = elementLayer(traversal, element, 'shape', scope, clipping)
      traversal.texts.push({ ...text, elements: [...scope.elements, layer] })
    }
    return
  }
  if (SHAPE_NAMES.has(tagName)) {
    appendShapePath(
      tagName,
      element,
      scope,
      elementLayer(traversal, element, 'shape', scope, clipping),
      result
    )
    return
  }
  // A group or a nested `<svg>` is a layer; another container only becomes one to keep its clip,
  // mask, or opacity.
  const layer = elementLayer(traversal, element, 'group', scope, clipping)
  const isLayer =
    tagName === 'g' ||
    nested ||
    clip !== null ||
    mask !== null ||
    clipping.hidden ||
    (layer.opacity !== 1 && !isRoot)
  const viewportLayer = innerClip && {
    key: traversal.nextKey++,
    kind: 'group' as const,
    name: null,
    opacity: 1,
    visible: true,
    clip: clipPaths.length - 1,
    mask: null
  }
  const elements = compact([layer, viewportLayer])
  const childScope = isLayer ? { ...scope, elements: [...scope.elements, ...elements] } : scope
  if (tagName === 'use') {
    collectUsePaths(element, childScope, traversal, result)
    return
  }
  for (const child of Array.from(element.childNodes)) {
    if (isElement(child)) collectPaths(child, childScope, traversal, result)
  }
}

function appendSVGElement(svgDocument: XMLDocument, parent: Element, input: SVGElementInput): void {
  if (!/^[A-Za-z][\w:.-]*$/.test(input.type)) return
  const element = svgDocument.createElementNS(SVG_NAMESPACE, input.type)
  for (const [propName, value] of Object.entries(input.props)) {
    if (typeof value !== 'string' && typeof value !== 'number') continue
    // The attribute behind a prop JSX spells in camelCase, such as `strokeWidth`, as SVG names it.
    // A name an object has of its own, such as `constructor`, is not one the schema can look up.
    const attributeName =
      normalize(propName) in Object.prototype ? propName : find(svg, propName).attribute
    element.setAttribute(attributeName, String(value))
  }
  if (input.type === 'path' && !element.hasAttribute('d') && typeof input.props.body === 'string') {
    element.setAttribute('d', input.props.body)
  }
  for (const child of input.children) {
    if (typeof child !== 'string') appendSVGElement(svgDocument, element, child)
  }
  parent.appendChild(element)
}

/** The shapes and text an SVG draws, in drawing order, and the gradients they paint with. */
export interface SVGContent {
  paths: IconPathInfo[]
  texts: SVGTextInfo[]
  gradients: SVGGradients
}

const NO_CONTENT: SVGContent = { paths: [], texts: [], gradients: new Map() }

/** The one `<svg>` inside the wrapper root, which is the artwork's own outermost `<svg>`. */
function outermostSVG(root: Element): Element | null {
  const children = Array.from(root.childNodes).filter(isElement)
  if (children.length !== 1) return null
  const [only] = children
  return (only.localName || only.tagName) === 'svg' ? only : null
}

function collectDocument(root: Element): SVGContent {
  const elementsById = new Map<string, Element>()
  for (const element of Array.from(root.getElementsByTagName('*'))) {
    const id = element.getAttribute('id')
    if (id) elementsById.set(id, element)
  }
  const paths: IconPathInfo[] = []
  const traversal: Traversal = {
    root,
    viewport: outermostSVG(root),
    elementsById,
    nextKey: 0,
    referenced: { count: 0 },
    texts: []
  }
  collectPaths(
    root,
    {
      presentation: DEFAULT_PRESENTATION,
      transform: null,
      clipPaths: [],
      elements: [],
      useStack: new Set(),
      referenced: false,
      viewport: outermostViewport(traversal)
    },
    traversal,
    paths
  )
  return { paths, texts: traversal.texts, gradients: parseSVGGradients(root) }
}

/** The content of SVG shapes given as parsed elements, such as design JSX `<svg>` children. */
export function extractSVGContentFromElements(
  elements: readonly SVGElementInput[],
  rootProps: Readonly<Record<string, unknown>> = {}
): SVGContent {
  const svgDocument = new DOMImplementation().createDocument(SVG_NAMESPACE, 'svg')
  const root = svgDocument.documentElement
  if (!root) return NO_CONTENT
  appendSVGElement(svgDocument, root, { type: 'svg', props: rootProps, children: elements })
  return collectDocument(root)
}

/** The content of SVG markup, a whole `<svg>` or the shapes inside one. */
export function extractSVGContent(svgBody: string): SVGContent {
  const root = parseSVGFragment(svgBody)?.documentElement
  return root ? collectDocument(root) : NO_CONTENT
}

/** Whether a shape shows: a hidden element hides everything in it, as a hidden layer does. */
export function isSVGPathShown(path: Pick<IconPathInfo, 'elements'>): boolean {
  return path.elements.every((element) => element.visible)
}

/** The shapes an SVG shows, for drawing it as one icon rather than importing its layers. */
export function extractPaths(svgBody: string): IconPathInfo[] {
  return extractSVGContent(svgBody).paths.filter(isSVGPathShown)
}
