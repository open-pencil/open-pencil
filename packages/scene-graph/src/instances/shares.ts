import type { SceneGraph } from '../graph'
import { relativeBasisSize, relativeSizeField, resolveRelativeSize } from '../layout/relative'
import type { LayoutSizingAxis } from '../layout/sizing'
import type { SceneNode } from '../types'

const SIZE_FIELD = { HORIZONTAL: 'width', VERTICAL: 'height' } as const

/**
 * An instance's size on each side that follows a share, of its component or its own, measured
 * against the instance's own parent or viewport rather than copied from the component, whose
 * share measures another basis.
 */
export function keepOwnShareSizes(
  graph: SceneGraph,
  updates: Partial<SceneNode>,
  instance: SceneNode
): void {
  for (const axis of ['HORIZONTAL', 'VERTICAL'] as const satisfies LayoutSizingAxis[]) {
    const size = SIZE_FIELD[axis]
    const field = relativeSizeField(axis)
    if (updates[size] === undefined) continue
    const share = field in updates ? updates[field] : instance[field]
    if (!share) continue
    const basis = relativeBasisSize(graph, { ...instance, ...updates }, axis, share.basis)
    if (basis !== undefined) updates[size] = resolveRelativeSize(share, basis)
  }
}
