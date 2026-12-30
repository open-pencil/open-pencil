import { omit, pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { isRecord } from '@open-pencil/std/records'

import type { SceneGraph } from '../graph'
import type { GUID } from '../primitives'
import type { SceneNode } from '../types'
import { getLayerOverride, instanceLayerLineage } from './addressing'
import { isInstanceLayerId } from './layer-ids'
import { swappedInMissingComponent } from './overrides'
import { isGuid } from './overrides/missing-swap'

/** What Figma derived for the layers of one component, which another component does not have. */
const DERIVED_FIELDS = ['derivedSymbolData', 'derivedSymbolDataLayoutVersion'] as const

export const MISSING_COMPONENT_FIELDS = [
  'symbolData',
  'componentPropAssignments',
  ...DERIVED_FIELDS
] as const

type SavedInstanceFields = Partial<Record<(typeof MISSING_COMPONENT_FIELDS)[number], unknown>>

/**
 * What the file a layer was read from says about the component it shows, which that file lacks:
 * a library's component nobody copied in. The fields count only while the layer is an instance
 * without a component, so swapping, detaching, and undoing either need not touch them.
 */
function savedInstanceFields(node: SceneNode): SavedInstanceFields {
  return node.type === 'INSTANCE' && node.componentId === null
    ? pick(node.source.fig.rawNodeFields, [...MISSING_COMPONENT_FIELDS])
    : {}
}

export function savedMissingComponentId(node: SceneNode): GUID | undefined {
  const { symbolData } = savedInstanceFields(node)
  return isRecord(symbolData) && isGuid(symbolData.symbolID) ? symbolData.symbolID : undefined
}

/**
 * The GUID of the missing component an instance shows: the one its owner swapped in, or else the
 * one the layer it copies shows, down to the component layer whose record names it.
 */
export function shownMissingComponentId(graph: SceneGraph, instance: SceneNode): GUID | undefined {
  for (const layer of [instance, ...instanceLayerLineage(graph, instance)]) {
    if (layer.type !== 'INSTANCE' || layer.componentId !== null) {
      return undefined
    }
    const swappedIn = swappedInMissingComponent(getLayerOverride(graph, layer, 'componentId'))
    if (swappedIn) {
      return swappedIn
    }
    if (!isInstanceLayerId(layer.id)) {
      return savedMissingComponentId(layer)
    }
  }
  return undefined
}

export function showNoComponent(graph: SceneGraph, copy: SceneNode): void {
  for (const layer of graph.getChildren(copy.id)) {
    graph.deleteNode(layer.id)
  }
  graph.updateNode(copy.id, { componentId: null })
}

/**
 * The source metadata a copy inside an instance needs once it stands on its own to keep naming
 * the missing component it shows, or undefined when it shows none. Property values set on the
 * copy itself replace the ones the file saved.
 */
export function adoptedMissingComponent(
  graph: SceneGraph,
  copy: SceneNode
): SceneNode['source'] | undefined {
  if (!isInstanceLayerId(copy.id)) {
    return undefined
  }
  const symbolID = shownMissingComponentId(graph, copy)
  if (!symbolID) {
    return undefined
  }
  const layer = instanceLayerLineage(graph, copy).find(({ id }) => !isInstanceLayerId(id))
  const saved = layer ? savedInstanceFields(layer) : {}
  const isSwapped = !layer || !isEqual(symbolID, savedMissingComponentId(layer))
  const hasOwnValues =
    !layer ||
    layer.source.editedFields.includes('componentPropertyAssignments') ||
    !isEqual(copy.componentPropertyAssignments, layer.componentPropertyAssignments)
  const kept = omit(saved, [
    ...(isSwapped ? DERIVED_FIELDS : []),
    ...(hasOwnValues ? (['componentPropAssignments'] as const) : [])
  ])
  const symbolData = { ...(isRecord(saved.symbolData) ? saved.symbolData : {}), symbolID }
  const { source } = copy
  const rawNodeFields = {
    ...source.fig.rawNodeFields,
    ...structuredClone({ ...kept, symbolData })
  }
  return { ...source, fig: { ...source.fig, rawNodeFields } }
}
