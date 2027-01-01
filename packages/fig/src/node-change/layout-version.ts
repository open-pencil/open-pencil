import type { SceneNode } from '@open-pencil/scene-graph'
import { isStackLayout } from '@open-pencil/scene-graph/layout'

// The `stackLayoutVersion` from which a frame is never smaller than its padding. Figma wrote no
// version before it, so a frame saved without one follows the older rule.
const PADDING_HOLDS_SIZE_LAYOUT_VERSION = 1

export function shrinksPastPaddingAt(
  version: number | undefined,
  layoutMode: SceneNode['layoutMode']
): boolean {
  return isStackLayout(layoutMode) && (version ?? 0) < PADDING_HOLDS_SIZE_LAYOUT_VERSION
}

/** The version a frame is saved with. Grids are newer than the rule, and always have it. */
export function layoutVersionOf(node: SceneNode): number | undefined {
  if (node.layoutMode === 'GRID') return PADDING_HOLDS_SIZE_LAYOUT_VERSION
  return isStackLayout(node.layoutMode) && !node.shrinksPastPadding
    ? PADDING_HOLDS_SIZE_LAYOUT_VERSION
    : undefined
}
