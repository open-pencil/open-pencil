import type { SceneNode } from '@open-pencil/scene-graph'
import { isStackLayout } from '@open-pencil/scene-graph/layout'

const PADDING_HOLDS_SIZE_LAYOUT_VERSION = 1

export function shrinksPastPaddingAt(
  version: number | undefined,
  layoutMode: SceneNode['layoutMode']
): boolean {
  return isStackLayout(layoutMode) && (version ?? 0) < PADDING_HOLDS_SIZE_LAYOUT_VERSION
}

export function layoutVersionOf(node: SceneNode): number | undefined {
  return isStackLayout(node.layoutMode) && !node.shrinksPastPadding
    ? PADDING_HOLDS_SIZE_LAYOUT_VERSION
    : undefined
}
