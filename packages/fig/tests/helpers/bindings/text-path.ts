import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

import { COLLECTION, documentRecords, MODES, nestedInstanceRecords, PAGE } from './locked-ratio'

const FONT_SIZE = 5
const WORD = 7
const STYLE = guid(8)

const WORD_IN_EACH_MODE: NodeChange = {
  guid: guid(WORD),
  type: 'VARIABLE',
  variableResolvedType: 'STRING',
  variableSetID: { guid: COLLECTION },
  variableDataValues: {
    entries: MODES.map((modeID, index) => ({
      modeID,
      variableData: { dataType: 'STRING', value: { textValue: index === 1 ? 'large' : 'small' } }
    }))
  }
}

function boundTo(
  variableField: 'TEXT_DATA' | 'FONT_SIZE',
  variable: number,
  resolvedDataType: 'STRING' | 'FLOAT'
): NodeChange['variableConsumptionMap'] {
  return {
    entries: [
      {
        variableField,
        variableData: {
          dataType: 'ALIAS',
          resolvedDataType,
          value: { alias: { guid: guid(variable) } }
        }
      }
    ]
  }
}

const BODY_STYLE: NodeChange = {
  guid: STYLE,
  type: 'TEXT',
  styleType: 'TEXT',
  parentIndex: { guid: PAGE, position: '!' },
  fontSize: 14,
  parameterConsumptionMap: boundTo('FONT_SIZE', FONT_SIZE, 'FLOAT')
}

const BOUND_WORD: Partial<NodeChange> = {
  type: 'TEXT_PATH',
  textData: { characters: 'small' },
  variableConsumptionMap: boundTo('TEXT_DATA', WORD, 'STRING')
}

const STYLED: Partial<NodeChange> = {
  type: 'TEXT_PATH',
  textData: { characters: 'small' },
  fontSize: 14,
  styleIdForText: { guid: STYLE }
}

function inSecondModeFrame(layer: Partial<NodeChange>): NodeChange[] {
  return [
    {
      guid: guid(19),
      type: 'FRAME',
      parentIndex: { guid: PAGE, position: 'a' },
      size: { x: 300, y: 100 },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: COLLECTION }, variableModeID: MODES[1] }]
      }
    },
    {
      guid: guid(20),
      parentIndex: { guid: guid(19), position: 'a' },
      size: { x: 100, y: 50 },
      ...layer
    } as NodeChange
  ]
}

const records = (...layers: NodeChange[]) => [
  ...documentRecords({ [FONT_SIZE]: [14, 20] }),
  WORD_IN_EACH_MODE,
  BODY_STYLE,
  ...layers
]

export const TEXT_PATH_DOCUMENTS: Record<string, NodeChange[]> = {
  'characters bound to a string': records(...inSecondModeFrame(BOUND_WORD)),
  'characters bound to a string in a nested instance': records(
    ...nestedInstanceRecords(BOUND_WORD, {})
  ),
  'a text style that binds its size': records(...inSecondModeFrame(STYLED))
}
