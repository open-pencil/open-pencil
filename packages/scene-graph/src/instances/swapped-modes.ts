import { omit } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import {
  cloneInstanceOverrideState,
  deleteInstanceOverride,
  isPickedVariableMode,
  setInstanceOverride,
  variableModeOverrideField
} from './overrides'
import { enclosingInstanceOverrideFields } from './protection'

function claimedByEnclosingInstance(graph: SceneGraph, instance: SceneNode) {
  const claims = enclosingInstanceOverrideFields(graph, instance)
  return (collection: string) =>
    claims.some((fields) => fields.has(variableModeOverrideField(collection)))
}

export function modesOfSwappedInstance(
  graph: SceneGraph,
  instance: SceneNode,
  replaced: SceneNode | undefined,
  replacement: SceneNode
): Partial<SceneNode> {
  const claimedAbove = claimedByEnclosingInstance(graph, instance)
  const picked = (collection: string) =>
    isPickedVariableMode(instance.instanceOverrides, instance.id, instance.id, collection)
  const copied = Object.keys(instance.variableModes).filter(
    (collection) =>
      replaced?.variableModes[collection] === instance.variableModes[collection] &&
      !claimedAbove(collection) &&
      !picked(collection)
  )
  const own = omit(instance.variableModes, copied)
  const variableModes = { ...replacement.variableModes, ...own }
  const instanceOverrides = cloneInstanceOverrideState(instance.instanceOverrides)
  for (const collection of copied) {
    deleteInstanceOverride(
      instanceOverrides,
      instance.id,
      instance.id,
      variableModeOverrideField(collection)
    )
  }
  if (isEmptyObject(own)) {
    deleteInstanceOverride(instanceOverrides, instance.id, instance.id, 'variableModes')
  } else if (instance.instanceOverrides.self.has('variableModes')) {
    setInstanceOverride(instanceOverrides, instance.id, instance.id, 'variableModes', variableModes)
  }
  return { variableModes, instanceOverrides }
}
