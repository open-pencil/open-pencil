import { cssFormulaSource, variableCSSNames, variableUnit } from '@open-pencil/dom-css/export'
import type { SceneGraph, TokenExpression, VariableValue } from '@open-pencil/scene-graph'
import { trimCSSWhitespace } from '@open-pencil/scene-graph/css'
import { parseVariableFormula, VariableFormulaError } from '@open-pencil/scene-graph/variables'

/**
 * What CSS written for a token's mode makes of it. Arithmetic a formula computes, such as
 * `calc(var(--space) * 2 + 4px)`, becomes the mode's formula, which the canvas evaluates and
 * Figma keeps. Anything else, such as `clamp()` or `vw`, stays an expression CSS alone reads,
 * beside the value the canvas draws. Empty CSS clears the expression.
 */
export type TokenCSSValue =
  | { kind: 'formula'; value: VariableValue }
  | { kind: 'expression'; expression: TokenExpression | undefined }

export function tokenCSSValue(
  graph: SceneGraph,
  variableId: string,
  modeId: string,
  css: string
): TokenCSSValue | undefined {
  const variable = graph.variables.get(variableId)
  if (!variable) return undefined
  const text = trimCSSWhitespace(css)
  if (!text) return { kind: 'expression', expression: undefined }
  const byName = new Map(
    [...variableCSSNames(graph.getLiveVariables())].map(([id, name]) => [
      name,
      graph.variables.get(id)
    ])
  )
  const source =
    variable.type === 'FLOAT'
      ? cssFormulaSource(text, variableUnit(variable), (name) => byName.get(name))
      : undefined
  if (source) {
    try {
      return {
        kind: 'formula',
        value: parseVariableFormula(graph, variableId, modeId, source).value
      }
    } catch (error) {
      // A formula that does not check, such as one referring to itself, stays CSS.
      if (!(error instanceof VariableFormulaError)) throw error
    }
  }
  const value = variable.valuesByMode[modeId]
  return {
    kind: 'expression',
    expression: typeof value === 'number' ? { css: text, resolved: value } : { css: text }
  }
}
