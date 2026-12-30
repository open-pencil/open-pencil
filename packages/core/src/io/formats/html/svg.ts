import { XMLSerializer, type Element as XMLElement, type Node } from '@xmldom/xmldom'
import { compact, isEqual, omit } from 'es-toolkit'

import type { DesignDocument, DesignElement } from '@open-pencil/dom-css'
import { serializeNode } from '@open-pencil/dom-css/export'
import {
  elementSVG,
  pictureRect,
  type BackgroundArtwork,
  type ElementSVG
} from '@open-pencil/dom-css/scene-graph'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { colorToCSS, tryParseColor } from '@open-pencil/scene-graph/color'
import { BLACK } from '@open-pencil/scene-graph/constants'
import {
  parseCSSColor,
  parseCSSURLReferences,
  parseFragmentReference
} from '@open-pencil/scene-graph/css'
import { fitEnclosingGroups } from '@open-pencil/scene-graph/group-bounds'
import {
  ICON_NAME,
  iconLayerName,
  readIconTint,
  type IconPaint
} from '@open-pencil/scene-graph/icons'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { appendAll } from '@open-pencil/std/arrays'

import { absoluteRenderBounds } from '#core/geometry/render-bounds'
import { drawIcon, parseIconName } from '#core/icons'
import { svgIconPaths } from '#core/icons/artwork'
import type { IconMatcher } from '#core/icons/match'
import { extractSVGContent } from '#core/icons/svg'
import { maskContentPresentation } from '#core/icons/svg/masks'
import { inlineStyles, isElement } from '#core/icons/svg/presentation'
import { parseSVGDocument } from '#core/io/formats/svg/document'
import { createSVGNodes } from '#core/io/formats/svg/import'
import { parseSVGSize, parseSVGViewBox, svgPictureSize } from '#core/io/formats/svg/metadata'
import {
  artworkColor,
  INITIAL_PAINT,
  withComputedPaint
} from '#core/io/formats/svg/styles/computed'
import { prepareSVGStyles, withLoadedStylesheets } from '#core/io/formats/svg/styles/engine'
import {
  parseSVGPreserveAspectRatio,
  svgViewportAttributes
} from '#core/vector/vectorize/svg/transform'

import { designElements } from './elements'

/** The namespace SVG elements are made in. */
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/** The computed properties that can name a definition with `url(#id)`. */
const REFERENCING_PROPERTIES = [
  'fill',
  'stroke',
  'clip-path',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end'
]

/**
 * The ids an element and what it holds refer to: by `href`, as `<use>` does, or by `url(#id)`
 * in any attribute, inline style, or style a stylesheet gives it, as clip paths, masks,
 * filters, and paints do.
 */
function referencedIds(element: DesignElement): string[] {
  return designElements([element]).flatMap((child) => {
    const attrs: Partial<Record<string, string>> = child.attrs
    const href = attrs.href ?? attrs['xlink:href']
    const computed = REFERENCING_PROPERTIES.map((property) => child.computedStyle?.[property])
    const values = [
      ...Object.values(child.attrs),
      ...Object.values(child.inlineStyle ?? {}),
      ...computed
    ]
    return [...compact([parseFragmentReference(href)]), ...values.flatMap(parseCSSURLReferences)]
  })
}

/**
 * The elements outside an SVG that its `<use>` and paint references reach, as a page keeps an
 * icon sprite's `<symbol>`s in one hidden SVG and draws them from others, with what they reach.
 */
function outsideReferences(
  element: DesignElement,
  byId: ReadonlyMap<string, DesignElement>
): DesignElement[] {
  const inside = new Set(designElements([element]))
  const reached = new Map<string, DesignElement>()
  const pending = referencedIds(element)
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const target = byId.get(id)
    if (!target || inside.has(target) || reached.has(id)) continue
    reached.set(id, target)
    for (const next of referencedIds(target)) pending.push(next)
  }
  return [...reached.values()]
}

/**
 * The markup of an inline SVG at the size layout gave it, with the definitions it uses from
 * elsewhere in the page, so a symbol drawn through `<use>` fits the viewport the page drew.
 */
