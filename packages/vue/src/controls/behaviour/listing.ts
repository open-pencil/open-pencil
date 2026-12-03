import { listingPlace, type ListingPart } from '@open-pencil/scene-graph/behaviours'

import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

import type { ListingRoleControl } from './types'

/**
 * What the selected layer is in a dropdown menu's or select's listing, when it is a child of the
 * slot the control lists, or of a group there, in its main component; and the edit that changes
 * it in one undo step.
 */
export function useListingRole() {
  const editor = useEditor()
  const control = useSceneComputed<ListingRoleControl | null>(() => {
    const nodes = editor.getSelectedNodes()
    const place = nodes.length === 1 ? listingPlace(editor.graph, nodes[0]) : undefined
    return place ? { nodeId: nodes[0].id, kind: place.kind, role: place.part } : null
  })

  return {
    role: control,
    /** Make the layer a group, label, or separator, or an item again. */
    setRole: (role: ListingPart | 'item') => {
      const current = control.value
      if (current) editor.setListingPart(current.nodeId, role === 'item' ? undefined : role)
    }
  }
}
