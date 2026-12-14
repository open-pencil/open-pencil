import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'

import type { SlotReport, VerifiedInactive } from './fig-slots.mjs'

export function verifyInactiveSlotCaches(
  message: { nodeChanges: NodeChange[] },
  errors: readonly unknown[]
): Promise<VerifiedInactive>
export function completeSlotInstanceCaches(
  message: { nodeChanges: NodeChange[] },
  slots: SlotReport,
  computeLayout: (graph: SceneGraph, frameId: string) => void
): Promise<{ changedValues: number }>
