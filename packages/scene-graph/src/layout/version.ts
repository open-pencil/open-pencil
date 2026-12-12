import type { SceneNode } from '../types'

export function isStackLayout(layoutMode: SceneNode['layoutMode']): boolean {
  return layoutMode === 'HORIZONTAL' || layoutMode === 'VERTICAL'
}

// Figma saves auto layout added to a frame with the current layout version.
export function layoutVersionChanges(
  node: SceneNode,
  changes: Partial<SceneNode>
): Partial<SceneNode> {
  const removesStack =
    changes.layoutMode !== undefined &&
    !isStackLayout(changes.layoutMode) &&
    !('shrinksPastPadding' in changes)
  return removesStack && node.shrinksPastPadding ? { shrinksPastPadding: false } : {}
}
