import { guid } from '#test-support/fig/guid'
import { childOf, pageRecords } from '#test-support/fig/page'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

export function absoluteConstraintRecords(): NodeChange[] {
  return [
    ...pageRecords(),
    {
      guid: guid(2),
      type: 'SYMBOL',
      ...childOf(1, '!'),
      size: { x: 100, y: 80 },
      stackMode: 'HORIZONTAL'
    },
    {
      guid: guid(3),
      type: 'RECTANGLE',
      ...childOf(2, '!'),
      size: { x: 10, y: 60 },
      transform: { m00: 1, m01: 0, m02: 80, m10: 0, m11: 1, m12: 10 },
      stackPositioning: 'ABSOLUTE',
      horizontalConstraint: 'MAX',
      verticalConstraint: 'STRETCH',
      fillPaints: [
        {
          type: 'SOLID',
          color: { r: 217 / 255, g: 217 / 255, b: 217 / 255, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    },
    {
      guid: guid(4),
      type: 'INSTANCE',
      ...childOf(1, '"'),
      size: { x: 200, y: 120 },
      symbolData: { symbolID: guid(2) }
    }
  ]
}