function svgMarkup(
  element: DesignElement,
  byId: ReadonlyMap<string, DesignElement>,
  box: { width: number; height: number }
): string {
  const artwork = artworkColor(element)
  const outside = outsideReferences(element, byId).map((target) =>
    withComputedPaint(target, INITIAL_PAINT, artwork)
  )
  const defs: DesignElement = { type: 'element', tagName: 'defs', attrs: {}, children: outside }
  // A shape nothing paints is black, as in a browser, rather than in the icon's color. The
  // frame already takes the SVG's own opacity, so its artwork does not apply it again.
  // A parsed inline style is the element's style, which the serializer writes in its place.
  const dropped = element.inlineStyle ? ['opacity', 'style'] : ['opacity']
  const attrs = {
    fill: 'black',
    ...omit(element.attrs, dropped),
    width: String(box.width),
    height: String(box.height)
  }
  const root = {
    ...element,
    attrs,
    inlineStyle: element.inlineStyle && omit(element.inlineStyle, ['opacity']),
    computedStyle: element.computedStyle && omit(element.computedStyle, ['opacity'])
  }
  const painted = withComputedPaint(root, INITIAL_PAINT, artwork)
  const children = outside.length > 0 ? [defs, ...painted.children] : painted.children
  return serializeNode({ ...painted, children })
}

/** An icon name a page gave the SVG, as OpenPencil's HTML export and Iconify write it. */
function iconName(element: DesignElement): { prefix: string; name: string } | null {
  const attrs: Partial<Record<string, string>> = element.attrs
  const named = attrs['data-icon']
  const parsed = named && ICON_NAME.test(named) ? parseIconName(named) : null
  return parsed ? { prefix: parsed.prefix, name: parsed.iconName } : null
}

/**
 * Draws a named icon's paths into its frame, tinted in its color, and records the icon. Icon
 * paths have no clips, masks, or text, so SVG that clips or masks its shapes or sets text is not
 * drawn as an icon, which would lose them; returns whether it was.
 */
function drawNamedIcon(
  graph: SceneGraph,
  frameId: string,
  element: DesignElement,
  named: { prefix: string; name: string },
  markup: string,
  box: { width: number; height: number },
  paint: string | undefined
): boolean {
  const content = extractSVGContent(markup)
  const enclosed = content.paths.some(
    (path) => path.clipPaths?.length || path.elements.some((element) => element.mask)
  )
  if (content.texts.length > 0 || enclosed) return false
  // The markup's own viewBox: an image's or a mask's SVG is not the element's attributes.
  const space = parseSVGViewBox(markup) ?? { x: 0, y: 0, ...box }
  const paths = svgIconPaths(content, space, box, svgViewportAttributes(markup))
  if (paths.length === 0) return true
  // A mask icon takes the background that shows through it; other SVG, the text color.
  const color =
    parseCSSColor(paint ?? element.computedStyle?.color, graph.documentColorSpace) ?? BLACK
  drawIcon(graph, frameId, { ...named, ...box, paths }, Math.max(box.width, box.height), color)
  // A layer the page gave no id or class, named only by its tag, takes the icon's name, as an
  // icon placed from the picker does, so swapping it renames it too.
  if (graph.getNode(frameId)?.name === element.tagName) {
    graph.updateNode(frameId, { name: iconLayerName(`${named.prefix}:${named.name}`) })
  }
  return true
}

const PAINT_PROPERTIES = ['fill', 'stroke'] as const

/**
 * What a shape's fill or stroke becomes under a mask showing `paint` through it: the paint's color
 * at the shape's own opacity times the paint's, since the mask lets through only as much as the
 * shape covers. `none`, and a paint fully transparent already, stay as they are.
 */
function maskedPaint(value: string, paint: Color): string | null {
  if (value === 'none') return null
  const own = tryParseColor(value)
  if (own?.a === 0) return null
  return colorToCSS({ ...paint, a: paint.a * (own?.a ?? 1) })
}

/** Repaints an element's visible fill and stroke, written as attributes or inline, in `paint`. */
function repaint(element: XMLElement, paint: Color): void {
  for (const property of PAINT_PROPERTIES) {
    const value = element.getAttribute(property)
    const next = value ? maskedPaint(value, paint) : null
    if (next) element.setAttribute(property, next)
  }
  // Inline declarations win over attributes, so they take the paint too, read as the SVG reader
  // reads them.
  const styles = new Map(inlineStyles(element))
  if (!PAINT_PROPERTIES.some((property) => styles.has(property))) return
  for (const property of PAINT_PROPERTIES) {
    const value = styles.get(property)
    const next = value ? maskedPaint(value, paint) : null
    if (next) styles.set(property, next)
  }
  element.setAttribute(
    'style',
    Array.from(styles, ([name, value]) => `${name}: ${value}`).join('; ')
  )
}

function isMask(element: XMLElement): boolean {
  return (element.localName || element.tagName) === 'mask'
}

/** The outermost `<mask>` an element is or is in, whose colors say how much it lets through. */
function maskAround(element: XMLElement): XMLElement | null {
  let mask: XMLElement | null = null
  for (let node: Node | null = element; node && isElement(node); node = node.parentNode) {
    if (isMask(node)) mask = node
  }
  return mask
}

