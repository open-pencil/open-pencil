import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'

type ParameterMap = NodeChange['parameterConsumptionMap']

function isPropertyTextTypedAsString({
  variableField,
  variableData
}: VariableConsumptionEntry): boolean {
  return (
    variableField === 'TEXT_DATA' &&
    variableData?.dataType === 'PROP_REF' &&
    variableData.resolvedDataType === 'STRING'
  )
}

/**
 * Whether a layer binds its text to a component property as OpenPencil up to 0.19 wrote it: as a
 * string, with which Figma (desktop 126) shows the main component's text whatever an instance sets.
 */
export function bindsPropertyTextAsString(parameters: ParameterMap): boolean {
  return parameters?.entries?.some(isPropertyTextTypedAsString) ?? false
}

export function withFigmaTextBinding(record: NodeChange): NodeChange {
  const entries = record.parameterConsumptionMap?.entries?.map((entry) =>
    isPropertyTextTypedAsString(entry)
      ? { ...entry, variableData: { ...entry.variableData, resolvedDataType: 'TEXT_DATA' } }
      : entry
  )
  return { ...record, parameterConsumptionMap: { ...record.parameterConsumptionMap, entries } }
}
