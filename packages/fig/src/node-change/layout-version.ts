import type { SceneNode } from '@open-pencil/scene-graph'

const PADDING_HOLDS_SIZE_LAYOUT_VERSION = 1

function stacks(layoutMode: SceneNode['layoutMode']): boolean {
  return layoutMode === 'HORIZONTAL' || layoutMode === 'VERTICAL'
}

export function shrinksPastPaddingAt(
  version: number | undefined,
  layoutMode: SceneNode['layoutMode']
): boolean {
  return stacks(layoutMode) && (version ?? 0) < PADDING_HOLDS_SIZE_LAYOUT_VERSION
}

export function layoutVersionOf(node: SceneNode): number | undefined {
  return stacks(node.layoutMode) && !node.shrinksPastPadding
    ? PADDING_HOLDS_SIZE_LAYOUT_VERSION
    : undefined
}
