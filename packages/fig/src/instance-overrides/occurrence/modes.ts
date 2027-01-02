import { variableModeLayer } from '#fig/node-change/variable/maps'
import { parentIdOf } from '#fig/records/identity'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import type { PropertyLayer } from '../layers'
import { recordMatches, sameGuid, type InterpreterIndex } from '../source-index'
import { createBoundCollections } from './bound-collections'
import { modesWhereExpanded, rootClaimsWhereExpanded } from './swapped'
import type { InstanceOccurrence } from './types'

type ModesByCollection = ReadonlyMap<string, string>
type ModeLayer = ReadonlyMap<string, string | undefined>
type Sources = InterpreterIndex['sources']

interface ModeClaim {
  readonly path: readonly GUID[]
  readonly modes: ModeLayer
}

export interface ModeScope {
  readonly placed: ModesByCollection
  readonly descendantClaims: readonly ModeClaim[]
  readonly expandedComponent?: NodeChange
}

export interface SavedSizeUse {
  readonly pinsSize: boolean
}

const NO_MODES: ModesByCollection = new Map()
const NO_CLAIMS: readonly ModeClaim[] = []
const extractedModes = new WeakMap<object, ModeLayer>()
const documentModes = new WeakMap<Sources, Map<string, ModesByCollection>>()

function modesSetBy(holder: NodeChange | undefined): ModeLayer | undefined {
  const map = holder?.variableModeBySetMap
  if (!holder || typeof map !== 'object' || map === null) {
    return undefined
  }
  const known = extractedModes.get(map)
  if (known) {
    return known
  }
  const modes = variableModeLayer(holder)
  extractedModes.set(map, modes)
  return modes
}

function layered(base: ModesByCollection, ...layers: (ModeLayer | undefined)[]): ModesByCollection {
  const present = layers.filter((layer): layer is ModeLayer => !!layer?.size)
  if (present.length === 0) {
    return base
  }
  const modes = new Map(base)
  for (const [collection, mode] of present.flatMap((layer) => [...layer])) {
    const effective = mode ?? base.get(collection)
    if (effective) {
      modes.set(collection, effective)
    } else {
      modes.delete(collection)
    }
  }
  return modes
}

function documentOf(sources: Sources): Map<string, ModesByCollection> {
  const known = documentModes.get(sources)
  if (known) {
    return known
  }
  const created = new Map<string, ModesByCollection>()
  documentModes.set(sources, created)
  return created
}

function claimsOfOwner(claims: readonly PropertyLayer[]): ModeClaim[] {
  return claims.flatMap(({ path, props }) => {
    const modes = modesSetBy(props)
    return modes && path.length ? [{ path, modes }] : []
  })
}

function insideComponent(
  claims: readonly ModeClaim[],
  isComponentRoot: (segment: GUID) => boolean
): ModeClaim[] {
  return claims.flatMap((claim) => {
    const path = isComponentRoot(claim.path[0]) ? claim.path.slice(1) : claim.path
    return path.length ? [{ path, modes: claim.modes }] : []
  })
}

interface ClaimRouting {
  readonly ending: ModeLayer | undefined
  readonly continuing: readonly ModeClaim[]
  readonly passing: readonly ModeClaim[]
}

function outerFirstWins(layers: readonly ModeLayer[]): ModeLayer | undefined {
  if (layers.length < 2) {
    return layers[0]
  }
  const merged = new Map<string, string | undefined>()
  for (const [collection, mode] of layers.flatMap((layer) => [...layer])) {
    if (!merged.has(collection)) {
      merged.set(collection, mode)
    }
  }
  return merged
}

function routeClaims(claims: readonly ModeClaim[], record: NodeChange): ClaimRouting | undefined {
  const ending: ModeLayer[] = []
  const continuing: ModeClaim[] = []
  const passing: ModeClaim[] = []
  for (const claim of claims) {
    if (!recordMatches(record, claim.path[0])) {
      passing.push(claim)
    } else if (claim.path.length === 1) {
      ending.push(claim.modes)
    } else {
      const next = { path: claim.path.slice(1), modes: claim.modes }
      continuing.push(next)
      passing.push(next)
    }
  }
  if (ending.length === 0 && continuing.length === 0) {
    return undefined
  }
  return { ending: outerFirstWins(ending), continuing, passing }
}

