import { occurrenceScale } from '#fig/instance-overrides/bindings/variables'
import type { InstanceOccurrence } from '#fig/instance-overrides/occurrence/types'
import { sameGuid } from '#fig/instance-overrides/source-index'
import {
  derivedSymbolDataOf,
  symbolDataOf,
  type DerivedSymbolOverride,
  type SymbolOverride
} from '#fig/instance-overrides/types'
import { preserveFigmaPayloadBlobs } from '#fig/node-change/payload'
import { compact } from 'es-toolkit/array'
import { mapValues, pick, pickBy } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  instanceLayerSource,
  isInstanceLayerId,
  MISSING_COMPONENT_FIELDS,
  setLayerOverride,
  shownMissingComponentId
} from '@open-pencil/scene-graph/instances'
import { missingComponentSwap } from '@open-pencil/scene-graph/instances/overrides'

function lacksComponent({ properties, mainComponentId }: InstanceOccurrence): boolean {
  return (
    properties.type === 'INSTANCE' && mainComponentId === null && !!properties.symbolData?.symbolID
  )
}

export function missingComponentProps(occurrence: InstanceOccurrence): Partial<SceneNode> {
  return lacksComponent(occurrence)
    ? { componentId: null, componentScale: occurrenceScale(occurrence) }
    : {}
}

function isSaved(value: unknown): boolean {
  return Array.isArray(value) ? value.length > 0 : value !== undefined
}

function recordMissingComponentSwap(
  graph: SceneGraph,
  copy: SceneNode,
  { properties }: InstanceOccurrence
): void {
  const component = properties.symbolData?.symbolID
  const layer = instanceLayerSource(graph, copy)
  if (component && layer && !sameGuid(shownMissingComponentId(graph, layer), component)) {
    setLayerOverride(graph, copy, 'componentId', missingComponentSwap(component))
  }
}

/**
 * Keeps what the file says about a component it lacks, which a save writes back. A layer keeps
 * its record's fields, but for entries that address the instance itself, whose values its own
 * fields hold. A copy inside an instance has no record: its component layer keeps the fields,
 * and its owner the swap.
 */
export function keepMissingComponent(
  graph: SceneGraph,
  node: SceneNode,
  occurrence: InstanceOccurrence,
  blobs: Uint8Array[]
): void {
  if (!lacksComponent(occurrence)) {
    return
  }
  if (isInstanceLayerId(node.id)) {
    recordMissingComponentSwap(graph, node, occurrence)
    return
  }
  const { properties, sourceComponentId } = occurrence
  const symbolData = symbolDataOf(properties)
  const root = compact([sourceComponentId, symbolData?.symbolID])
  const isInside = ({ guidPath }: SymbolOverride | DerivedSymbolOverride): boolean => {
    const [first, ...below] = guidPath?.guids ?? []
    return below.length > 0 || !root.some((guid) => sameGuid(first, guid))
  }
  const saved = pickBy(
    {
      ...pick(properties, [...MISSING_COMPONENT_FIELDS]),
      symbolData: pickBy(
        { ...symbolData, symbolOverrides: symbolData?.symbolOverrides?.filter(isInside) },
        isSaved
      ),
      derivedSymbolData:
        properties.derivedSymbolData && derivedSymbolDataOf(properties).filter(isInside)
    },
    isSaved
  )
  node.source.fig.rawNodeFields = {
    ...node.source.fig.rawNodeFields,
    ...mapValues(saved, (value) => preserveFigmaPayloadBlobs(value, blobs))
  }
}
