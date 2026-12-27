import type { VariableAnyValue, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'

type Reference = NonNullable<VariableAnyValue['alias']>
interface LinearValue {
  multiplier: number
  reference?: Reference
}
const MAX_EXPRESSION_DEPTH = 64

/**
 * What a field holds when nothing animates it. Figma wraps an animated field's value in a
 * `KEYFRAME` expression whose first argument is that value, a number or a variable, and whose
 * second names the keyframe track; anything else is its own static value.
 */
export function staticVariableData(
  data: VariableDataEntry | undefined
): VariableDataEntry | undefined {
  const expression = data?.value?.expressionValue
  return expression?.expressionFunction === 'KEYFRAME' ? expression.expressionArguments?.[0] : data
}

/**
 * Decode only exactly representable expressions, never approximate: a constant × alias, or an
 * alias Figma turns into text or tests for visibility.
 */
export function linearVariableExpression(
  data: VariableDataEntry | undefined,
  depth = 0
): LinearValue | undefined {
  if (depth > MAX_EXPRESSION_DEPTH) throw new Error('Variable expression exceeds maximum depth')
  const value = data?.value
  if (data?.dataType === 'EXPRESSION' && !value?.expressionValue)
    throw new Error('Missing variable expression value')
  if (!value) return undefined
  if (value.alias) return { multiplier: 1, reference: value.alias }
  if (typeof value.floatValue === 'number' && Number.isFinite(value.floatValue))
    return { multiplier: value.floatValue }
  // Figma wraps the variable a face is bound to, by the style's name or by its weight.
  if (value.fontStyleValue) {
    const { asString, asFloat } = value.fontStyleValue
    return linearVariableExpression(asString ?? asFloat, depth + 1)
  }
  const expression = value.expressionValue
  return expression && expressionLinearValue(data, expression, depth)
}

type Expression = NonNullable<VariableAnyValue['expressionValue']>

function expressionLinearValue(
  data: VariableDataEntry | undefined,
  expression: Expression,
  depth: number
): LinearValue | undefined {
  switch (expression.expressionFunction) {
    // An animated field binds what it holds between its keyframes.
    case 'KEYFRAME':
      return linearVariableExpression(staticVariableData(data), depth + 1)
    // Figma binds a number or boolean to text content as its text, and a boolean or text to
    // visibility as its truth: the variable itself, converted when the binding resolves.
    case 'STRINGIFY':
    case 'IS_TRUTHY':
      return wrappedVariable(expression)
    case 'MULTIPLY':
      if (expression.expressionArguments?.length)
        return multiplyLinearValues(expression.expressionArguments, depth)
  }
  throw new Error(`Unsupported variable expression ${expression.expressionFunction}`)
}

export function representableLinearExpression(
  data: VariableDataEntry | undefined
): LinearValue | undefined {
  try {
    return linearVariableExpression(data)
  } catch {
    return undefined
  }
}

function wrappedVariable(
  expression: NonNullable<NonNullable<VariableDataEntry['value']>['expressionValue']>
): LinearValue {
  const args = expression.expressionArguments ?? []
  const reference = args.length === 1 ? args[0].value?.alias : undefined
  const operation = expression.expressionFunction
  if (!reference) throw new Error(`Variable expression ${operation} must wrap one alias`)
  return { multiplier: 1, reference }
}

function multiplyLinearValues(factors: VariableDataEntry[], depth: number): LinearValue {
  const result: LinearValue = { multiplier: 1 }
  for (const argument of factors) {
    const term = linearVariableExpression(argument, depth + 1)
    if (!term || (result.reference && term.reference))
      throw new Error('Variable expression is not a constant multiplied by one alias')
    result.multiplier *= term.multiplier
    if (term.reference) result.reference = term.reference
  }
  if (!Number.isFinite(result.multiplier))
    throw new Error('Variable expression has a non-finite multiplier')
  return result
}

export function visitVariableReferences(
  data: VariableDataEntry | undefined,
  visit: (reference: Reference, data: VariableDataEntry) => void,
  depth = 0
): void {
  if (depth > MAX_EXPRESSION_DEPTH) throw new Error('Variable expression exceeds maximum depth')
  const value = data?.value
  if (!value) return
  if (value.alias) {
    visit(value.alias, data)
  }
  for (const argument of [
    ...(value.expressionValue?.expressionArguments ?? []),
    value.fontStyleValue?.asString,
    value.fontStyleValue?.asFloat
  ]) {
    if (argument) visitVariableReferences(argument, visit, depth + 1)
  }
}

export function multipliedVariableData(
  alias: VariableDataEntry,
  multiplier: number
): VariableDataEntry {
  return {
    dataType: 'EXPRESSION',
    resolvedDataType: 'FLOAT',
    value: {
      expressionValue: {
        expressionFunction: 'MULTIPLY',
        expressionArguments: [
          { dataType: 'FLOAT', resolvedDataType: 'FLOAT', value: { floatValue: multiplier } },
          alias
        ]
      }
    }
  }
}
