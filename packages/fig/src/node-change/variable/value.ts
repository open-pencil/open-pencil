import * as v from 'valibot'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import type {
  SceneGraph,
  VariableColorExpression,
  VariableFormulaNode,
  VariableValue
} from '@open-pencil/scene-graph'
import {
  foldFormula,
  formulaTypeOf,
  formulaValueType,
  inferFormulaType,
  isEasing,
  isUnsupportedVariableValue,
  MAX_FORMULA_DEPTH,
  variableColorExpressionSchema,
  variableFormulaSchema
} from '@open-pencil/scene-graph/variables'

import { safeColor } from '../paint'
import { variableAlias } from './bindings'
import { easingFromKiwi, easingToKiwi } from './easing'
import { figmaFormulaFunction, formulaOperatorOfFigmaFunction } from './formula'
import { mapUnsupportedExpressionReferences, unsupportedExpressionData } from './unsupported'

/** The variable a reference names, or undefined for one the document lacks. */
export type VariableResolver = (reference: NodeChange['variableSetID']) => string | undefined

export class UnsupportedExpressionError extends Error {
  override name = 'UnsupportedExpressionError'
}

/** The value a record's variable data holds; throws for one that cannot be read. */
export function variableValueFromKiwi(
  entry: VariableDataEntry,
  resolve: VariableResolver,
  depth = 0
): VariableValue {
  if (depth > MAX_FORMULA_DEPTH) throw new Error('Variable expression is too deeply nested')
  const { value, dataType, resolvedDataType } = entry
  if (!value) throw new Error('Missing variable value')
  const type = dataType ?? resolvedDataType
  if (type === 'ALIAS') {
    const aliasId = resolve(value.alias)
    if (!aliasId) throw new Error('Unresolved variable alias')
    return { aliasId }
  }
  if (type === 'COLOR' && value.colorValue) return structuredClone(value.colorValue)
  if (type === 'BOOLEAN' && value.boolValue !== undefined) return value.boolValue
  if (type === 'STRING' && value.textValue !== undefined) return value.textValue
  if (type === 'FLOAT' && value.floatValue !== undefined) return value.floatValue
  if (type === 'EASING' && value.easingValue) return easingFromKiwi(value.easingValue)
  if (type === 'EXPRESSION') return expressionValue(entry, resolve, depth)
  throw new Error(`Unsupported variable value ${type}`)
}

function expressionValue(
  entry: VariableDataEntry,
  resolve: VariableResolver,
  depth: number
): VariableValue {
  const value = entry.value
  if (!value) throw new Error('Missing expression')
  if (value.expressionValue?.expressionFunction === 'COMPOSE_COLOR')
    return colorExpression(entry, resolve)
  const expression = value.expressionValue
  const operator = formulaOperatorOfFigmaFunction(expression?.expressionFunction)
  if (!operator) {
    if (!expression?.expressionFunction) throw new Error('Missing variable expression function')
    throw new UnsupportedExpressionError(
      `Unsupported variable expression ${expression.expressionFunction}`
    )
  }
  const operands = (expression?.expressionArguments ?? []).map((arg) => {
    // A formula needs every variable it uses; one the document lacks keeps the file's tree.
    if ((arg.dataType ?? arg.resolvedDataType) === 'ALIAS' && !resolve(arg.value?.alias))
      throw new UnsupportedExpressionError(`${operator} uses a variable this document lacks`)
    return formulaOperand(variableValueFromKiwi(arg, resolve, depth + 1))
  })
  const node = { operator, operands }
  // Figma writes the result type; a formula of references alone would otherwise leave it open.
  const written = v.safeParse(
    v.picklist(['FLOAT', 'BOOLEAN', 'STRING', 'COLOR']),
    entry.resolvedDataType
  )
  const formula = v.safeParse(variableFormulaSchema, {
    expression: 'FORMULA',
    type: written.success ? written.output : inferredType(node),
    value: node
  })
  // Operands Figma itself would not resolve are kept as written rather than refused.
  if (!formula.success) throw new UnsupportedExpressionError(`Invalid ${operator} expression`)
  return formula.output
}

function inferredType(node: VariableFormulaNode) {
  try {
    return inferFormulaType(node)
  } catch {
    return undefined
  }
}

/** An operand as a formula holds it; a color expression or an easing is not one it can. */
function formulaOperand(operand: VariableValue): VariableFormulaNode {
  if (isEasing(operand)) throw new UnsupportedExpressionError('Formulas do not use easings')
  if (typeof operand !== 'object' || !('expression' in operand)) return operand
  if (operand.expression === 'FORMULA') return operand.value
  throw new UnsupportedExpressionError(`Unsupported nested ${operand.expression} expression`)
}

