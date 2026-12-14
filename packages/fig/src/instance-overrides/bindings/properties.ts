import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { sameGuid } from '../source-index'
import type {
  ComponentPropAssignment,
  ComponentPropDef,
  ComponentPropRef,
  ComponentPropValue
} from '../types'

/** Values belong to one component expansion, never a document-wide property map. */
export interface PropertyBinding {
  id: GUID
  value: ComponentPropValue
  origin: 'default' | 'assignment'
  /** Expansion depth of the owner that assigned the value; smaller is further out. */
  rank?: number
  /** The record that assigned the value. */
  ownerId?: string
  textAlias?: GUID
  /** Values this binding replaced, innermost first; claims may still address them. */
  superseded?: ComponentPropValue[]
}

export function assignmentValue(
  assignment: ComponentPropAssignment
): ComponentPropValue | undefined {
  const value = assignment.value
  if (
    value &&
    (value.boolValue !== undefined ||
      value.textValue !== undefined ||
      value.guidValue !== undefined ||
      value.textDataValue !== undefined)
  )
    return value
  const variable = assignment.varValue?.value
  if (variable?.symbolIdValue?.guid) return { guidValue: variable.symbolIdValue.guid }
  if (variable?.boolValue !== undefined) return { boolValue: variable.boolValue }
  if (variable?.textValue !== undefined) return { textValue: variable.textValue }
  if (variable?.textDataValue !== undefined) return { textDataValue: variable.textDataValue }
  if (variable?.slotContentIdValue) return { slotContentIdValue: variable.slotContentIdValue }
  return undefined
}

// Restrict this to missing or empty fallbacks. A literal may be an authored edit.
export function assignedTextAlias(assignment: ComponentPropAssignment) {
  const data = assignment.varValue
  if (data?.dataType !== 'ALIAS' || data.resolvedDataType !== 'TEXT_DATA') return undefined
  const value = assignment.value
  const text = value?.textValue
  if (value && (value.boolValue !== undefined || value.guidValue || value.slotContentIdValue))
    return undefined
  if ((typeof text === 'string' ? text : text?.characters) || value?.textDataValue?.characters)
    return undefined
  return data.value?.alias
}

export function instanceBindings(
  defaults: readonly PropertyBinding[],
  assignments: readonly ComponentPropAssignment[],
  rank?: number,
  ownerId?: string
): PropertyBinding[] {
  // Bindings are replaced, never changed in place, and applying one copies its value.
  const result = [...defaults]
  for (const assignment of assignments) {
    const textAlias = assignedTextAlias(assignment)?.guid
    const value = assignmentValue(assignment)
    if (!assignment.defID || (!value && !textAlias)) continue
    const binding: PropertyBinding = {
      id: assignment.defID,
      value: structuredClone(value ?? {}),
      ...(textAlias ? { textAlias } : {}),
      origin: 'assignment'
    }
    if (rank !== undefined) binding.rank = rank
    if (ownerId !== undefined) binding.ownerId = ownerId
    const index = result.findIndex((entry) => sameGuid(entry.id, binding.id))
    if (index === -1) {
      result.push(binding)
      continue
    }
    const previous = result[index]
    result[index] = {
      ...binding,
      superseded: [...(previous.superseded ?? []), structuredClone(previous.value)]
    }
  }
  return result
}

export function componentBindings(source: NodeChange): PropertyBinding[] {
  const definitions = source.componentPropDefs as ComponentPropDef[] | undefined
  return (definitions ?? []).flatMap((definition) =>
    definition.id && definition.initialValue
      ? [
          {
            id: definition.id,
            value: structuredClone(definition.initialValue),
            origin: 'default'
          }
        ]
      : []
  )
}

export interface BoundPropertyClaim {
  definitionId: GUID
  field: 'visible' | 'textData' | 'symbolData' | 'slotContent'
  origin: PropertyBinding['origin']
}

// Retain the property reference and fallback. The document binding pass resolves
// the effective occurrence's parameter once the placement mode is known.
function bindTextProperty(result: NodeChange, { id, value, textAlias }: PropertyBinding): boolean {
  const text =
    typeof value.textValue === 'string'
      ? value.textValue
      : (value.textValue?.characters ?? value.textDataValue?.characters)
  if (text !== undefined) {
    if (text !== result.textData?.characters) result.derivedTextData = undefined
    result.textData = { ...result.textData, characters: text }
  }
  const entries = result.parameterConsumptionMap?.entries
  if (textAlias && entries) {
    result.parameterConsumptionMap = {
      entries: entries.map((entry) => {
        const property = entry.variableData?.value?.propRefValue?.defId
        if (entry.variableField !== 'TEXT_DATA' || !property || !sameGuid(property, id))
          return entry
        return {
          ...entry,
          variableData: {
            dataType: 'ALIAS',
            resolvedDataType: 'STRING',
            value: { alias: { guid: textAlias } }
          }
        }
      })
    }
  }
  return text !== undefined || !!textAlias
}

export function bindSourceProperties(
  source: NodeChange,
  bindings: readonly PropertyBinding[],
  record?: (claim: BoundPropertyClaim, binding: PropertyBinding) => void
): NodeChange {
  // Bindings replace whole fields, never write into one, so the record's values are shared.
  const result = { ...source }
  const refs = source.componentPropRefs as
    | (ComponentPropRef & { isDeleted?: boolean })[]
    | undefined
  for (const ref of refs ?? []) {
    if (!ref.defID || ref.isDeleted) continue
    const binding = bindings.find((entry) => sameGuid(entry.id, ref.defID as GUID))
    if (!binding) continue
    const { value, origin } = binding
    const claim = (field: BoundPropertyClaim['field']): void => {
      record?.({ definitionId: structuredClone(binding.id), field, origin }, binding)
    }
    if (ref.componentPropNodeField === 'VISIBLE' && value.boolValue !== undefined) {
      result.visible = value.boolValue
      claim('visible')
    } else if (ref.componentPropNodeField === 'TEXT_DATA') {
      if (bindTextProperty(result, binding)) claim('textData')
    } else if (ref.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID' && value.guidValue) {
      result.symbolData = { ...result.symbolData, symbolID: value.guidValue }
      claim('symbolData')
    } else if (ref.componentPropNodeField === 'SLOT_CONTENT_ID' && value.slotContentIdValue) {
      // The record keeps its fields; the expansion reads the content from the claim's binding.
      claim('slotContent')
    }
  }
  return result
}
