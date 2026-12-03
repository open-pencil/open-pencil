import { omit } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { TokenExpression, Variable, VariableValue } from '@open-pencil/scene-graph'

/** A mode's value with the CSS expression written for it, which the value must keep matching. */
export interface ModeEntry {
  value: VariableValue | undefined
  expression: TokenExpression | undefined
}

export function modeEntry(variable: Variable, modeId: string): ModeEntry {
  return structuredClone({
    value: variable.valuesByMode[modeId],
    expression: variable.expressions?.[modeId]
  })
}

export function setModeEntry(variable: Variable, modeId: string, entry: ModeEntry) {
  const { value, expression } = structuredClone(entry)
  const values = omit(variable.valuesByMode, [modeId])
  variable.valuesByMode = value === undefined ? values : { ...values, [modeId]: value }
  const others = omit(variable.expressions ?? {}, [modeId])
  const expressions: Record<string, TokenExpression> = expression
    ? { ...others, [modeId]: expression }
    : others
  if (isEmptyObject(expressions)) {
    delete variable.expressions
  } else {
    variable.expressions = expressions
  }
}
