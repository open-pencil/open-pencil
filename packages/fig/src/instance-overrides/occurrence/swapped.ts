import { TEXT_STYLE_FIELDS } from '#fig/node-change/style/lookup'
import {
  referencesVariable,
  VARIABLE_BINDING_FIELDS,
  VARIABLE_CONSUMPTION_MAPS,
  variableConsumptionEntries
} from '#fig/node-change/variable/bindings'
import { omit, omitBy } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import type { BoundPropertyClaim } from '../bindings/properties'
import { SCALED_FIELDS } from '../scale/layout'
import { sameGuid, type InterpreterIndex } from '../source-index'
import { uniformScaleOf } from '../types'
import type { InstanceOccurrence } from './types'

type Sources = InterpreterIndex['sources']

const REPLACED_PAINT_FIELDS = ['fillPaints', 'styleIdForFill'] as const

function ownVariableEntries(source: NodeChange, replaced: NodeChange) {
  const inherited = variableConsumptionEntries(replaced)
  return variableConsumptionEntries(source).filter(
    (entry) => !inherited.some((copy) => isEqual(copy, entry))
  )
}

function boundSizeFields(
  replacement: NodeChange,
  placedEntries: readonly VariableConsumptionEntry[]
): Set<string | undefined> {
  const placedFields = new Set(placedEntries.map(({ variableField }) => variableField))
  return new Set(
    variableConsumptionEntries(replacement)
      .filter(({ variableData }) => referencesVariable(variableData?.dataType))
      .map(({ variableField }) => variableField)
      .filter((field) => !placedFields.has(field))
  )
}

function sizedByReplacement(
  source: NodeChange,
  replacement: NodeChange,
  placedEntries: readonly VariableConsumptionEntry[]
): NodeChange {
  const savedSize = source.size
  const replacementSize = replacement.size
  if (!savedSize || !replacementSize) {
    return source
  }
  const axesReplacementBinds = boundSizeFields(replacement, placedEntries)
  const scale = uniformScaleOf(source)
  return {
    ...source,
    size: {
      x: axesReplacementBinds.has(VARIABLE_BINDING_FIELDS.width)
        ? replacementSize.x * scale
        : savedSize.x,
      y: axesReplacementBinds.has(VARIABLE_BINDING_FIELDS.height)
        ? replacementSize.y * scale
        : savedSize.y
    }
  }
}

function swappedRootRecord(
  source: NodeChange,
  replaced: NodeChange | undefined,
  replacement: NodeChange
): NodeChange {
  const entries = replaced
    ? ownVariableEntries(source, replaced)
    : [...variableConsumptionEntries(source)]
  const placed = sizedByReplacement(omit(source, REPLACED_PAINT_FIELDS), replacement, entries)
  if (!replaced) {
    return placed
  }
  const fields = omit(placed, VARIABLE_CONSUMPTION_MAPS)
  return entries.length ? { ...fields, parameterConsumptionMap: { entries } } : fields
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
  'stackPositioning',
  ...VARIABLE_CONSUMPTION_MAPS
])

const SCALED_LENGTHS = new Set<string>(SCALED_FIELDS)

/** The fields each style reference gives a layer, beside the fill, which a swap drops with it. */
const STYLE_VALUES: Record<string, readonly string[]> = {
  styleIdForStrokeFill: ['strokePaints'],
  styleIdForEffect: ['effects'],
  styleIdForGrid: ['layoutGrids'],
  styleIdForText: TEXT_STYLE_FIELDS
}

function placesLayer(field: string): boolean {
  return PLACEMENT_FIELDS.has(field) || field.startsWith('stackChild')
}

/**
 * Leaves out what a swapped record holds as the component it replaced has it: no edit, so the
 * replacement shows its own value there, as in Figma. A value a property binding gives stays, and
 * so does a length of a scaled record, which it saves in placed units rather than the component's,
 * and a value of a style the record changed, which comes with that style whatever it equals.
 */
function withoutUneditedCopies(
  placed: NodeChange,
  raw: NodeChange,
  replaced: NodeChange,
  bound: ReadonlySet<string>
): NodeChange {
  const scaled = uniformScaleOf(raw) !== 1
  const copied = (value: unknown, field: string) =>
    !placesLayer(field) &&
    !bound.has(field) &&
    !(scaled && SCALED_LENGTHS.has(field)) &&
    isEqual(value, Reflect.get(raw, field)) &&
    isEqual(Reflect.get(raw, field), Reflect.get(replaced, field))
  const restyled = new Set(
    Object.entries(STYLE_VALUES).flatMap(([reference, fields]) => {
      const value: unknown = Reflect.get(placed, reference)
      return value !== undefined && !copied(value, reference) ? fields : []
    })
  )
  return omitBy(placed, (value, field) => !restyled.has(field) && copied(value, field))
}

interface ExpandedComponent {
  component: GUID
  properties: NodeChange
}

export function expandedComponentOf(
  base: InstanceOccurrence | null,
  effective: GUID | undefined
): ExpandedComponent | undefined {
  return base && effective ? { component: effective, properties: base.properties } : undefined
}

export function laidOutAround(
  record: NodeChange,
  expanded: ExpandedComponent | undefined
): boolean {
  return !expanded || sameGuid(record.symbolData?.symbolID, expanded.component)
}

export function placedRootRecord(
  sources: Sources,
  raw: NodeChange,
  source: NodeChange,
  expanded: ExpandedComponent | undefined,
  bindingClaims: readonly BoundPropertyClaim[]
): NodeChange {
  if (!expanded || source.type !== 'INSTANCE' || laidOutAround(raw, expanded)) {
    return source
  }
  const original = raw.symbolData?.symbolID
  const replaced = original && sources.get(guidToString(original))
  const placed = swappedRootRecord(source, replaced, expanded.properties)
  if (!replaced) {
    return placed
  }
  const bound = new Set<string>(bindingClaims.map((claim) => claim.field))
  return withoutUneditedCopies(placed, raw, replaced, bound)
}
