import {
  listingTwins,
  readBehaviour,
  readListingPart,
  withBehaviour,
  withListingPart,
  type Behaviour,
  type ListingPart
} from '@open-pencil/scene-graph/behaviours'

import { recordEdit } from '#core/editor/history/edit'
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
    const after = withBehaviour(owner, behaviour)
    const label = behaviourEditLabel(readBehaviour(owner), behaviour)
    recordEdit(ctx, { label, selection: 'keep' }, () =>
      ctx.graph.updateNode(ownerId, { pluginData: after })
    )
    ctx.requestRender()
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
      .map((layer) => ({ id: layer.id, pluginData: withListingPart(layer, part) }))
    if (!changes.length) return
    recordEdit(ctx, { label: 'Set listing role', selection: 'keep' }, () => {
      for (const { id, pluginData } of changes) ctx.graph.updateNode(id, { pluginData })
    })
    ctx.requestRender()
  }

  return {
    setBehaviour,
    setListingPart,
    ...createBehaviourCompletionActions(ctx, setBehaviour, variants)
  }
}