/** Writes on a `<mask>` the paints it inherits, so repainting what is around it leaves it as it is. */
function keepInheritedPaints(mask: XMLElement): void {
  const inherited = maskContentPresentation(mask)
  for (const property of PAINT_PROPERTIES) {
    if (mask.hasAttribute(property) || inlineStyles(mask).has(property)) continue
    mask.setAttribute(property, inherited[property])
  }
}

/** Paints every shape an SVG draws in one color, as a CSS mask shows its background through them. */
function paintShapes(root: XMLElement, paint: Color): void {
  const elements = [root, ...Array.from(root.getElementsByTagName('*'))]
  const painted = elements.filter((element) => {
    const mask = maskAround(element)
    if (mask === element) keepInheritedPaints(mask)
    return !mask
  })
  // Shapes that name no fill take the root's, black by default; a root that fills nothing keeps
  // its `none`, so a stroked icon stays a line.
  if (!root.hasAttribute('fill')) root.setAttribute('fill', colorToCSS(paint))
  for (const element of painted) repaint(element, paint)
}

/**
 * The SVG an element draws, at the size of the layer it became: an image's picture, or a mask's
 * shapes in `paint`. An image scales to the element's box, so an SVG that gives only a size scales
 * from a `viewBox` of that size; a mask whose `mask-size` and `mask-position` put it elsewhere in
 * the box is a viewport of its own there.
 */
function elementSVGMarkup(
  { markup, paint, placement }: ElementSVG,
  box: { width: number; height: number }
): string | null {
  const svgDocument = parseSVGDocument(markup)
  const root = svgDocument?.documentElement
  if (!svgDocument || !root) return null
  // A mask's picture is sized as CSS sizes it, which an image fills its box instead of.
  const natural = placement ? svgPictureSize(markup, box) : parseSVGSize(markup, box)
  if (!root.hasAttribute('viewBox')) {
    root.setAttribute('viewBox', `0 0 ${natural.width} ${natural.height}`)
  }
  const color = paint ? tryParseColor(paint) : null
  if (color) paintShapes(root, color)
  const picture = placement && pictureRect(placement.size, placement.position, box, natural)
  // A picture of no size shows nothing, so the mask hides the whole element.
  if (picture && (picture.width <= 0 || picture.height <= 0)) return null
  const fills = !picture || isEqual(picture, { x: 0, y: 0, width: box.width, height: box.height })
  if (fills) {
    root.setAttribute('width', String(box.width))
    root.setAttribute('height', String(box.height))
    return new XMLSerializer().serializeToString(root)
  }
  // The SVG becomes a viewport of its own at the picture, in a root the size of the box: it fits
  // its viewBox there as its `preserveAspectRatio` says, and clips only what `slice` crops.
  const outer = svgDocument.createElementNS(SVG_NAMESPACE, 'svg')
  for (const [name, value] of Object.entries({
    width: box.width,
    height: box.height,
    viewBox: `0 0 ${box.width} ${box.height}`
  })) {
    outer.setAttribute(name, String(value))
  }
  for (const [name, value] of Object.entries(picture)) root.setAttribute(name, String(value))
  const { align, slice } = parseSVGPreserveAspectRatio(root.getAttribute('preserveAspectRatio'))
  if (align === 'none' || !slice) root.setAttribute('overflow', 'visible')
  // Moved out of the document into the new root, which is serialized on its own.
  outer.appendChild(root)
  return new XMLSerializer().serializeToString(outer)
}

/**
 * Deletes the layers under `parentId` that draw nothing where the frames around them clip, by
 * what they paint, strokes and effects included, and groups left with nothing; text stays; returns the groups
 * that kept some, to fit to what they hold.
 */
function pruneClipped(graph: SceneGraph, parentId: string): string[] {
  const kept: string[] = []
  for (const layer of graph.getChildren(parentId)) {
    // Text measures only once its font loads, so until then it draws nothing and stays.
    if (layer.type !== 'TEXT' && !absoluteRenderBounds(graph, layer)) {
      graph.deleteNode(layer.id)
      continue
    }
    if (layer.type !== 'GROUP') continue
    appendAll(kept, pruneClipped(graph, layer.id))
    if (graph.getChildren(layer.id).length === 0) graph.deleteNode(layer.id)
    else kept.push(layer.id)
  }
  return kept
}

/**
 * Draws the SVG backgrounds show into the frames placing them made, as SVG import draws a file:
 * each picture at the size and place CSS draws it, with its own stylesheets. The frame clips it,
 * so what lies wholly outside the frame, such as the other icons of a sprite, is left out, except
 * in the copy a pattern repeats, which shows whole in every tile.
 */
