import { omit } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { instanceMainComponent } from './main-component'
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

function copiedModes(
  instance: SceneNode,
  replaced: SceneNode | undefined,
  claimed: (collection: string) => boolean
): string[] {
  const picked = (collection: string) =>
    isPickedVariableMode(instance.instanceOverrides, instance.id, instance.id, collection)
  return Object.keys(instance.variableModes).filter(
    (collection) =>
      replaced?.variableModes[collection] === instance.variableModes[collection] &&
      !claimed(collection) &&
      !picked(collection)
  )
}

const NOTHING_CLAIMED = () => false

export function sourceWithEffectiveModes(
  graph: SceneGraph,
  source: SceneNode,
  target: SceneNode
): SceneNode {
  if (source.type !== 'INSTANCE' || target.type !== 'INSTANCE') {
    return source
  }
  const original = instanceMainComponent(graph, source)
  const effective = instanceMainComponent(graph, target)
  if (!original || !effective || original.id === effective.id) {
    return source
  }
  const own = omit(source.variableModes, copiedModes(source, original, NOTHING_CLAIMED))
  return { ...source, variableModes: { ...effective.variableModes, ...own } }
}

export function modesOfSwappedInstance(
  graph: SceneGraph,
  instance: SceneNode,
  replaced: SceneNode | undefined,
  replacement: SceneNode
): Partial<SceneNode> {
  const copied = copiedModes(instance, replaced, claimedByEnclosingInstance(graph, instance))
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
