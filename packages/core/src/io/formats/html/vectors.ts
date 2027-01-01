import type {
  DesignElement,
  DesignNode,
  DrawingPaintValues,
  MaskImageRenderer,
  TextElementRenderer,
  VectorElementRenderer
} from '@open-pencil/dom-css/export'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { colorToHex } from '@open-pencil/scene-graph/color'
import { isIconModified, readIcon, readIconTint } from '@open-pencil/scene-graph/icons'
import { svgDataURL } from '@open-pencil/scene-graph/images'
import { trimsPath } from '@open-pencil/scene-graph/motion'

import { drawsSavedText } from '#core/canvas/text/derived'
import { iconColor } from '#core/icons/render'
import type { SVGBooleanOutlines } from '#core/io/formats/svg/boolean/outline'
import { renderMaskSVG, renderNodeSVGElement } from '#core/io/formats/svg/export'
import type { SVGNode } from '#core/io/formats/svg/node'
import { showsSavedGlyphs } from '#core/text/font/status'

function designNode(node: SVGNode | string): DesignNode {
  if (typeof node === 'string') return { type: 'text', text: node }
  return {
    type: 'element',
    tagName: node.tag,
    attrs: Object.fromEntries(
      Object.entries(node.attrs).map(([name, value]) => [name, String(value)])
    ),
    children: node.children.map(designNode)
  }
}

/**
 * A layer id as an id-safe string, one to one: letters, digits, and `-` stay, and anything
 * else, `_` included, becomes `_<code point>_`, so `a:b` and `a-b` never meet.
 */
function idPart(id: string): string {
  return id.replace(/[^A-Za-z0-9-]/gu, (char) => `_${char.codePointAt(0)?.toString(16) ?? ''}_`)
}

/**
 * Vector layers and icons in HTML exports as inline SVG from the SVG export, so paths,
 * gradients, and shadows draw as they do there. An icon is one SVG whose tinted paths take
 * `currentColor`, so a page recolors it with CSS `color`, named by `data-icon` unless its paths
 * were edited. Def ids start with the layer's id, so several SVGs on one page never pick up each
 * other's gradients or filters.
 */
export const vectorElement: VectorElementRenderer = vectorElementWith()

/**
 * `vectorElement` with boolean operations drawn as `booleanOutlines` combines them, as an export
 * that can start a renderer draws them (`withCanvasOutlines`).
 */
export function vectorElementWith(booleanOutlines?: SVGBooleanOutlines): VectorElementRenderer {
  return (graph, node, paints) => vectorSVG(graph, node, booleanOutlines, paints)
}

function vectorSVG(
  graph: SceneGraph,
  node: SceneNode,
  booleanOutlines: SVGBooleanOutlines | undefined,
  paints: DrawingPaintValues | undefined
): DesignElement | null {
  const idPrefix = `${idPart(node.id)}-`
  const icon = readIcon(node)
  const drawn = renderNodeSVGElement(graph, node, {
    idPrefix,
    colorSpace: graph.documentColorSpace,
    tint: icon ? readIconTint : undefined,
    booleanOutlines,
    // The layer's own paint only, not that of a layer it draws inside it.
    paints: paints && ((layer) => (layer.id === node.id ? paints : undefined)),
    centredStrokes: trimsPath(node)
  })
  const element = drawn && designNode(drawn)
  if (element?.type !== 'element') return null
  const color = icon ? iconColor(graph, node) : null
  return {
    ...element,
    // An icon whose paths were edited no longer draws the named icon, so it goes unnamed.
    attrs:
      icon && !isIconModified(graph, node)
        ? { ...element.attrs, 'data-icon': icon.name }
        : element.attrs,
    // Strokes and shadows can reach past the layer's box, which an inline SVG would clip.
    inlineStyle: { overflow: 'visible', ...(color ? { color: colorToHex(color) } : {}) }
  } satisfies DesignElement
}

/**
 * Masks as the image that masks each of their siblings on a page, drawn by the SVG export. The
 * page's fonts do not reach an image, so a text among them is drawn from its saved glyphs.
 */
export const maskImage: MaskImageRenderer = maskImageWith()

/** `maskImage` with boolean operations drawn as `booleanOutlines` combines them. */
export function maskImageWith(booleanOutlines?: SVGBooleanOutlines): MaskImageRenderer {
  return (graph, masks, layer) => {
    const { svg, area } = renderMaskSVG(graph, masks, layer, {
      booleanOutlines,
      savedGlyphs: drawsSavedText
    })
    return { url: svgDataURL(svg), area }
  }
}

/** What an export draws for the projection, combining boolean operations when it can. */
export function drawingServices(booleanOutlines?: SVGBooleanOutlines): {
  vectorElement: VectorElementRenderer
  maskImage: MaskImageRenderer
} {
  return {
    vectorElement: vectorElementWith(booleanOutlines),
    maskImage: maskImageWith(booleanOutlines)
  }
}

/**
 * A text whose font this document lacks, as the outlines it saved, which the canvas draws it from
 * too. Null for any other, and for one with links, which only set text can follow.
 */
export const savedTextElement: TextElementRenderer = (graph, node) => {
  if (!showsSavedGlyphs(node) || node.styleRuns.some((run) => run.style.hyperlink)) return null
  const drawn = renderNodeSVGElement(graph, node, {
    idPrefix: `${idPart(node.id)}-`,
    savedGlyphs: () => true
  })
  const element = drawn && designNode(drawn)
  if (element?.type !== 'element') return null
  return { ...element, inlineStyle: { overflow: 'visible' } }
}