export async function drawBackgroundArtwork(
  graph: SceneGraph,
  artwork: readonly BackgroundArtwork[]
): Promise<void> {
  await Promise.all(artwork.map(({ markup }) => prepareSVGStyles(markup)))
  for (const { frameId, markup, picture, prune = true } of artwork) {
    const frame = graph.getNode(frameId)
    const fitted = elementSVGMarkup({ markup: withLoadedStylesheets(markup) }, picture)
    const imported =
      frame && fitted && createSVGNodes(graph, frameId, fitted, { keepTextWeights: true })
    if (!frame || !imported) continue
    // Groups hold the layers of a sprite's other pictures too, so each is pruned to what shows.
    graph.updateNode(imported.id, { x: picture.x, y: picture.y })
    if (prune) fitEnclosingGroups(graph, pruneClipped(graph, imported.id))
    // Moved to the frame where they are, as reparenting keeps a layer's place.
    for (const layer of graph.getChildren(imported.id)) graph.reparentNode(layer.id, frameId)
    graph.deleteNode(imported.id)
  }
}

/**
 * Draws artwork as SVG import draws a file, with its groups, clips, masks, and text, into its
 * frame: the import's own frame is dropped and its layers moved into this one.
 */
function drawArtwork(
  graph: SceneGraph,
  frameId: string,
  element: DesignElement,
  markup: string,
  tinted: Map<string, readonly IconPaint[]>
) {
  const defaultColor = element.computedStyle?.color
  const onTint = (nodeId: string, tint: readonly IconPaint[]) => tinted.set(nodeId, tint)
  const imported = createSVGNodes(graph, frameId, markup, {
    defaultColor,
    onTint,
    keepTextWeights: true
  })
  if (!imported) return
  for (const layer of graph.getChildren(imported.id)) graph.reparentNode(layer.id, frameId)
  graph.deleteNode(imported.id)
}

/**
 * Draws each inline SVG, image showing an SVG, and element an SVG masks, HTML import built a frame
 * for into that frame, at the size layout and
 * placement gave it, with `currentColor` in the element's color, `<use>` and `url()` reaching
 * definitions elsewhere in the page, and the paint the page's CSS gives each shape. An SVG that
 * is an icon, because the page names it, as `data-icon="lucide:save"`, or because `matchIcon`
 * finds the Iconify icon it draws, becomes that icon: its own paths drawn through the pipeline
 * Iconify icons use, so it can be swapped, recolored, and exported by name. Other SVG is artwork,
 * drawn as SVG import draws it. Returns the paints of each layer drawn in the element's color,
 * `currentColor` in artwork and the tint of an icon's paths.
 */
export async function drawInlineSVGs(
  graph: SceneGraph,
  svgs: ReadonlyMap<string, DesignElement>,
  page: DesignDocument,
  matchIcon?: IconMatcher
): Promise<Map<string, readonly IconPaint[]>> {
  const tinted = new Map<string, readonly IconPaint[]>()
  if (svgs.size === 0) return tinted
  const byId = new Map(
    designElements(page.children).flatMap((element) =>
      element.attrs.id ? [[element.attrs.id, element] as const] : []
    )
  )
  const sized = [...svgs].flatMap(([frameId, element]) => {
    const frame = graph.getNode(frameId)
    if (!frame || frame.width <= 0 || frame.height <= 0) return []
    const box = { width: frame.width, height: frame.height }
    return [{ frameId, element, box, own: elementSVG(element) }]
  })
  // An image's SVG is drawn as a file is, with its own stylesheets, as an icon or as artwork. They
  // apply before a mask paints its shapes, so a rule cannot take the place of the mask's paint.
  // An inline SVG's stylesheets are the page's, which `svgMarkup` writes.
  await Promise.all(sized.flatMap(({ own }) => (own ? [prepareSVGStyles(own.markup)] : [])))
  const drawn = sized.flatMap(({ own, ...entry }) => {
    const markup = own
      ? elementSVGMarkup({ ...own, markup: withLoadedStylesheets(own.markup) }, entry.box)
      : svgMarkup(entry.element, byId, entry.box)
    return markup ? [{ ...entry, markup, paint: own?.paint }] : []
  })
  const unnamed = drawn.filter(({ element }) => !iconName(element))
  const matched = matchIcon ? await matchIcon(unnamed.map(({ markup }) => markup)) : []
  const found = new Map(unnamed.map(({ frameId }, i) => [frameId, matched[i] ?? null]))
  for (const { frameId, element, box, markup, paint } of drawn) {
    const name = found.get(frameId)
    const parsed = name ? parseIconName(name) : null
    const icon = iconName(element) ?? (parsed && { prefix: parsed.prefix, name: parsed.iconName })
    if (icon && drawNamedIcon(graph, frameId, element, icon, markup, box, paint)) {
      for (const path of graph.getChildren(frameId)) tinted.set(path.id, readIconTint(path))
    } else {
      drawArtwork(graph, frameId, element, markup, tinted)
    }
  }
  return tinted
}
