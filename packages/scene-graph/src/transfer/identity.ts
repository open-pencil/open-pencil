import type { SceneGraph } from '../graph'
import type { Variable, VariableCollection } from '../types'

export function variableIdentityReferences(
  variables: readonly Variable[],
  collections: readonly VariableCollection[],
  heldVariableIds: readonly string[] = []
) {
  return {
    variables: new Map(
      [...variables.map((variable) => variable.id), ...heldVariableIds].map((id) => [id, id])
    ),
    collections: new Map(collections.map((collection) => [collection.id, collection.id])),
    modes: new Map(
      collections.flatMap((collection) =>
        collection.modes.map((mode) => [mode.modeId, mode.modeId] as const)
      )
    )
  }
}

/** The target's library resources a transfer reuses, and the variables it adds to them. */
export interface HeldTransferResources {
  reused: { collections: string[]; variables: string[]; styles: string[] }
  joined: Array<{ collectionId: string; variableId: string }>
}

/**
 * The target's collections a plan reuses, each listing only the variables the plan adds to it,
 * as a plan's own collections list theirs, so the plan validates as one self-contained fragment.
 */
export function heldTransferCollections(
  target: SceneGraph,
  plan: HeldTransferResources
): VariableCollection[] {
  for (const id of plan.reused.variables)
    if (!target.variables.has(id)) throw new Error(`Missing reused transfer variable ${id}`)
  return plan.reused.collections.map((id) => {
    const collection = target.variableCollections.get(id)
    if (!collection) throw new Error(`Missing reused transfer collection ${id}`)
    return {
      ...structuredClone(collection),
      variableIds: plan.joined
        .filter((entry) => entry.collectionId === id)
        .map((entry) => entry.variableId)
    }
  })
}
