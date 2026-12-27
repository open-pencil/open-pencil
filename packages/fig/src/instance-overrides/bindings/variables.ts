import {
  entryNamesVariable,
  mergeVariableConsumptionMaps,
  variableConsumptionEntries,
  numericVariableAssignmentScales,
  referencesVariable,
  VARIABLE_BINDING_FIELDS_INVERSE
} from '#fig/node-change/variable/bindings'
import { linearVariableExpression } from '#fig/node-change/variable/expression'

import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { setLayerOverride } from '@open-pencil/scene-graph/instances'
import { bindingOverrideField } from '@open-pencil/scene-graph/instances/overrides'

import type { InstanceOccurrence } from '../occurrence/types'
import { uniformScaleOf } from '../types'

export function occurrenceScale(occurrence: InstanceOccurrence): number {
  return occurrence.layoutScale ?? 1
}

export function occurrenceAssignmentScales(occurrence: InstanceOccurrence): Record<string, number> {
  return numericVariableAssignmentScales(
    occurrence.mainComponentId !== null ? occurrenceScale(occurrence) : 1
  )
}

function keepEntryOfUnheldVariable(
  graph: SceneGraph,
  target: SceneNode,
  field: string,
  entry: VariableConsumptionEntry
): void {
  const variableId = target.boundVariables[field]
  if (!variableId || graph.variables.has(variableId) || !entryNamesVariable(entry, variableId)) {
    return
  }
  const raw = target.source.fig.rawNodeFields
  target.source.fig.rawNodeFields = {
    ...raw,
    ...mergeVariableConsumptionMaps(raw, { parameterConsumptionMap: { entries: [entry] } })
  }
}

export function recordVariableBindingClaims(
  graph: SceneGraph,
  target: SceneNode,
  patch: NodeChange
): void {
  for (const entry of variableConsumptionEntries(patch)) {
    // A literal font style takes the place of the component's binding, which a sync would restore.
    const literalStyle = entry.variableData?.dataType === 'FONT_STYLE'
    if (entry.variableData && !literalStyle && !referencesVariable(entry.variableData)) continue
    const field = entry.variableField && VARIABLE_BINDING_FIELDS_INVERSE[entry.variableField]
    if (!field) continue
    setLayerOverride(
      graph,
      target,
      bindingOverrideField(field),
      target.boundVariables[field] ?? null
    )
    setLayerOverride(graph, target, 'boundVariables')
    keepEntryOfUnheldVariable(graph, target, field, entry)
  }
}

/** New declarations enter the current owner's pre-scale space, not the target's old space. */
export function declareSourceVariableBindingUnits(
  target: InstanceOccurrence,
  source: NodeChange
): void {
  const scale = uniformScaleOf(source)
  declareVariableBindingUnits(target, source, scale)
}

export function declareVariableBindingUnits(
  target: InstanceOccurrence,
  patch: NodeChange,
  ownScale = 1
): void {
  for (const entry of variableConsumptionEntries(patch)) {
    const field = entry.variableField && VARIABLE_BINDING_FIELDS_INVERSE[entry.variableField]
    if (!field) continue
    target.variableBindingScales ??= {}
    const expression = linearVariableExpression(entry.variableData)
    const multiplier = expression?.reference ? expression.multiplier : 1
    const unit = field === 'opacity' ? 0.01 : 1
    const expressionInPlacedUnits =
      entry.variableData?.value?.expressionValue && field !== 'opacity' && field !== 'rotation'
    target.variableBindingScales[field] =
      (multiplier * unit) / (expressionInPlacedUnits ? ownScale : 1)
  }
}
