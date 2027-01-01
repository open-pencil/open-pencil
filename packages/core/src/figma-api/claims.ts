import type { SceneGraph } from '@open-pencil/scene-graph'
import { claimSlotContent, claimTurnsLayers, type SlotScope } from '@open-pencil/scene-graph/slots'

/** An edit that may only change properties reached a slot whose claim turns layers into others. */
export class SlotClaimError extends Error {
  constructor() {
    super('The first edit of this slot turns the components it shows into instances')
    this.name = 'SlotClaimError'
  }
}

const propertyEdits = new WeakSet<SceneGraph>()

/**
 * Runs an edit that may only change properties. It fails with a `SlotClaimError` before it claims
 * a slot in a way that changes more than that.
 */
export function runPropertyEdit<T>(graph: SceneGraph, edit: () => T): T {
  propertyEdits.add(graph)
  try {
    return edit()
  } finally {
    propertyEdits.delete(graph)
  }
}

/** Makes a slot's content its instance's own for an edit through the plugin API or a tool. */
export function claimSlot(graph: SceneGraph, scope: Extract<SlotScope, { kind: 'slot' }>): void {
  if (propertyEdits.has(graph) && claimTurnsLayers(graph, scope)) {
    throw new SlotClaimError()
  }
  claimSlotContent(graph, scope)
}
