import { once } from 'es-toolkit/function'

import type { ColorProfile, SceneNode } from '@open-pencil/scene-graph'
import { isTransformed } from '@open-pencil/scene-graph/coordinate'
import { layerTracks, motionTarget } from '@open-pencil/scene-graph/motion'

import { SHADOW_CARRIER_ATTRIBUTE } from '../shadow-carrier'
import { whenSupported } from '../supports'
import type { DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import {
  blursInCSS,
  borderWidthField,
  borderWidths,
  carriedShadowsToCSS,
  hasBlendedDropShadow,
  literalFieldCSS,
  projectedStroke,
  px,
  strokeDrawsOutsideAsShadows,
  strokeIsShadows,
  type BorderSide,
  type EffectFieldCSS
} from './css'
import { animateShadowCarrier, type MotionProjection } from './motion'
import { buildPlay } from './motion/build'
import { becomeContainingBlock } from './position'
import { layerShader, shaderEffectFrameBytes } from './shaders'
import { stacksFirstOnTop } from './spacing'

function movesOrFades(node: SceneNode): boolean {
  return layerTracks(node).some(([address, track]) => {
    const target = motionTarget(address)
    if (track.keyframes.length === 0 || !target) {
      return false
    }
    return target.kind === 'node'
      ? target.field === 'opacity'
      : target.kind === 'motion' && !target.field.startsWith('trim')
  })
}

// Browsers blend only within the nearest stacking context: a transform, opacity, filter or shader
// gives a layer its own, under which the page does not show through to what the layer holds.
function makesStackingContext(motion: MotionProjection, node: SceneNode): boolean {
  const { graph } = motion
  return (
    isTransformed(node) ||
    stacksFirstOnTop(graph, node) ||
    node.opacity < 1 ||
    blursInCSS(node.effects) ||
    movesOrFades(node) ||
    Boolean(buildPlay(graph, node, motion.builds, motion.onPage)) ||
    Boolean(layerShader(graph, node))
  )
}

function paintsItsBox(node: SceneNode): boolean {
  return (
    node.fills.some((fill) => fill.visible) ||
    node.strokes.some((stroke) => stroke.visible) ||
    node.effects.some(
      (effect) =>
        effect.visible && (effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW')
    )
  )
}

export type HasBackdrop = () => boolean

export const pageBackdrop: HasBackdrop = () => true

const earlierSibling: HasBackdrop = () => true

export function childBackdrops(
  motion: MotionProjection,
  node: SceneNode,
  backdrop: HasBackdrop,
  hostIsolates: boolean
): (index: number) => HasBackdrop {
  const showsThrough = () => !hostIsolates && !makesStackingContext(motion, node) && backdrop()
  const first = once(() => paintsItsBox(node) || showsThrough())
  return (index) => (index === 0 ? first : earlierSibling)
}

export function blendsShadowsWithPage(
  motion: MotionProjection,
  node: SceneNode,
  tagName: string,
  backdrop: HasBackdrop
): boolean {
  return (
    hasBlendedDropShadow(node.effects) &&
    !node.clipsContent &&
    tagName !== 'img' &&
    shaderEffectFrameBytes(motion.graph, node) === undefined &&
    !strokeDrawsOutsideAsShadows(node) &&
    !makesStackingContext(motion, node) &&
    backdrop()
  )
}

const NO_BORDER = { top: 0, right: 0, bottom: 0, left: 0 }

function shadowCarrier(inlineStyle: DesignStyleDeclaration): DesignElement {
  return {
    type: 'element',
    tagName: 'div',
    attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: '' },
    children: [],
    inlineStyle
  }
}

interface CarrierOptions {
  profile: ColorProfile
  preview: boolean
  /** Whether the layer draws smoothed corners, whose shape the carrier takes with their radius. */
  smoothed?: boolean
}

// `box-shadow` cannot carry a blend mode, so a blended drop shadow takes an element of its own.
function shadowCarrierStyles(
  node: SceneNode,
  css: EffectFieldCSS,
  { profile, preview, smoothed }: CarrierOptions
): DesignStyleDeclaration[] {
  const bordered = projectedStroke(node) !== undefined && !strokeIsShadows(node, preview)
  const border = bordered ? borderWidths(node) : NO_BORDER
  const outset = (side: BorderSide) => {
    const literal = px(border[side])
    const width = bordered ? css(borderWidthField(node, side), literal) : literal
    return width === literal ? px(-border[side]) : `calc(${width} * -1)`
  }
  return carriedShadowsToCSS(node.effects, css, profile).map((shadow) => ({
    position: 'absolute',
    top: outset('top'),
    right: outset('right'),
    bottom: outset('bottom'),
    left: outset('left'),
    'border-radius': 'inherit',
    ...(smoothed && { [whenSupported('corner-shape')]: 'inherit' }),
    'box-shadow': shadow.boxShadow,
    ...(shadow.blend && { 'mix-blend-mode': shadow.blend }),
    'pointer-events': 'none'
  }))
}

export function carryBlendedShadows(
  motion: MotionProjection,
  node: SceneNode,
  hostStyle: DesignStyleDeclaration,
  css: EffectFieldCSS,
  options: CarrierOptions
): DesignElement[] {
  becomeContainingBlock(hostStyle)
  const carrier = { ...options, smoothed: Object.hasOwn(hostStyle, whenSupported('corner-shape')) }
  return shadowCarrierStyles(node, css, carrier).map((style, index) =>
    animateShadowCarrier(
      motion,
      node,
      shadowCarrier(style),
      index,
      (layer) => shadowCarrierStyles(layer, literalFieldCSS, carrier)[index] ?? {}
    )
  )
}

function paintInTreeOrder(node: DesignNode): void {
  if (node.type === 'element') {
    node.inlineStyle ??= {}
    becomeContainingBlock(node.inlineStyle)
  }
}

// CSS paints positioned boxes over static ones: what the canvas draws over a shadow is positioned.
export function paintAboveShadowCarriers(
  children: readonly DesignNode[],
  hostCarries: boolean,
  holdsCarrier: (node: DesignNode) => boolean
): boolean {
  const firstHolder = children.findIndex(holdsCarrier)
  if (!hostCarries && firstHolder === -1) {
    return false
  }
  const above = hostCarries ? children : children.slice(firstHolder + 1)
  above.forEach(paintInTreeOrder)
  return true
}

export interface CarrierTracking {
  holdsCarrier: (node: DesignNode) => boolean
  paintAbove: <T extends DesignNode>(
    element: T,
    children: readonly DesignNode[],
    hostCarries: boolean
  ) => T
}

export function carrierTracking(): CarrierTracking {
  const holders = new WeakSet<DesignNode>()
  const holdsCarrier = (node: DesignNode) => holders.has(node)
  return {
    holdsCarrier,
    paintAbove: (element, children, hostCarries) => {
      if (paintAboveShadowCarriers(children, hostCarries, holdsCarrier)) {
        holders.add(element)
      }
      return element
    }
  }
}
