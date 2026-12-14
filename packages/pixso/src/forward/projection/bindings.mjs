import { ok } from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'

import { variableConsumptionEntries } from '@open-pencil/fig/node-change'
import { guidToString as id } from '@open-pencil/kiwi/fig/guid'

const bindingFields = new Set(['VISIBLE', 'TEXT_DATA', 'OVERRIDDEN_SYMBOL_ID', 'SLOT_CONTENT_ID'])
const gridBindings = { GRID_COLUMN_GAP: 'STACK_SPACING', GRID_ROW_GAP: 'STACK_COUNTER_SPACING' }
const linearBindings = { STACK_SPACING: 'GRID_COLUMN_GAP', STACK_COUNTER_SPACING: 'GRID_ROW_GAP' }

export function indexDefaultSlotOwners(byId, mappings) {
  const helperOwners = new Map()
  for (const row of mappings) {
    if (row.kind !== 'default') continue
    const helper = byId.get(id(row.generatedComponentGuid))
    const frame = byId.get(id(row.sourceSlotGuid))
    ok(
      helper?.type === 'SYMBOL' &&
        !helperOwners.has(helper) &&
        frame?.type === 'INSTANCE' &&
        same(frame.symbolData?.symbolID, helper.guid)
    )
    ok(hasReference(frame, 'OVERRIDDEN_SYMBOL_ID', row.defID))
    helperOwners.set(helper, frame)
  }
  return helperOwners
}

function hasReference(holder, field, defID) {
  return holder.componentPropRefs?.some(
    (r) => !r.isDeleted && r.componentPropNodeField === field && same(r.defID, defID)
  )
}

function projectPropertyBinding(record, entry) {
  const { source, document, mapped, bad } = record
  const k = entry.variableField
  const ref = entry.variableData.value?.propRefValue?.defId
  // Materialized references, including the swap strategy, carry these bindings.
  const holder = document.helperOwners.get(source) ?? source
  const field = k === 'SLOT_CONTENT_ID' && holder.type === 'INSTANCE' ? 'OVERRIDDEN_SYMBOL_ID' : k
  const mirrored =
    holder === source ||
    variableConsumptionEntries(holder).some((candidate) => same(candidate, entry))
  if (mirrored && hasReference(holder, field, ref))
    mapped((holder === source ? 'property-binding.' : 'duplicated-helper-binding.') + field)
  else bad('unmatched-binding.' + k)
}

export function projectBindings(record) {
  const { source, grid, put, mapped, limit } = record
  if (!source.variableConsumptionMap && !source.parameterConsumptionMap) return
  const entries = []
  const inputs = variableConsumptionEntries(source)
  for (const entry of inputs) {
    const k = entry.variableField
    if (grid && Object.hasOwn(linearBindings, k)) {
      const native = inputs.find((candidate) => candidate.variableField === linearBindings[k])
      if (native) {
        if (!same(native.variableData, entry.variableData)) limit('inactive-linear-binding')
        continue
      }
    }
    if (bindingFields.has(k) && entry.variableData?.dataType === 'PROP_REF') {
      projectPropertyBinding(record, entry)
    } else if (Object.hasOwn(gridBindings, k)) {
      const variableField = gridBindings[k]
      if (grid) {
        entries.push({ ...entry, variableField })
        mapped(k)
      } else if (
        !inputs.some(
          (r) => r.variableField === variableField && same(r.variableData, entry.variableData)
        )
      ) {
        limit('inactive-grid-binding')
      }
    } else entries.push(entry)
  }
  if (entries.length || source.variableConsumptionMap) put('variableConsumptionMap', { entries })
}