export function createModeScopes(index: InterpreterIndex) {
  const { sources, variables } = index
  const byRecord = documentOf(sources)
  const collectionsUnder = createBoundCollections(index)

  const recordOf = (component: GUID | undefined): NodeChange | undefined =>
    component ? sources.get(guidToString(component)) : undefined

  const modesInDocument = (id: string): ModesByCollection => {
    const known = byRecord.get(id)
    if (known) {
      return known
    }
    const record = sources.get(id)
    const parentId = record ? parentIdOf(record) : undefined
    const inherited = parentId ? modesInDocument(parentId) : NO_MODES
    const component =
      record?.type === 'INSTANCE' ? recordOf(record.symbolData?.symbolID) : undefined
    const modes = layered(inherited, modesSetBy(record) ?? modesSetBy(component))
    byRecord.set(id, modes)
    return modes
  }

  const modeIn = (modes: ModesByCollection, collection: string): string | undefined =>
    modes.get(collection) ?? variables.defaultModes.get(collection)

  const differsFromDocument = (scope: ModeScope, source: NodeChange, id: string): boolean => {
    const laidOut = modesInDocument(id)
    if (scope.placed === laidOut) {
      return false
    }
    const bound = collectionsUnder(source)
    const swappedIn = scope.expandedComponent ? collectionsUnder(scope.expandedComponent) : bound
    const differsAt = (collection: string): boolean =>
      (bound.has(collection) || swappedIn.has(collection)) &&
      modeIn(scope.placed, collection) !== modeIn(laidOut, collection)
    return [...scope.placed.keys(), ...laidOut.keys()].some(differsAt)
  }

  const componentRootTest = (record: NodeChange, component: GUID) => {
    const savedComponent = record.symbolData?.symbolID
    const roots = [recordOf(component), recordOf(savedComponent)]
    return (segment: GUID): boolean =>
      sameGuid(segment, component) ||
      sameGuid(savedComponent, segment) ||
      roots.some((root) => root !== undefined && recordMatches(root, segment))
  }

  // The modes an instance claims on its own root apply to its expansion as they do to it.
  const rootClaimedModes = (
    record: NodeChange,
    component: GUID | undefined,
    ownClaims: readonly PropertyLayer[],
    isComponentRoot: (segment: GUID) => boolean
  ): ModeLayer[] => {
    const onRoot = ownClaims.filter(({ path }) => path.length === 1 && isComponentRoot(path[0]))
    if (onRoot.length === 0) {
      return []
    }
    const kept = rootClaimsWhereExpanded(sources, record, component, onRoot, isComponentRoot)
    return claimsOfOwner(kept).map(({ modes }) => modes)
  }

  return {
    atParentOf(id: string): ModeScope {
      const record = sources.get(id)
      const parentId = record ? parentIdOf(record) : undefined
      const placed = parentId ? modesInDocument(parentId) : NO_MODES
      return { placed, descendantClaims: NO_CLAIMS }
    },
    enter(
      scope: ModeScope,
      record: NodeChange,
      component: GUID | undefined,
      ownClaims: readonly PropertyLayer[]
    ): ModeScope {
      if (scope.expandedComponent === record) {
        return scope
      }
      const routing = scope.descendantClaims.length
        ? routeClaims(scope.descendantClaims, record)
        : undefined
      const expandedComponent = recordOf(component)
      // A swap whose replacement is missing leaves the layer's modes as the file keeps them.
      const replacement = expandedComponent ? component : undefined
      const own = modesSetBy(modesWhereExpanded(sources, record, replacement))
      const claimed = routing?.ending
      if (!component) {
        if (!own && !routing) {
          return scope
        }
        return {
          placed: layered(scope.placed, own, claimed),
          descendantClaims: routing?.passing ?? scope.descendantClaims
        }
      }
      const isComponentRoot = componentRootTest(record, component)
      const rootClaimed = rootClaimedModes(record, replacement, ownClaims, isComponentRoot)
      const claims = [...(routing?.continuing ?? NO_CLAIMS), ...claimsOfOwner(ownClaims)]
      return {
        placed: layered(
          scope.placed,
          own ?? modesSetBy(expandedComponent),
          ...rootClaimed,
          claimed
        ),
        descendantClaims: claims.length ? insideComponent(claims, isComponentRoot) : NO_CLAIMS,
        expandedComponent
      }
    },
    applySavedSize(
      occurrence: InstanceOccurrence,
      source: NodeChange,
      scope: ModeScope,
      { pinsSize }: SavedSizeUse
    ): void {
      if (source.type !== 'INSTANCE' || !source.size) {
        return
      }
      occurrence.properties.size = structuredClone(source.size)
      // The size the file keeps for the instance is its own content laid out, such as a hug
      // frame around longer text than its component's, which a sync with the component must
      // not replace.
      if (pinsSize && !differsFromDocument(scope, source, occurrence.sourceId)) {
        occurrence.derivedSize = structuredClone(source.size)
      }
    }
  }
}
