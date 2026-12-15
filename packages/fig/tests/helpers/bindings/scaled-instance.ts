import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

import { documentRecords, PAGE } from './locked-ratio'

const PADDING = 5
const SIZE_VARIABLE = 5

/**
 * A vertical auto layout component padded 5 at the top, and an instance of it scaled by 2 whose
 * own record binds its top padding to a variable of 10.
 */
export function scaledInstanceBindingItsPadding(): NodeChange[] {
  const layout = { stackMode: 'VERTICAL', stackVerticalPadding: PADDING } as const
  return [
    ...documentRecords({ [SIZE_VARIABLE]: [10, 10] }),
    {
      guid: guid(30),
      type: 'SYMBOL',
      name: 'Padded',
      parentIndex: { guid: PAGE, position: 'a' },
      size: { x: 40, y: 20 },
      ...layout
    },
    {
      guid: guid(40),
      type: 'INSTANCE',
      name: 'Scaled',
      parentIndex: { guid: PAGE, position: 'b' },
      size: { x: 80, y: 40 },
      ...layout,
      stackVerticalPadding: PADDING * 2,
      symbolData: { symbolID: guid(30), uniformScaleFactor: 2 },
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'STACK_PADDING_TOP',
            variableData: {
              dataType: 'ALIAS',
              value: { alias: { guid: guid(SIZE_VARIABLE) } }
            }
          }
        ]
      }
    }
  ] as NodeChange[]
}
