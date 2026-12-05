import type { VariableDataEntry } from '@open-pencil/kiwi/fig/codec'

import { guid } from './guid'

export function floatVariableAlias(localID: number): VariableDataEntry {
  return { dataType: 'ALIAS', resolvedDataType: 'FLOAT', value: { alias: { guid: guid(localID) } } }
}

/** A number binding as Figma writes `variable × factor`, the factor first. */
export function multipliedVariable(alias: VariableDataEntry, factor: number): VariableDataEntry {
  return {
    dataType: 'EXPRESSION',
    resolvedDataType: 'FLOAT',
    value: {
      expressionValue: {
        expressionFunction: 'MULTIPLY',
        expressionArguments: [
          { dataType: 'FLOAT', resolvedDataType: 'FLOAT', value: { floatValue: factor } },
          alias
        ]
      }
    }
  }
}
