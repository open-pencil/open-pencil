import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { computeAllLayouts, computeLayout } from '#core/layout'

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

// A frame padded by 30 on every side in a fixed 200 px parent, measured in Figma the same way.
function paddedBox(
  parent: Partial<SceneNode>,
  frame: Partial<SceneNode>,
  parentLegacy: boolean,
  frameLegacy: boolean
): number[] {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const outer = graph.createNode('FRAME', page.id, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    width: 200,
    height: 200,
    shrinksPastPadding: parentLegacy,
    ...parent
  })
  const { id } = graph.createNode('FRAME', outer.id, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    width: 100,
    height: 100,
    paddingTop: 30,
    paddingRight: 30,
    paddingBottom: 30,
    paddingLeft: 30,
    shrinksPastPadding: frameLegacy,
    ...frame
  })
  computeAllLayouts(graph, page.id)
  const { width, height } = graph.getNode(id) as SceneNode
  return [width, height]
}

const MIXES = [
  [false, false],
  [false, true],
  [true, false],
  [true, true]
] as const

describe.each(MIXES)('a padded frame, parent legacy %p, frame legacy %p', (parent, frame) => {
  test('takes a maximum below its padding by its own version', () => {
    const size = frame ? 20 : 60
    const column = { layoutMode: 'VERTICAL' } as const
    expect(paddedBox(column, { maxWidth: 20 }, parent, frame)).toEqual([size, 100])
    expect(paddedBox({}, { maxHeight: 20 }, parent, frame)).toEqual([100, size])
  })

  test('with a locked ratio, follows the side it fills once that holds its padding', () => {
    const leads = parent && frame ? 20 : 60
    const follows = (ratio: number) => Math.max(leads * ratio, frame ? 0 : 60)
    for (const [x, y] of [
      [100, 100],
      [200, 100],
      [100, 200]
    ]) {
      for (const layoutMode of ['HORIZONTAL', 'VERTICAL'] as const) {
        const along = { targetAspectRatio: { x, y }, layoutGrow: 1 }
        const across = { targetAspectRatio: { x, y }, layoutAlignSelf: 'STRETCH' } as const
        const row = layoutMode === 'HORIZONTAL'
        const narrow = paddedBox({ layoutMode, width: 20 }, row ? along : across, parent, frame)
        const low = paddedBox({ layoutMode, height: 20 }, row ? across : along, parent, frame)
        expect(narrow).toEqual([leads, follows(y / x)])
        expect(low).toEqual([follows(x / y), leads])
      }
    }
  })

  test('with a locked ratio and a share of its parent, follows its own version', () => {
    const size = frame ? 20 : 60
    const share = {
      targetAspectRatio: { x: 1, y: 1 },
      relativeWidth: { percent: 10, basis: 'PARENT' }
    } as const
    expect(paddedBox({}, share, parent, frame)).toEqual([size, size])
  })
})

// A 40 px square in a hugging frame padded by 30, with a maximum of 20 each way, as Figma puts it.
describe.each([
  ['current', false, { MIN: 30, CENTER: 10, MAX: -10 }],
  ['legacy', true, { MIN: 30, CENTER: -10, MAX: -50 }]
] as const)('a %s frame hugging up to a maximum below its padding', (_, legacy, places) => {
  const hugging = (align: 'MIN' | 'CENTER' | 'MAX', filled: boolean) => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      primaryAxisAlign: align,
      counterAxisAlign: align,
      width: 100,
      height: 100,
      maxWidth: 20,
      maxHeight: 20,
      paddingTop: 30,
      paddingRight: 30,
      paddingBottom: 30,
      paddingLeft: 30,
      shrinksPastPadding: legacy
    })
    const child = filled
      ? graph.createNode('RECTANGLE', frame.id, { width: 40, height: 40 })
      : undefined
    computeAllLayouts(graph, page.id)
    const { width, height } = graph.getNode(frame.id) as SceneNode
    const placed = child && graph.getNode(child.id)
    return { size: [width, height], child: placed && [placed.x, placed.y] }
  }

  test.each(['MIN', 'CENTER', 'MAX'] as const)('takes the maximum, aligned %s', (align) => {
    const at = places[align]
    expect(hugging(align, true)).toEqual({ size: [20, 20], child: [at, at] })
  })

  test('takes the maximum when empty', () => {
    expect(hugging('MIN', false).size).toEqual([20, 20])
  })
})

// Figma takes the maximum in every one of these, where a fixed current frame keeps its padding.
describe.each(MIXES)(
  'a filling frame, parent legacy %p, frame legacy %p',
  (parentLegacy, legacy) => {
    test.each([
      ['along a row', 'HORIZONTAL', { layoutGrow: 1 }],
      ['across a column', 'VERTICAL', { layoutAlignSelf: 'STRETCH' }]
    ] as const)(
      '%s, takes a maximum below its padding, alone or in its parent',
      (_, mode, fill) => {
        const graph = new SceneGraph()
        const parent = graph.createNode('FRAME', graph.getPages()[0].id, {
          layoutMode: mode,
          primaryAxisSizing: 'FIXED',
          counterAxisSizing: 'FIXED',
          width: 200,
          height: 200,
          shrinksPastPadding: parentLegacy
        })
        const frames = (['HUG', 'FIXED'] as const).map((primaryAxisSizing) =>
          graph.createNode('FRAME', parent.id, {
            layoutMode: 'HORIZONTAL',
            primaryAxisSizing,
            counterAxisSizing: 'FIXED',
            maxWidth: 20,
            paddingLeft: 30,
            paddingRight: 30,
            shrinksPastPadding: legacy,
            ...fill
          })
        )
        const widths = () => frames.map(({ id }) => graph.getNode(id)?.width)
        computeLayout(graph, parent.id)
        expect(widths()).toEqual([20, 20])
        for (const { id } of frames) computeLayout(graph, id)
        expect(widths()).toEqual([20, 20])
      }
    )
  }
)
