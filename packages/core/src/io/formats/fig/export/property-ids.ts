import { partition } from 'es-toolkit'

import { parseGuidOrNull } from '@open-pencil/fig/node-change'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { GUID } from '@open-pencil/scene-graph/primitives'

import { assignVariableGuid } from './variables'

export function collectComponentPropertyIds(graph: SceneGraph): string[] {
  const ids = new Set<string>()
  for (const node of graph.getAllNodes()) {
    for (const definition of node.componentPropertyDefinitions) ids.add(definition.id)
    for (const reference of node.componentPropertyReferences) ids.add(reference.propertyId)
    for (const propertyId of Object.keys(node.componentPropertyAssignments)) ids.add(propertyId)
    for (const spec of node.variantPropSpecs) ids.add(spec.propDefId)
  }
  return [...ids]
}

/**
 * A property keeps the GUID it was read with, however large: Figma gives properties GUIDs past
 * 31 bits and reads them from a file or a paste, unlike a layer's. Records a save copies
 * unchanged, such as a set's saved definitions, name the property by that GUID. One that spells
 * no GUID, or that a layer or an earlier record already has, gets a new one. Writing into an
 * archive, it keeps that GUID too (`keepsTakenGuids`): records the write leaves alone name the
 * property by it, and Figma itself gives a property the GUID of a variable's mode. Both writers fill
 * the property GUIDs before they write a layer, those past 31 bits before they mint any GUID
 * (`partitionWholePropertyIds`), so nothing new takes a GUID a property keeps.
 */
export function assignComponentPropertyGuids(
  propertyIds: readonly string[],
  localIdCounter: { value: number },
  propertyIdToGuid: Map<string, GUID>,
  assignedGuidValues: Set<string>,
  nodeSourceGuidValues: Set<string>,
  { keepsTakenGuids = false } = {}
): void {
  for (const propertyId of propertyIds) {
    const kept = parseGuidOrNull(propertyId, { wholeParts: true })
    const isTaken = assignedGuidValues.has(propertyId) || nodeSourceGuidValues.has(propertyId)
    if (kept && (keepsTakenGuids || !isTaken)) {
      assignedGuidValues.add(propertyId)
      propertyIdToGuid.set(propertyId, kept)
      continue
    }
    const guid = assignVariableGuid(
      propertyId,
      localIdCounter,
      assignedGuidValues,
      nodeSourceGuidValues
    )
    propertyIdToGuid.set(propertyId, guid)
  }
}

/**
 * The property IDs that spell GUIDs past 31 bits, then the rest. A write assigns the first before
 * it mints any GUID: they lie beyond where the counter starts (`firstUnclaimedLocalId`), and no
 * canvas or variable keeps such a GUID. The rest follow variables, which keep a GUID both spell.
 */
export function partitionWholePropertyIds(propertyIds: readonly string[]) {
  return partition(
    propertyIds,
    (id) => parseGuidOrNull(id) === null && parseGuidOrNull(id, { wholeParts: true }) !== null
  )
}