function colorExpression(
  entry: VariableDataEntry,
  resolve: VariableResolver
): VariableColorExpression {
  const expression = entry.value?.expressionValue
  const args = expression?.expressionArguments
  if (expression?.expressionFunction !== 'COMPOSE_COLOR' || args?.length !== 2)
    throw new UnsupportedExpressionError(
      `Unsupported variable expression ${expression?.expressionFunction}`
    )
  // Only literal or alias operands are supported; other functions must not be flattened.
  if (args.some((arg) => arg.dataType === 'EXPRESSION'))
    throw new UnsupportedExpressionError('Unsupported nested color expression')
  const color = variableValueFromKiwi(args[0], resolve)
  const opacity = variableValueFromKiwi(args[1], resolve)
  return v.parse(variableColorExpressionSchema, { expression: 'COMPOSE_COLOR', color, opacity })
}

/** Variable data as Figma writes it, for a value of `type`. */
export function variableValueToKiwi(
  graph: SceneGraph,
  value: VariableValue,
  type: string,
  ids: Map<string, GUID>,
  modes?: ReadonlyMap<string, GUID>
): VariableDataEntry {
  if (isUnsupportedVariableValue(value)) {
    const data = unsupportedExpressionData(value.value)
    mapUnsupportedExpressionReferences(
      data,
      (_, index) => {
        const id = value.references[index]
        return id && graph.variables.has(id) ? variableAlias(graph, id, ids) : undefined
      },
      (guid, index) => modes?.get(value.modes[index] ?? '') ?? guid
    )
    return data
  }
  if (typeof value === 'object' && 'expression' in value && value.expression === 'FORMULA') {
    const formula = v.parse(variableFormulaSchema, value)
    if (formula.type !== type) throw new Error('Formula type does not match variable type')
    return formulaToKiwi(graph, formula.value, ids)
  }
  if (typeof value === 'object' && 'expression' in value) {
    const expression = v.parse(variableColorExpressionSchema, value)
    if (type !== 'COLOR') throw new Error('Color expression requires a color variable')
    return {
      dataType: 'EXPRESSION',
      resolvedDataType: 'COLOR',
      value: {
        expressionValue: {
          expressionFunction: expression.expression,
          expressionArguments: [
            variableValueToKiwi(graph, expression.color, 'COLOR', ids),
            variableValueToKiwi(graph, expression.opacity, 'FLOAT', ids)
          ]
        }
      }
    }
  }
  if (typeof value === 'object' && 'aliasId' in value)
    return {
      value: { alias: variableAlias(graph, value.aliasId, ids) },
      dataType: 'ALIAS',
      resolvedDataType: type
    }
  if (type === 'COLOR' && typeof value === 'object' && 'r' in value)
    return { value: { colorValue: safeColor(value) }, dataType: type, resolvedDataType: type }
  if (type === 'BOOLEAN')
    return { value: { boolValue: !!value }, dataType: type, resolvedDataType: type }
  if (type === 'STRING')
    return {
      value: { textValue: typeof value === 'string' ? value : JSON.stringify(value) },
      dataType: type,
      resolvedDataType: type
    }
  if (type === 'EASING' && isEasing(value))
    return { value: { easingValue: easingToKiwi(value) }, dataType: type, resolvedDataType: type }
  // A timing is a number of seconds, written as one, as Figma writes it.
  return {
    value: { floatValue: Number(value) },
    dataType: 'FLOAT',
    resolvedDataType: type === 'TIMING' ? type : 'FLOAT'
  }
}

function formulaToKiwi(
  graph: SceneGraph,
  node: VariableFormulaNode,
  ids: Map<string, GUID>
): VariableDataEntry {
  const typeOf = (id: string) => graph.variables.get(id)?.type
  const formulaTypeOfId = (id: string) => formulaTypeOf(typeOf(id))
  const known = <T>(type: T | undefined) => {
    if (!type) throw new Error('Formula references a missing variable')
    return type
  }
  return foldFormula<VariableDataEntry>(node, {
    literal: (value) => variableValueToKiwi(graph, value, formulaValueType(value), ids),
    reference: (id) => variableValueToKiwi(graph, { aliasId: id }, known(typeOf(id)), ids),
    operation: (operation, operands) => ({
      dataType: 'EXPRESSION',
      resolvedDataType: known(inferFormulaType(operation, formulaTypeOfId)),
      value: {
        expressionValue: {
          expressionFunction: figmaFormulaFunction(operation.operator),
          expressionArguments: operands
        }
      }
    })
  })
}
