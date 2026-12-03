import {
  listingTwins,
  readBehaviour,
  readListingPart,
  withBehaviour,
  withListingPart,
  type Behaviour,
  type ListingPart
} from '@open-pencil/scene-graph/behaviours'

import type { EditorContext } from '#core/editor/types'

import { createBehaviourCompletionActions } from './complete'

type VariantActions = Parameters<typeof createBehaviourCompletionActions>[2]

function behaviourEditLabel(before: Behaviour | null, after: Behaviour | null): string {
  if (!after) return 'Remove behaviour'
  return before ? 'Edit behaviour' : 'Add behaviour'
}

export function createBehaviourActions(ctx: EditorContext, variants: VariantActions) {
  /**
   * Set the behaviour a component or component set keeps, or remove it with null, as one undo
   * step. The panel composes the new behaviour; this only stores it.
   */
  function setBehaviour(ownerId: string, behaviour: Behaviour | null): void {
    const owner = ctx.graph.getNode(ownerId)
    if (!owner || (owner.type !== 'COMPONENT' && owner.type !== 'COMPONENT_SET')) return
    const before = structuredClone(owner.pluginData)
    const after = withBehaviour(owner, behaviour)
    const label = behaviourEditLabel(readBehaviour(owner), behaviour)
    const apply = (pluginData: typeof before) => {
      ctx.graph.updateNode(ownerId, { pluginData: structuredClone(pluginData) })
      ctx.requestRender()
    }
    apply(after)
    ctx.undo.push({ label, forward: () => apply(after), inverse: () => apply(before) })
  }

  /**
   * Mark a layer of a menu's or a select's listing as a group, label, or separator, or as an
   * item again with undefined, with the same layer in the set's other variants, as one undo step.
   */
  function setListingPart(nodeId: string, part: ListingPart | undefined): void {
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const changes = listingTwins(ctx.graph, node)
      .filter((layer) => readListingPart(layer) !== part)
      .map((layer) => ({
        id: layer.id,
        before: structuredClone(layer.pluginData),
        after: withListingPart(layer, part)
      }))
    if (!changes.length) return
    const apply = (side: 'before' | 'after') => {
      for (const change of changes)
        ctx.graph.updateNode(change.id, { pluginData: structuredClone(change[side]) })
      ctx.requestRender()
    }
    apply('after')
    ctx.undo.push({
      label: 'Set listing role',
      forward: () => apply('after'),
      inverse: () => apply('before')
    })
  }

  return {
    setBehaviour,
    setListingPart,
    ...createBehaviourCompletionActions(ctx, setBehaviour, variants)
  }
}
