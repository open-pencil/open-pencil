import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

/**
 * A color variable in a collection whose one mode is `1:10`, with a value for each of `modeIds`:
 * any other id names a mode the collection no longer has.
 */
export function colorVariableWithModes(modeIds: number[]): NodeChange[] {
  return [
    { guid: guid(3), type: 'VARIABLE_SET', variableSetModes: [{ id: guid(10), name: 'Light' }] },
    {
      guid: guid(4),
      type: 'VARIABLE',
      name: 'white',
      variableResolvedType: 'COLOR',
      variableSetID: { guid: guid(3) },
      variableDataValues: {
        entries: modeIds.map((modeId) => ({
          modeID: guid(modeId),
          variableData: {
            dataType: 'COLOR',
            value: { colorValue: { r: 1, g: 1, b: 1, a: modeId === 10 ? 1 : 0.5 } }
          }
        }))
      }
    }
  ]
}
