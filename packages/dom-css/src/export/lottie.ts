import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import type { DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import { addBoxSizing } from './box'
import { becomeContainingBlock } from './position'
import { inlineScript, playLottie } from './scripts'
import { hugs, stretches } from './size'

/**
 * The Lottie file a layer marked as an animation plays, as a URL a player loads: the file it
 * came from, or one built again from its edited layers. dom-css cannot build one, so it comes in
 * as an option; undefined for a layer that plays none.
 */
export type LottieFileSource = (graph: SceneGraph, node: SceneNode) => string | undefined

/** The attribute a Lottie canvas names its file by, which the page's player reads. */
export const LOTTIE_SOURCE_ATTRIBUTE = 'data-lottie-src'

/** A Lottie canvas fills its layer, over the layer's own fill and under nothing. */
const LOTTIE_CANVAS_STYLE: DesignStyleDeclaration = {
  position: 'absolute',
  inset: '0',
  width: '100%',
  height: '100%',
  display: 'block'
}

/**
 * The `<canvas>` a Lottie player draws `node`'s animation on, in place of its layers, which the
 * player draws itself. It is named as the picture the animation is.
 */
export function lottieCanvas(node: SceneNode, src: string): DesignElement {
  return {
    type: 'element',
    tagName: 'canvas',
    attrs: { [LOTTIE_SOURCE_ATTRIBUTE]: src, role: 'img', 'aria-label': node.name },
    inlineStyle: { ...LOTTIE_CANVAS_STYLE },
    lottie: src,
    children: []
  }
}

/**
 * A layer whose child is a Lottie canvas is the box the canvas fills. The canvas takes no room in
 * it, so a side that hugs the layers the canvas replaces keeps the size they gave it, unless its
 * parent stretches it, and its padding stays inside that size.
 */
export function addLottieLayerStyle(
  style: DesignStyleDeclaration,
  node: SceneNode,
  parent: SceneNode | undefined,
  children: readonly DesignNode[]
): void {
  if (!children.some((child) => child.type === 'element' && child.lottie !== undefined)) return
  becomeContainingBlock(style)
  for (const axis of ['width', 'height'] as const)
    if (hugs(node, axis) && !stretches(node, parent, axis) && !Object.hasOwn(style, axis))
      style[axis] = `${node[axis]}px`
  addBoxSizing(style)
}

/** Whether any of `nodes` holds a Lottie canvas, so the page needs its player. */
export function containsLottie(nodes: readonly DesignNode[]): boolean {
  return nodes.some(
    (node) =>
      node.type === 'element' && (node.lottie !== undefined || containsLottie(node.children))
  )
}

/** The page's script that plays its Lottie canvases, from its type-checked source. */
export const LOTTIE_SCRIPT = inlineScript(playLottie)
