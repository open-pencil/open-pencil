import { shareVariableConsumptionMaps } from '#fig/node-change/variable/bindings'
import { isEqual, omit, omitBy } from 'es-toolkit'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import type { BoundPropertyClaim } from '../bindings/properties'
import { UNINHERITED_COMPONENT_FIELDS } from '../fields'
import { ownerAssignedProperties } from '../layers'
import { readOverrideKey, sameGuid, type InterpreterIndex } from '../source-index'
import { assignedSlotContent, symbolDataOf, type ComponentPropAssignment } from '../types'
import { componentKeys, type RootResolution } from './root'
import type { InstanceOccurrence } from './types'

type Sources = InterpreterIndex['sources']

/** The name an instance of this occurrence takes by default: its variant set's, for a variant. */
function defaultInstanceName(sources: Sources, occurrence: InstanceOccurrence): string | undefined {
  const source = sources.get(occurrence.sourceId)
  if (source?.type === 'INSTANCE') return occurrence.properties.name
  const parentGuid = source?.parentIndex?.guid
  const parent = parentGuid ? sources.get(guidToString(parentGuid)) : undefined
  return parent?.isStateGroup === true ? parent.name : occurrence.properties.name
}

/** What an occurrence expanded into: its component's root, or its own children. */
export interface Subtree {
  base: InstanceOccurrence | null
  children: InstanceOccurrence[]
  /** The component is gone; only the record itself remains addressable. */
  dangling?: true
}

function namesMissingSlotContent(sources: Sources, assignment: ComponentPropAssignment): boolean {
  const content = assignedSlotContent(assignment.varValue?.value)
  return !!content && !sources.has(guidToString(content))
}

/** Identity and provenance an occurrence inherits from the subtree it expands. */
function inheritedFromBase(
  sources: Sources,
  base: InstanceOccurrence | null
): Pick<
  InstanceOccurrence,
  | 'mainComponentId'
  | 'mainComponentOverrideKey'
  | 'propertyClaims'
  | 'variableBindingScales'
  | 'hasOwnName'
> {
  if (!base) {
    return {
      mainComponentId: null,
      mainComponentOverrideKey: undefined,
      propertyClaims: [],
      variableBindingScales: {},
      hasOwnName: false
    }
  }
  return {
    mainComponentId: base.mainComponentId ?? base.sourceId,
    mainComponentOverrideKey: base.mainComponentOverrideKey ?? base.overrideKey,
    propertyClaims: [...base.propertyClaims],
    variableBindingScales: { ...base.variableBindingScales },
    hasOwnName: sources.get(base.sourceId)?.type === 'INSTANCE' && base.hasOwnName
  }
}

export function markEffectsWrittenByInstance(occurrence: InstanceOccurrence): void {
  occurrence.scaleSavedInOwnEffectBindings = symbolDataOf(occurrence.properties)?.uniformScaleFactor
}

/** Fields that place a layer in its parent, which an instance keeps whatever it shows. */
const PLACEMENT_FIELDS = new Set<string>([
  'guid',
  'parentIndex',
  'type',
  'phase',
  'name',
  'overrideKey',
  'symbolData',
  'transform',
  'size',
  'horizontalConstraint',
  'verticalConstraint',
  'stackPositioning'
])

function placesLayer(field: string): boolean {
  return PLACEMENT_FIELDS.has(field) || field.startsWith('stackChild')
}

/**
 * The fields a swapped instance keeps from its record. A field its record holds as its first
 * component has it is no edit, so the replacement shows its own value there, as in Figma; a value
 * a property binding gives stays, and the fill goes with its style link whatever it is.
 */
function swappedRecordFields(
  source: NodeChange,
  raw: NodeChange,
  original: NodeChange | undefined,
  bound: ReadonlySet<string>
): NodeChange {
  const kept = omit(source, ['fillPaints', 'styleIdForFill'])
  if (!original) return kept
  const unedited = (value: unknown, field: string) =>
    !placesLayer(field) &&
    !bound.has(field) &&
    isEqual(value, Reflect.get(raw, field)) &&
    isEqual(Reflect.get(raw, field), Reflect.get(original, field))
  return omitBy(kept, unedited)
}

/**
 * The fields a record places over the subtree it expanded: all of them, or a swapped instance's
 * own edits and placement (`swappedRecordFields`).
 */
export function placedRecordFields(
  sources: Sources,
  raw: NodeChange,
  source: NodeChange,
  { effective }: RootResolution,
  { base }: Subtree,
  bindingClaims: readonly BoundPropertyClaim[]
): NodeChange {
  const original = raw.symbolData?.symbolID
  if (!base || !effective || sameGuid(original, effective) || source.type !== 'INSTANCE')
    return source
  const bound = new Set<string>(bindingClaims.map((claim) => claim.field))
  return swappedRecordFields(source, raw, original && sources.get(guidToString(original)), bound)
}

/** The occurrence a record places: its own fields over the subtree it expanded. */
export function createOccurrence(
  sources: Sources,
  id: string,
  raw: NodeChange,
  source: NodeChange,
  { effective, replaced, groups }: RootResolution,
  { base, children: expanded }: Subtree,
  bindingClaims: BoundPropertyClaim[],
  placed: NodeChange
): InstanceOccurrence {
  const original = raw.symbolData?.symbolID
  const [, sourceComponentOverrideKey] = componentKeys(sources, original)
  const occurrence: InstanceOccurrence = {
    sourceId: id,
    sourceComponentId: original,
    sourceComponentOverrideKey,
    ...inheritedFromBase(sources, base),
    bindingClaims,
    overrideKey: readOverrideKey(source.overrideKey),
    // The record is the top layer of its own root: its fields are placed state.
    properties: {
      // The component's look carries over; its identity and its place in its own parent do not.
      ...(base && omit(base.properties, UNINHERITED_COMPONENT_FIELDS)),
      ...placed,
      ...(effective && source.symbolData
        ? { symbolData: { ...source.symbolData, symbolID: effective } }
        : {}),
      ...shareVariableConsumptionMaps(base?.properties ?? {}, placed)
    },
    children: expanded
  }
  if (source.effects) {
    markEffectsWrittenByInstance(occurrence)
  }
  if (source.type === 'INSTANCE') {
    occurrence.properties.componentPropAssignments = groups
      .flatMap((g) => g.assignments)
      // A slot whose content frame is gone falls back to its component's content.
      .filter((assignment) => !namesMissingSlotContent(sources, assignment))
    occurrence.ownerAssignedProperties = ownerAssignedProperties(
      groups,
      (assignment) => !namesMissingSlotContent(sources, assignment)
    )
  }
  // A swapped instance without a name of its own takes the replacement's default name.
  if (base && replaced.length && !occurrence.hasOwnName)
    occurrence.properties.name = base.defaultInstanceName ?? base.properties.name
  occurrence.defaultInstanceName = defaultInstanceName(sources, occurrence)
  return occurrence
}
