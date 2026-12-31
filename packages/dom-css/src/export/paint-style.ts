import { compact, uniq } from 'es-toolkit/array'

import type { ColorProfile, Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { CSS_BLEND_MODE } from '@open-pencil/scene-graph/css'
import { shaderOfPaint } from '@open-pencil/scene-graph/shaders'

import type { DesignStyleDeclaration } from '../types'
import {
  borderWidths,
  effectsToCSS,
  fillToCSS,
  gradientToCSS,
  projectedStroke,
  SIDE_WEIGHT_FIELDS,
  strokeIsDashed,
  strokeColorToCSS,
  strokeDrawsAsShadows,
  strokeIsShadows
} from './css'
import { backgroundPicture, type BackgroundPicture } from './picture'
import { effectsAroundShaderFrame, shaderEffectFrameBytes } from './shaders'

/**
 * A field's CSS: its token reference where one is faithful, otherwise the literal value. The
 * field is the layer's own, or `layer`'s, one its style depends on, such as its parent's border.
 */
export type FieldCSS = (field: string, literal: string, layer?: SceneNode) => string

const px = (value: number) => `${value}px`

/** A layer's projected stroke as a CSS border, its color in the document's profile. */
export function addStroke(
  style: DesignStyleDeclaration,
  node: SceneNode,
  css: FieldCSS,
  profile: ColorProfile
): void {
  const projected = projectedStroke(node)
  const literalColor = strokeColorToCSS(projected?.stroke, profile)
  if (!literalColor || !projected) return
  const { stroke, index } = projected
  const color = css(`strokes/${index}/color`, literalColor)
  const borderStyle = strokeIsDashed(stroke) ? 'dashed' : 'solid'
  if (!node.independentStrokeWeights) {
    style.border = `${css('strokeWeight', px(stroke.weight))} solid ${color}`
    if (borderStyle !== 'solid') style['border-style'] = borderStyle
    return
  }

  style['border-style'] = borderStyle
  style['border-color'] = color
  style['border-top-width'] = css('borderTopWeight', px(node.borderTopWeight))
  style['border-right-width'] = css('borderRightWeight', px(node.borderRightWeight))
  style['border-bottom-width'] = css('borderBottomWeight', px(node.borderBottomWeight))
  style['border-left-width'] = css('borderLeftWeight', px(node.borderLeftWeight))
}

/** How much of a stroke lies inside the layer's edge, by where the stroke is aligned. */
const INSIDE_SHARE = { INSIDE: 1, CENTER: 0.5, OUTSIDE: 0 } as const

/** A share of a stroke's one weight as a CSS length, of the variable it is bound to if it is. */
function weightShare(weight: number, css: FieldCSS): (share: number) => string {
  const literal = px(weight)
  const written = css('strokeWeight', literal)
  return (share) => {
    if (share === 0) return px(0)
    if (share === 1) return written
    return written === literal ? px(weight * share) : `calc(${written} * ${share})`
  }
}

/**
 * A layer's projected stroke as box shadows, as preview draws it: inside, centred on or outside the
 * edge as the canvas draws it, and taking no room. On the canvas only an inside stroke included in
 * layout takes room, and the padding gives it that. A dashed stroke has no shadow form.
 */
export function strokeShadows(
  node: SceneNode,
  css: FieldCSS,
  profile: ColorProfile
): string[] | undefined {
  const projected = projectedStroke(node)
  const literalColor = strokeColorToCSS(projected?.stroke, profile)
  if (!literalColor || !projected || !strokeDrawsAsShadows(node)) return undefined
  const { stroke, index } = projected
  const color = css(`strokes/${index}/color`, literalColor)
  const inside = INSIDE_SHARE[stroke.align]
  if (!node.independentStrokeWeights) {
    const part = weightShare(stroke.weight, css)
    return [
      ...(inside > 0 ? [`inset 0 0 0 ${part(inside)} ${color}`] : []),
      ...(inside < 1 ? [`0 0 0 ${part(1 - inside)} ${color}`] : [])
    ]
  }
  // A band along each side: a shadow moved off the box by the band's width, inside or out.
  const widths = borderWidths(node)
  return SIDE_BANDS.flatMap(({ side, dx, dy }) => {
    const literal = px(widths[side])
    const weight = css(SIDE_WEIGHT_FIELDS[side], literal)
    // The weight times `share`, which carries the direction the shadow moves in.
    const scaled = (share: number) => {
      if (weight === literal) return px(widths[side] * share)
      if (share === 0) return '0px'
      return share === 1 ? weight : `calc(${weight} * ${share})`
    }
    const band = (inset: boolean, share: number) => {
      const toward = inset ? -share : share
      return `${inset ? 'inset ' : ''}${scaled(dx * toward)} ${scaled(dy * toward)} 0 0 ${color}`
    }
    return [
      ...(widths[side] > 0 && inside > 0 ? [band(true, inside)] : []),
      ...(widths[side] > 0 && inside < 1 ? [band(false, 1 - inside)] : [])
    ]
  })
}

/**
 * The shadows a layer's stroke draws as, or none where it draws another way; see
 * `strokeIsShadows`. An image covers an inset shadow, so its stroke is never one.
 */
export function strokeAsShadows(
  node: SceneNode,
  css: FieldCSS,
  profile: ColorProfile,
  { preview, image }: { preview: boolean; image: boolean }
): string[] | undefined {
  if (image || !strokeIsShadows(node, preview)) return undefined
  return strokeShadows(node, css, profile)
}

/**
 * A picture's stroke in preview, which its shadows would lie under and a border would shrink it
 * for: an outline, as far inside the edge as the stroke is. Not one whose sides differ in weight.
 */
function outlinePicture(
  style: DesignStyleDeclaration,
  node: SceneNode,
  css: FieldCSS,
  profile: ColorProfile
): boolean {
  const projected = projectedStroke(node)
  const literalColor = strokeColorToCSS(projected?.stroke, profile)
  if (!literalColor || !projected || node.independentStrokeWeights) return false
  const { stroke, index } = projected
  const line = strokeIsDashed(stroke) ? 'dashed' : 'solid'
  const color = css(`strokes/${index}/color`, literalColor)
  const part = weightShare(stroke.weight, css)
  style.outline = `${part(1)} ${line} ${color}`
  style['outline-offset'] = part(-INSIDE_SHARE[stroke.align])
  return true
}

const SIDE_BANDS = [
  { side: 'top', dx: 0, dy: -1 },
  { side: 'right', dx: 1, dy: 0 },
  { side: 'bottom', dx: 0, dy: 1 },
  { side: 'left', dx: -1, dy: 0 }
] as const

/**
 * The layer's visible fills, painted bottom to top: its lowest solid fill as `background-color`,
 * and every gradient and every colour stacked above another fill as `background-image`, the top
 * one first, as CSS stacks them. A colour can only stack as an image, so it is written as a
 * gradient of itself. A picture is a background layer only where the layer has children; otherwise
 * it is the element's own image.
 */
export function addBackground(
  style: DesignStyleDeclaration,
  graph: SceneGraph,
  node: SceneNode,
  css: FieldCSS,
  profile: ColorProfile
): void {
  const layers: { image: string; blend: string; picture?: BackgroundPicture }[] = []
  let color: string | undefined
  node.fills.forEach((fill, index) => {
    if (!fill.visible) return
    const blend = layerBlendMode(fill.blendMode)
    if (fill.type === 'SOLID') {
      const value = css(`fills/${index}/color`, fillToCSS(fill, profile) ?? '')
      if (color === undefined && layers.length === 0) color = value
      else layers.unshift({ image: `linear-gradient(${value}, ${value})`, blend })
      return
    }
    const picture = backgroundPicture(graph, node, fill)
    if (picture) {
      layers.unshift({ image: picture.image, blend, picture })
      return
    }
    const gradient = gradientToCSS(fill, node.width, node.height, profile)
    if (gradient) layers.unshift({ image: gradient, blend })
    // A paint below every colour, such as an image, leaves no colour for the bottom.
    else if (color === undefined) color = ''
  })
  if (layers.length > 0) {
    style['background-image'] = layers.map((layer) => layer.image).join(', ')
    if (layers.some((layer) => layer.blend !== 'normal')) {
      style['background-blend-mode'] = layers.map((layer) => layer.blend).join(', ')
    }
    addPicturePlacement(
      style,
      node,
      layers.map((layer) => layer.picture)
    )
  }
  if (color) style['background-color'] = color
}

/** Where each background layer's picture goes; a colour or gradient keeps CSS's own placement. */
function addPicturePlacement(
  style: DesignStyleDeclaration,
  node: SceneNode,
  pictures: readonly (BackgroundPicture | undefined)[]
): void {
  if (!pictures.some(Boolean)) return
  const listed = (values: string[]) => (uniq(values).length === 1 ? values[0] : values.join(', '))
  style['background-size'] = listed(pictures.map((picture) => picture?.size ?? 'auto'))
  style['background-position'] = listed(pictures.map((picture) => picture?.position ?? '0% 0%'))
  style['background-repeat'] = listed(pictures.map((picture) => picture?.repeat ?? 'repeat'))
  // The canvas places a picture on the whole layer, under its stroke.
  if (projectedStroke(node)) style['background-origin'] = 'border-box'
}

/**
 * A fill's blend mode as `background-blend-mode` takes it, which has no `plus-` modes: linear
 * burn and dodge blend normally there.
 */
function layerBlendMode(mode: Fill['blendMode']): string {
  const css = mode ? CSS_BLEND_MODE[mode] : undefined
  return css && !css.startsWith('plus-') ? css : 'normal'
}

export function addImageStyle(style: DesignStyleDeclaration, node: SceneNode): void {
  const fill = node.fills.at(0)
  if (fill?.type !== 'IMAGE' || !fill.visible || shaderOfPaint(node, fill)) return
  if (node.width > 0 && node.height > 0) style['aspect-ratio'] = `${node.width} / ${node.height}`
  if (fill.imageScaleMode === 'FIT') style['object-fit'] = 'contain'
  if (fill.imageScaleMode === 'FILL') style['object-fit'] = 'cover'
}

/**
 * A layer's stroke and effects. Preview draws a stroke as box shadows, except on an image, which
 * covers an inset shadow, so its stroke is an outline. A layer drawn as its Shader effect's frame
 * keeps only what the canvas draws around the frame, which holds its stroke and inner shadows.
 * Returns whether the stroke was drawn without taking room.
 */
export function addStrokeAndEffects(
  style: DesignStyleDeclaration,
  graph: SceneGraph,
  node: SceneNode,
  css: FieldCSS,
  profile: ColorProfile,
  {
    preview,
    image,
    withoutCarriedShadows
  }: { preview: boolean; image: boolean; withoutCarriedShadows: boolean }
): boolean {
  const framed = shaderEffectFrameBytes(graph, node) !== undefined
  const shadows = framed ? undefined : strokeAsShadows(node, css, profile, { preview, image })
  const outlined = preview && image && !framed && outlinePicture(style, node, css, profile)
  if (!shadows && !outlined) addStroke(style, node, css, profile)
  const effects = framed ? effectsAroundShaderFrame(node) : node.effects
  Object.assign(style, effectsToCSS(effects, css, profile, withoutCarriedShadows))
  // The stroke paints over the layer's inner shadows, as on the canvas.
  if (shadows?.length) style['box-shadow'] = compact([...shadows, style['box-shadow']]).join(', ')
  return outlined || shadows !== undefined
}
