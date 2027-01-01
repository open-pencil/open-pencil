import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import type { ComponentPropRef } from '../instance-overrides/types'

export interface FigPropertyRename {
  guid: GUID
  guidByReplacedId: ReadonlyMap<string, GUID>
}

type Renamed = (id: GUID | undefined) => GUID | undefined

function renamedReferences(record: NodeChange, renamed: Renamed): Partial<NodeChange> {
  const references = (record.componentPropRefs ?? []) as ComponentPropRef[]
  if (!references.some(({ defID }) => renamed(defID))) {
    return {}
  }
  return {
    componentPropRefs: references.map((reference) => ({
      ...reference,
      defID: renamed(reference.defID) ?? reference.defID
    }))
  }
}

const namedProperty = (entry: VariableConsumptionEntry) =>
  entry.variableData?.value?.propRefValue?.defId

function renamedParameter(entry: VariableConsumptionEntry, renamed: Renamed) {
  const defId = renamed(namedProperty(entry))
  if (!defId) {
    return entry
  }
  const { variableData } = entry
  return {
    ...entry,
    variableData: { ...variableData, value: { ...variableData?.value, propRefValue: { defId } } }
  }
}

function renamedParameters(record: NodeChange, renamed: Renamed): Partial<NodeChange> {
  const entries = record.parameterConsumptionMap?.entries ?? []
  if (!entries.some((entry) => renamed(namedProperty(entry)))) {
    return {}
  }
  return {
    parameterConsumptionMap: {
      ...record.parameterConsumptionMap,
      entries: entries.map((entry) => renamedParameter(entry, renamed))
    }
  }
}

export function withRenamedProperties(
  record: NodeChange,
  guidByReplacedId: FigPropertyRename['guidByReplacedId']
): NodeChange {
  const renamed: Renamed = (id) => id && guidByReplacedId.get(guidToString(id))
  const fields = {
    ...renamedReferences(record, renamed),
    ...renamedParameters(record, renamed)
  }
  return Object.keys(fields).length > 0 ? { ...record, ...fields } : record
}
