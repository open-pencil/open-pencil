import {
  referencesVariable,
  VARIABLE_BINDING_FIELDS,
  VARIABLE_CONSUMPTION_MAPS,
  variableConsumptionEntries
} from '#fig/node-change/variable/bindings'
import { omit } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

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

function boundSizeFields(record: NodeChange): Set<string | undefined> {
  return new Set(
    variableConsumptionEntries(record)
      .filter(({ variableData }) => referencesVariable(variableData?.dataType))
      .map(({ variableField }) => variableField)
  )
}

// The file keeps the replaced layer's size; on an axis the replacement binds, its binding decides.
function sizedByReplacement(source: NodeChange, replacement: NodeChange): NodeChange {
  const kept = source.size
  const own = replacement.size
  if (!kept || !own) {
    return source
  }
  const bound = boundSizeFields(replacement)
  const scale = uniformScaleOf(source)
  return {
    ...source,
    size: {
      x: bound.has(VARIABLE_BINDING_FIELDS.width) ? own.x * scale : kept.x,
      y: bound.has(VARIABLE_BINDING_FIELDS.height) ? own.y * scale : kept.y
    }
  }
}

function swappedRootRecord(
  source: NodeChange,
  replaced: NodeChange | undefined,
  replacement: NodeChange
): NodeChange {
  const placed = sizedByReplacement(omit(source, REPLACED_PAINT_FIELDS), replacement)
  if (!replaced) {
    return placed
  }
  const fields = omit(placed, VARIABLE_CONSUMPTION_MAPS)
  const entries = ownVariableEntries(source, replaced)
  return entries.length ? { ...fields, parameterConsumptionMap: { entries } } : fields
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
  expanded: ExpandedComponent | undefined
): NodeChange {
  if (!expanded || source.type !== 'INSTANCE' || laidOutAround(raw, expanded)) {
    return source
  }
  const original = raw.symbolData?.symbolID
  return swappedRootRecord(
    source,
    original && sources.get(guidToString(original)),
    expanded.properties
  )
}
