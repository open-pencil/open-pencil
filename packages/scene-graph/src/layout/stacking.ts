import type { SceneNode } from '../types'

/**
 * A layer's children in the order they are drawn, the first at the bottom. An auto layout frame
 * that stacks its first layer on top (`itemReverseZIndex`, Figma's "first on top" and Sketch's
 * stack layering) draws them last to first; the flag means nothing outside auto layout.
 */
export function paintOrder(
  node: Pick<SceneNode, 'childIds' | 'itemReverseZIndex' | 'layoutMode'>
): readonly string[] {
  return node.itemReverseZIndex && node.layoutMode !== 'NONE'
    ? node.childIds.toReversed()
    : node.childIds
}
