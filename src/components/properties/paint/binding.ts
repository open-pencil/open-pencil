import type { Color } from '@open-pencil/scene-graph/primitives'
import type {
  BindingMutationSource,
  BindingTarget
} from '@open-pencil/vue/controls/binding-provider'
import type { BindableValueActions } from '@open-pencil/vue/primitives/BindableValue'

export type PaintBindingKind = 'fills' | 'strokes'

export function paintBindingTargets(
  nodeIds: string[],
  kind: PaintBindingKind,
  index: number
): BindingTarget[] {
  return nodeIds.map((nodeId) => ({ nodeId, path: `${kind}/${index}/color` }))
}

export function applyPaintMutation(
  actions: BindableValueActions<Color>,
  flush: () => void,
  update: () => void,
  source: BindingMutationSource = 'edit'
): boolean {
  flush()
  if (!actions.beginMutation(source)) return false
  update()
  return true
}

/**
 * Moves the picture of a cropped paint, which leaves the paint's colour binding alone: one that
 * refuses edits, such as an unresolved one, does not stop it.
 */
export function applyCropMutation(
  actions: BindableValueActions<Color>,
  flush: () => void,
  update: () => void
) {
  if (!applyPaintMutation(actions, flush, update, 'geometry')) update()
}

export function commitPaintMutation(actions: BindableValueActions<Color>) {
  actions.commitMutation()
}

export function cancelPaintMutation(actions: BindableValueActions<Color>) {
  actions.cancelMutation()
}
