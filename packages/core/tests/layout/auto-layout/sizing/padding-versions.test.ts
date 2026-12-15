import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { computeAllLayouts } from '#core/layout'

interface Row {
  size: number
  padding?: number
  across?: number
  column?: boolean
  /** Each Fill child's padding on every side, and its maximum width. */
  fills: readonly (readonly [padding: number, maxWidth?: number])[]
}

const ROWS = {
  row: { size: 186, padding: 2, fills: [[10], [0]] },
  three: { size: 300, fills: [[30], [10], [0]] },
  capped: { size: 200, fills: [[20, 60], [10], [0]] },
  low: { size: 100, across: 14, fills: [[10], [0]] },
  column: { size: 186, padding: 2, column: true, fills: [[10], [0]] },
  tight: { size: 40, fills: [[22], [0]] }
} satisfies Record<string, Row>

type Boxes = Partial<Record<keyof typeof ROWS, readonly (readonly number[])[]>>

function fillBoxes(row: Row, parentLegacy: boolean, fillsLegacy: boolean): number[][] {
  const { size, padding = 0, across = 60, column = false } = row
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const sides = (length: number) => ({
    paddingTop: length,
    paddingRight: length,
    paddingBottom: length,
    paddingLeft: length
  })
  const parent = graph.createNode('FRAME', page.id, {
    layoutMode: column ? 'VERTICAL' : 'HORIZONTAL',
    width: column ? across : size,
    height: column ? size : across,
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    shrinksPastPadding: parentLegacy,
    ...sides(padding)
  })
  const fills = row.fills.map(([length, maxWidth]) =>
    graph.createNode('FRAME', parent.id, {
      layoutMode: 'HORIZONTAL',
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH',
      maxWidth: maxWidth ?? null,
      shrinksPastPadding: fillsLegacy,
      ...sides(length)
    })
  )
  computeAllLayouts(graph, page.id)
  return fills.map(({ id }) => {
    const { x, y, width, height } = graph.getNode(id) as SceneNode
    return [x, y, width, height].map((value) => Number(value.toFixed(2)))
  })
}

// Boxes desktop Figma gave the same rows, pasted with `stackLayoutVersion` removed where legacy.
const CURRENT_PARENT: Boxes = {
  row: [
    [2, 2, 101, 56],
    [103, 2, 81, 56]
  ],
  three: [
    [0, 0, 133.33, 60],
    [133.33, 0, 93.33, 60],
    [226.67, 0, 73.33, 60]
  ],
  capped: [
    [0, 0, 60, 60],
    [60, 0, 80, 60],
    [140, 0, 60, 60]
  ],
  low: [
    [0, 0, 60, 20],
    [60, 0, 40, 14]
  ],
  column: [
    [2, 2, 56, 101],
    [2, 103, 56, 81]
  ],
  tight: [
    [0, 0, 44, 60],
    [44, 0, 1, 60]
  ]
}
const EQUAL_SHARES: Boxes = {
  row: [
    [2, 2, 91, 56],
    [93, 2, 91, 56]
  ],
  three: [
    [0, 0, 100, 60],
    [100, 0, 100, 60],
    [200, 0, 100, 60]
  ],
  capped: [
    [0, 0, 60, 60],
    [60, 0, 70, 60],
    [130, 0, 70, 60]
  ],
  column: [
    [2, 2, 56, 91],
    [2, 93, 56, 91]
  ]
}

describe('Fill frames share room by their parent’s auto layout version', () => {
  test.each([
    ['current parent, current fills', false, false, CURRENT_PARENT],
    ['current parent, legacy fills', false, true, CURRENT_PARENT],
    [
      'legacy parent, legacy fills',
      true,
      true,
      {
        ...EQUAL_SHARES,
        low: [
          [0, 0, 50, 14],
          [50, 0, 50, 14]
        ],
        tight: [
          [0, 0, 20, 60],
          [20, 0, 20, 60]
        ]
      }
    ],
    [
      'legacy parent, current fills',
      true,
      false,
      {
        ...EQUAL_SHARES,
        low: [
          [0, 0, 50, 20],
          [50, 0, 50, 14]
        ]
      }
    ]
  ] satisfies [string, boolean, boolean, Boxes][])('%s', (_, parentLegacy, fillsLegacy, boxes) => {
    const names = Object.keys(boxes) as (keyof typeof ROWS)[]
    const laidOut = names.map((name) => [name, fillBoxes(ROWS[name], parentLegacy, fillsLegacy)])
    expect(Object.fromEntries(laidOut)).toEqual(boxes)
  })

  test('a current fill under a legacy parent still holds its padding', () => {
    expect(fillBoxes(ROWS.tight, true, false)[0]).toEqual([0, 0, 44, 60])
  })
})
