import type { SceneNode } from '../types'
import { LENGTH_FIELDS } from './fields'

export function scaleVariableBindingUnits(node: SceneNode, factor: number): Partial<SceneNode> {
  const variableBindingScales = { ...node.variableBindingScales }
  const variableAssignmentScales = { ...node.variableAssignmentScales }
  for (const field of LENGTH_FIELDS) {
    if (field in node.boundVariables)
      variableBindingScales[field] = (variableBindingScales[field] ?? 1) * factor
    if (node.type === 'INSTANCE')
      variableAssignmentScales[field] = (variableAssignmentScales[field] ?? 1) * factor
  }
  return { variableBindingScales, variableAssignmentScales }
}
