import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { instanceLayerSource, overriddenFields } from '@open-pencil/scene-graph/instances'
import { variableModeOverrideCollection } from '@open-pencil/scene-graph/instances/overrides'

import type { FigVariableModeMap } from '../variable/maps'
import { parseGuidOrNull, type KiwiNodeChange, type SceneNodeToKiwiContext } from './context'

type VariableModeEntry = NonNullable<FigVariableModeMap['entries']>[number]
type ModeContext = Pick<SceneNodeToKiwiContext, 'graph' | 'varIdToGuid' | 'modeIdToGuid'>

function modeEntry(
  context: ModeContext,
  collectionId: string,
  modeId: string | undefined
): VariableModeEntry[] {
  const collectionGuid = context.varIdToGuid?.get(collectionId) ?? parseGuidOrNull(collectionId)
  if (!collectionGuid) {
    return []
  }
  if (modeId === undefined) {
    return [{ variableSetID: { guid: collectionGuid } }]
  }
  const modeGuid = context.modeIdToGuid?.get(modeId) ?? parseGuidOrNull(modeId)
  return modeGuid ? [{ variableSetID: { guid: collectionGuid }, variableModeID: modeGuid }] : []
}

function setsOwnModes(graph: SceneGraph, node: SceneNode): boolean {
  return node.type !== 'INSTANCE' || overriddenFields(graph, node).has('variableModes')
}

export function applyVariableModes(
  context: ModeContext,
  node: SceneNode,
  record: KiwiNodeChange
): void {
  if (!setsOwnModes(context.graph, node)) {
    return
  }
  const entries = Object.entries(node.variableModes).flatMap(([collectionId, modeId]) =>
    modeEntry(context, collectionId, modeId)
  )
  if (entries.length > 0 || node.type === 'INSTANCE') {
    record.variableModeBySetMap = { entries }
  }
}

/** The layer a copy shows before its overrides, or the component an instance shows. */
function sourceLayer(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  const source = instanceLayerSource(graph, layer)
  if (source) return source
  return layer.componentId ? graph.getNode(layer.componentId) : undefined
}

export function claimedVariableModes(
  context: ModeContext,
  layer: SceneNode
): { entries: VariableModeEntry[] } {
  const modes = layer.variableModes
  const sourceModes = sourceLayer(context.graph, layer)?.variableModes ?? {}
  const recorded = [...overriddenFields(context.graph, layer)].flatMap(
    (field) => variableModeOverrideCollection(field) ?? []
  )
  const changed = [...Object.keys(modes), ...Object.keys(sourceModes)].filter(
    (collectionId) => modes[collectionId] !== sourceModes[collectionId]
  )
  const claimed = new Set([...recorded, ...changed])
  return {
    entries: [...claimed].flatMap((collectionId) =>
      modeEntry(context, collectionId, modes[collectionId])
    )
  }
}
