import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { flowChildren } from '@open-pencil/scene-graph/layout'

import { keepsSavedLayout, savedLayoutMarkChanges } from './derived'

/**
 * Whether the sizes children were saved with, with the parent's padding and gaps, add up to the
 * parent's own size on `axis`: then layout keeps them rather than sharing the axis out again.
 */
function sizesFitParent(
  parent: SceneNode,
  sizes: Array<number | undefined>,
  axis: 'width' | 'height'
): boolean {
  if (sizes.some((size) => size === undefined)) return false
  const padding =
    axis === 'width'
      ? parent.paddingLeft + parent.paddingRight
      : parent.paddingTop + parent.paddingBottom
  const gap =
    parent.primaryAxisAlign === 'SPACE_BETWEEN'
      ? 0
      : parent.itemSpacing * Math.max(0, sizes.length - 1)
  const available = axis === 'width' ? parent.width : parent.height
  const total = sizes.reduce<number>((sum, size) => sum + (size ?? 0), padding + gap)
  return Math.abs(total - available) < 0.001
}

/**
 * An answer kept until layout changes something it may read. Laying out one child can resize it or
 * clear its saved layout, so its siblings after it may get another answer.
 */
function keptWhileUnchanged<T>(graph: SceneGraph, answer: () => T): () => T {
  const changes = () => graph.layoutChangedInputCount + savedLayoutMarkChanges(graph)
  let kept: { value: T; at: number } | undefined
  return () => {
    if (kept?.at !== changes()) kept = { value: answer(), at: changes() }
    return kept.value
  }
}

/**
 * Whether the sizes a parent's children were saved with fill its main axis, so its auto layout
 * children, or its growing text, keep the size they were saved with there. Every child asks, and
 * each answer reads the whole flow, so one serves all the children until a layout changes it.
 */
export interface SavedSizesFit {
  /** Every child at its saved size, in a parent that keeps its saved layout. */
  frames: () => boolean
  /** Growing children at their saved size, and the others at the size they have. */
  growingText: () => boolean
}

export function savedSizesFit(graph: SceneGraph, parent: SceneNode): SavedSizesFit {
  const axis = parent.layoutMode === 'HORIZONTAL' ? 'width' : 'height'
  const fit = (sizeOf: (child: SceneNode) => number | undefined) => {
    const sizes = flowChildren(graph, parent).map(sizeOf)
    return sizesFitParent(parent, sizes, axis)
  }
  return {
    frames: keptWhileUnchanged(
      graph,
      () => keepsSavedLayout(graph, parent) && fit((child) => child.derivedLayout?.[axis])
    ),
    growingText: keptWhileUnchanged(graph, () =>
      fit((child) => (child.layoutGrow > 0 ? child.derivedLayout?.[axis] : child[axis]))
    )
  }
}
