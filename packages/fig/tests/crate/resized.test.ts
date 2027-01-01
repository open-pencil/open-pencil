import { expect, test } from 'bun:test'

import { documentRecords, PAGE } from '#fig-tests/helpers/bindings/locked-ratio'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { boundTo, expectSameShown } from '#fig-tests/helpers/scene-graph-crate/shown'
import { mapValues, pickBy } from 'es-toolkit/object'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import { guid } from '@open-pencil/test-support/fig/guid'

const [WIDTH, HEIGHT, CHILD, SAME] = [40, 41, 42, 43]
const FRAME = 50
const LAYER = 51

const at = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })

const turned = (degrees: number, x: number, y: number) => {
  const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)]
  return { m00: cos, m01: -sin, m02: x, m10: sin, m11: cos, m12: y }
}

const under = (parent: number, position = '!') => ({
  parentIndex: { guid: guid(parent), position }
})

const paint: NodeChange['fillPaints'] = [
  { type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
]

/** A layer 40 by 20 at 10, 8, which `fields` change. */
const layer = (id: number, parent: number, fields: Partial<NodeChange> = {}): NodeChange => ({
  guid: guid(id),
  name: `Layer ${id}`,
  type: 'ROUNDED_RECTANGLE',
  size: { x: 40, y: 20 },
  transform: at(10, 8),
  ...under(parent, String.fromCharCode(33 + (id % 90))),
  ...fields
})

/**
 * The layers both readers show for a frame 100 by 80 whose variables make it `to`, holding
 * `layers`, by name.
 */
async function resizedInBoth(
  layers: NodeChange[],
  frame: Partial<NodeChange> = {},
  to: [width: number, height: number] = [161, 125],
  binds: NonNullable<Parameters<typeof boundTo>[0]> = { WIDTH, HEIGHT },
  sides: Record<number, number> = { [CHILD]: 30, [SAME]: 40 }
): Promise<(name: string) => SceneNode> {
  const records: NodeChange[] = [
    ...documentRecords({
      [WIDTH]: [to[0], 1],
      [HEIGHT]: [to[1], 1],
      ...mapValues(sides, (side) => [side, 1])
    }),
    {
      guid: guid(FRAME),
      name: 'Bound',
      type: 'FRAME',
      parentIndex: { guid: PAGE, position: 'z' },
      size: { x: 100, y: 80 },
      transform: at(5, 5),
      variableConsumptionMap: boundTo(binds),
      ...frame
    },
    ...layers
  ]
  const file = await figArchiveOf(records, [new Uint8Array([0])])
  const { named } = await expectSameShown(new Uint8Array(file))
  return named
}

const CONSTRAINTS = ['MIN', 'CENTER', 'MAX', 'STRETCH', 'SCALE'] as const
const PAIRS = CONSTRAINTS.flatMap((horizontal) =>
  CONSTRAINTS.map((vertical) => [horizontal, vertical] as const)
)

const constrained = (
  horizontalConstraint: (typeof CONSTRAINTS)[number],
  verticalConstraint = horizontalConstraint
) => ({ horizontalConstraint, verticalConstraint })

test('layers follow every pair of constraints in both readers, a locked ratio kept', async () => {
  const layers = PAIRS.flatMap(([horizontal, vertical], index) => [
    layer(100 + index, FRAME, constrained(horizontal, vertical)),
    layer(200 + index, FRAME, {
      ...constrained(horizontal, vertical),
      targetAspectRatio: { value: { x: 2, y: 1 } }
    }),
    layer(300 + index, FRAME, {
      ...constrained(horizontal, vertical),
      transform: turned(30, 40, 20)
    })
  ])
  const shown = await resizedInBoth(layers)
  expect(shown('Bound')).toMatchObject({ width: 161, height: 125 })
  // Every constraint alike: the diagonal of the pairs.
  const places = [0, 6, 12, 18, 24].map((index) => {
    const { x, y, width, height } = shown(`Layer ${100 + index}`)
    return [x, y, width, height]
  })
  expect(places.slice(0, 4)).toEqual([
    [10, 8, 40, 20],
    [41, 31, 40, 20],
    [71, 53, 40, 20],
    [10, 8, 101, 65]
  ])
  expect(places[4][0]).toBeCloseTo(16.1)
  expect(shown(`Layer ${200 + 15}`)).toMatchObject({ width: 101, height: 50.5 })
})

test('a layer stretched past nothing turns over in both readers', async () => {
  const shown = await resizedInBoth(
    [layer(LAYER, FRAME, { ...constrained('STRETCH'), size: { x: 60, y: 40 } })],
    {},
    [20, 20]
  )
  expect(shown(`Layer ${LAYER}`)).toMatchObject({ x: -10, width: 20, flipX: true, flipY: true })
})

test('a layer that binds its own size keeps it in both readers, unless it is the one it had', async () => {
  const shown = await resizedInBoth([
    layer(60, FRAME, { ...constrained('MAX'), variableConsumptionMap: boundTo({ WIDTH: CHILD }) }),
    layer(61, FRAME, {
      ...constrained('STRETCH'),
      variableConsumptionMap: boundTo({ WIDTH: SAME })
    }),
    layer(62, FRAME, {
      type: 'FRAME',
      ...constrained('STRETCH'),
      variableConsumptionMap: boundTo({ WIDTH: CHILD })
    }),
    layer(63, 62, { ...constrained('STRETCH'), size: { x: 20, y: 10 } })
  ])
  expect(shown('Layer 60')).toMatchObject({ x: 71, width: 30 })
  expect(shown('Layer 61')).toMatchObject({ width: 101 })
  expect(shown('Layer 62')).toMatchObject({ width: 30, height: 65 })
  expect(shown('Layer 63')).toMatchObject({ width: 10, height: 55 })
})

type Pair = readonly [(typeof CONSTRAINTS)[number], (typeof CONSTRAINTS)[number]]

/** The boxes both readers give a locked layer and its unlocked twin at 10, 10. */
async function lockedAndFree(
  size: readonly [width: number, height: number],
  pairs: readonly Pair[],
  frame: { from: readonly [number, number]; to: [number, number] },
  bound: { WIDTH?: number; HEIGHT?: number },
  start = { transform: at(10, 10), flipX: false }
) {
  const [x, y] = size
  const variables = { WIDTH: CHILD, HEIGHT: SAME } as const
  const binds = pickBy(variables, (_, side) => bound[side] !== undefined)
  const layers = pairs.flatMap((pair, index) => {
    const fields = {
      size: { x, y },
      transform: start.transform,
      ...constrained(...pair),
      variableConsumptionMap: boundTo(binds)
    }
    return [
      layer(100 + index, FRAME, { ...fields, targetAspectRatio: { value: { x, y } } }),
      layer(200 + index, FRAME, fields)
    ]
  })
  const shown = await resizedInBoth(
    layers,
    { size: { x: frame.from[0], y: frame.from[1] } },
    frame.to,
    { WIDTH, HEIGHT },
    { [CHILD]: bound.WIDTH ?? x, [SAME]: bound.HEIGHT ?? y }
  )
  const boxOf = (id: number) => {
    const { x, y, width, height } = shown(`Layer ${id}`)
    return [x, y, width, height].map((value) => Math.round(value * 100) / 100)
  }
  for (const index of pairs.keys()) {
    expect(shown(`Layer ${100 + index}`)).toMatchObject({
      flipX: start.flipX,
      flipY: false
    })
  }
  return pairs.map((_, index) => ({ locked: boxOf(100 + index), free: boxOf(200 + index) }))
}

// Measured in Figma, which switches the frame from 100x100 to 130x110 by a mode.
test.each([
  [
    'width',
    { WIDTH: 34 },
    [34, 51],
    [
      [
        ['CENTER', 'SCALE'],
        [23.5, 11],
        [25, 11, 34, 49.5]
      ],
      [
        ['SCALE', 'SCALE'],
        [13, 11],
        [13, 11, 34, 49.5]
      ],
      [
        ['STRETCH', 'CENTER'],
        [10, -7.5],
        [10, 15, 34, 45]
      ],
      [
        ['STRETCH', 'MAX'],
        [10, -25],
        [10, 20, 34, 45]
      ],
      [
        ['CENTER', 'STRETCH'],
        [21.67, 10],
        [25, 10, 34, 55]
      ],
      [
        ['MAX', 'STRETCH'],
        [33.33, 10],
        [40, 10, 34, 55]
      ]
    ]
  ],
  [
    'width and height',
    { WIDTH: 34, HEIGHT: 51 },
    [34, 51],
    [
      [
        ['STRETCH', 'MAX'],
        [10, -25],
        [10, 20, 34, 51]
      ],
      [
        ['MAX', 'STRETCH'],
        [33.33, 10],
        [40, 10, 34, 51]
      ]
    ]
  ],
  [
    'width and height, which break the ratio,',
    { WIDTH: 34, HEIGHT: 60 },
    [34, 60],
    [
      [
        ['STRETCH', 'MAX'],
        [10, -25],
        [10, 20, 34, 60]
      ],
      [
        ['MAX', 'STRETCH'],
        [33.33, 10],
        [40, 10, 34, 60]
      ]
    ]
  ]
] as const)(
  'a locked ratio places a layer that binds its %s as Figma does in both readers',
  async (_, bound, size, places) => {
    const shown = await lockedAndFree(
      [30, 45],
      places.map(([pair]) => pair),
      { from: [100, 100], to: [130, 110] },
      bound
    )

    expect(shown).toEqual(
      places.map(([, at, free]) => ({ locked: [...at, ...size], free: [...free] }))
    )
  }
)

test('a locked layer keeps the size its binding gives again in both readers, as in Figma', async () => {
  const pairs = [
    ['STRETCH', 'MAX'],
    ['MAX', 'STRETCH'],
    ['MIN', 'SCALE']
  ] as const
  const placed = (bound: Parameters<typeof lockedAndFree>[3]) =>
    lockedAndFree([30, 45], pairs, { from: [100, 100], to: [130, 110] }, bound)

  const byWidth = await placed({ WIDTH: 30 })
  const byHeight = await placed({ HEIGHT: 45 })

  const places = [
    [10, -25, 30, 45],
    [33.33, 10, 30, 45],
    [10, 11, 30, 45]
  ]
  expect(byWidth.map(({ locked }) => locked)).toEqual(places)
  expect(byHeight.map(({ locked }) => locked)).toEqual(places)
})

test.each([
  ['one side resized', { WIDTH: 40.002, HEIGHT: 20.0009 }, [23, 11, 40, 20]],
  ['neither side resized', { WIDTH: 40.0009, HEIGHT: 19.9991 }, [25, 11, 40, 20]],
  ['only the width bound', { WIDTH: 40.0005 }, [23, 11, 40, 20]],
  ['only the height bound', { HEIGHT: 20.0005 }, [23, 11, 40, 20]]
])(
  'bindings a hair off the saved size keep the ratio by their own values in both readers, %s',
  async (_, bound, place) => {
    const [{ locked }] = await lockedAndFree(
      [40, 20],
      [['CENTER', 'SCALE']],
      { from: [100, 100], to: [130, 110] },
      bound
    )

    expect(locked).toEqual(place)
  }
)

test.each([
  ['turned', { m00: 0, m01: -1, m02: 47.5, m10: 1, m11: 0, m12: 17.5 }, false],
  ['mirrored', { m00: -1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 10 }, true]
])('a %s locked layer is not moved by its ratio in either reader', async (_, transform, flipX) => {
  const pairs = [
    ['STRETCH', 'MAX'],
    ['MAX', 'STRETCH']
  ] as const

  const shown = await lockedAndFree(
    [30, 45],
    pairs,
    { from: [100, 100], to: [130, 110] },
    { WIDTH: 34 },
    { transform, flipX }
  )

  expect(shown.map(({ locked }) => locked)).toEqual([
    [10, 20, 34, 51],
    [40, 10, 34, 51]
  ])
})

// The places the layout gives the same switches (`packages/core/tests/layout/bound-size`).
test.each([
  [
    'on the way there',
    [15, 30],
    ['STRETCH', 'MAX'],
    [100, 100],
    [80, 90],
    { WIDTH: 12 },
    [10, 40, 12, 24]
  ],
  [
    'on the way back',
    [16, 32],
    ['STRETCH', 'MAX'],
    [130, 110],
    [100, 100],
    { WIDTH: 20 },
    [10, 60, 20, 40]
  ],
  [
    'along the height',
    [32, 16],
    ['MAX', 'STRETCH'],
    [110, 130],
    [100, 100],
    { HEIGHT: 20 },
    [60, 10, 40, 20]
  ],
  [
    'on both axes',
    [15, 30],
    ['STRETCH', 'STRETCH'],
    [100, 100],
    [80, 60],
    { WIDTH: 12 },
    [10, 10, 12, 24]
  ],
  [
    'to nothing',
    [20, 40],
    ['STRETCH', 'MAX'],
    [100, 100],
    [80, 90],
    { WIDTH: 16 },
    [10, 40, 16, 32]
  ]
] as const)(
  'a locked layer that would stretch past zero %s is not turned over in either reader',
  async (_, size, pair, from, to, bound, place) => {
    const [{ locked }] = await lockedAndFree(size, [pair], { from, to: [...to] }, bound)

    expect(locked).toEqual([...place])
  }
)

test('auto layout leaves its own layers and moves the ones placed by themselves in both readers', async () => {
  const shown = await resizedInBoth(
    [
      layer(60, FRAME, constrained('MAX')),
      layer(61, FRAME, { ...constrained('MAX'), stackPositioning: 'ABSOLUTE' }),
      layer(62, FRAME, {
        type: 'FRAME',
        ...constrained('STRETCH'),
        stackPositioning: 'ABSOLUTE',
        stackMode: 'VERTICAL'
      }),
      layer(63, 62, { ...constrained('MAX'), stackPositioning: 'ABSOLUTE' })
    ],
    { stackMode: 'HORIZONTAL', stackPrimarySizing: 'FIXED', stackCounterSizing: 'FIXED' }
  )
  expect(shown('Layer 60')).toMatchObject({ x: 10, y: 8 })
  expect(shown('Layer 61')).toMatchObject({ x: 71, y: 53 })
  expect(shown('Layer 63')).toMatchObject({ x: 10, y: 8 })
})

const group: Partial<NodeChange> = { type: 'FRAME', resizeToFit: true, size: { x: 60, y: 40 } }

test('groups fit around the layers in them in both readers', async () => {
  const shown = await resizedInBoth([
    layer(60, FRAME, {
      ...group,
      strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: 0 }]
    }),
    layer(61, 60, { transform: at(0, 0), ...constrained('MIN') }),
    layer(62, 60, { ...group, transform: at(20, 20), size: { x: 40, y: 20 } }),
    layer(63, 62, { transform: at(0, 0), ...constrained('MAX') }),
    layer(70, FRAME, { ...group, transform: turned(90, 80, 10) }),
    layer(71, 70, { transform: at(0, 0), ...constrained('CENTER') }),
    layer(72, 70, { transform: at(20, 20), ...constrained('STRETCH') }),
    layer(80, FRAME, group),
    layer(81, 80, { visible: false, transform: at(0, 0), ...constrained('MAX') }),
    layer(90, FRAME, group),
    layer(91, 90, {
      transform: at(0, 0),
      size: { x: 10, y: 10 },
      mask: true,
      ...constrained('MAX')
    }),
    layer(92, 90, { transform: at(20, 20), ...constrained('MIN') })
  ])
  expect(shown('Layer 60')).toMatchObject({ x: 10, y: 8, width: 121, height: 85 })
  // Fitting changes a group's box and nothing it draws.
  expect(shown('Layer 60').strokeGeometry).toHaveLength(1)
  expect(shown('Layer 80')).toMatchObject({ width: 0, height: 0 })
  expect(shown('Layer 90')).toMatchObject({ x: 71, y: 53, width: 10, height: 10 })
})

test('an upright locked layer is moved by its ratio in a group unless the group is turned, in both readers', async () => {
  const locked: Partial<NodeChange> = {
    size: { x: 30, y: 45 },
    transform: at(0, 0),
    targetAspectRatio: { value: { x: 30, y: 45 } },
    variableConsumptionMap: boundTo({ WIDTH: CHILD }),
    ...constrained('STRETCH', 'MAX')
  }
  const box = { ...group, size: { x: 30, y: 45 } }
  const shown = await resizedInBoth(
    [
      layer(60, FRAME, { ...box, transform: at(10, 10) }),
      layer(61, 60, locked),
      layer(70, FRAME, { ...box, transform: turned(180, 40, 55) }),
      layer(71, 70, locked),
      layer(80, FRAME, { ...box, transform: turned(180, 40, 55) }),
      layer(81, 80, { ...box, transform: at(0, 0) }),
      layer(82, 81, locked)
    ],
    { size: { x: 100, y: 100 } },
    [130, 110],
    { WIDTH, HEIGHT },
    { [CHILD]: 34 }
  )
  const boxOf = (name: string) => {
    const { x, y, width, height } = shown(name)
    return [x, y, width, height].map(Math.round)
  }
  const originOf = (name: string) => {
    const { x, y } = Matrix.mapPoint(getNodeLocalMatrix(shown(name)), { x: 0, y: 0 })
    return [x, y].map(Math.round)
  }
  expect(originOf('Layer 60')).toEqual([10, -25])
  expect(originOf('Layer 70')).toEqual([40, 65])
  expect(originOf('Layer 80')).toEqual([40, 65])
  for (const name of ['Layer 61', 'Layer 71', 'Layer 82']) {
    expect(boxOf(name)).toEqual([0, 0, 34, 51])
  }
})

test('booleans move with their operands, or fit around them, in both readers', async () => {
  const boolean: Partial<NodeChange> = {
    type: 'BOOLEAN_OPERATION',
    booleanOperation: 'SUBTRACT',
    size: { x: 30, y: 20 }
  }
  const outside: Partial<NodeChange> = {
    strokePaints: paint,
    strokeWeight: 4,
    strokeAlign: 'OUTSIDE'
  }
  const operands = (parent: number, first: Partial<NodeChange>, second: Partial<NodeChange>) => [
    layer(parent + 1, parent, { transform: at(0, 0), ...constrained('MAX'), ...first }),
    layer(parent + 2, parent, { transform: at(30, 0), ...constrained('MAX'), ...second })
  ]
  const shown = await resizedInBoth([
    layer(60, FRAME, boolean),
    ...operands(60, {}, {}),
    layer(70, FRAME, boolean),
    ...operands(70, constrained('STRETCH'), {}),
    layer(80, FRAME, { ...boolean, size: { x: 74, y: 20 } }),
    ...operands(80, {}, outside),
    layer(90, FRAME, { ...boolean, size: { x: 90, y: 20 } }),
    ...operands(90, {}, {})
  ])
  expect(shown('Layer 60')).toMatchObject({ x: 71, y: 53, width: 30, height: 20 })
  expect(shown('Layer 70').width).toBeGreaterThan(100)
  expect(shown('Layer 80')).toMatchObject({ x: 71, width: 74 })
  expect(shown('Layer 90')).toMatchObject({ x: 71, width: 70 })
})

test('a text that takes another size drops its glyphs, and a shape its stroke outline, in both readers', async () => {
  const text: Partial<NodeChange> = {
    type: 'TEXT',
    fontSize: 14,
    textData: { characters: 'A' },
    derivedTextData: {
      layoutSize: { x: 12, y: 24 },
      glyphs: [
        { commandsBlob: 0, position: { x: 0, y: 18 }, fontSize: 14, firstCharacter: 0, advance: 12 }
      ]
    }
  }
  const outlines: Partial<NodeChange> = {
    fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: 0 }],
    strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: 0 }],
    strokePaints: paint
  }
  const shown = await resizedInBoth([
    layer(60, FRAME, { ...text, ...constrained('STRETCH') }),
    layer(61, FRAME, { ...text, ...constrained('MAX') }),
    layer(62, FRAME, { ...outlines, ...constrained('SCALE') }),
    layer(63, FRAME, { ...outlines, type: 'VECTOR', ...constrained('SCALE') }),
    layer(64, FRAME, { ...outlines, ...constrained('CENTER') })
  ])
  expect(shown('Layer 60').derivedTextGlyphs ?? []).toHaveLength(0)
  expect(shown('Layer 61').derivedTextGlyphs ?? []).toHaveLength(1)
  expect(shown('Layer 62').strokeGeometry).toHaveLength(0)
  expect(shown('Layer 63').strokeGeometry).toHaveLength(1)
  expect(shown('Layer 64').strokeGeometry).toHaveLength(1)
})

test('a size its locked ratio sets with it resizes once in both readers', async () => {
  const shown = await resizedInBoth(
    [layer(LAYER, FRAME, constrained('STRETCH'))],
    { targetAspectRatio: { value: { x: 5, y: 4 } } },
    [150, 1],
    { WIDTH }
  )
  expect(shown('Bound')).toMatchObject({ width: 150, height: 120 })
  expect(shown(`Layer ${LAYER}`)).toMatchObject({ width: 90, height: 60 })
})

test('a relative size takes its share of the new frame in both readers', async () => {
  const share = (width: object): Partial<NodeChange> => ({
    pluginData: [
      {
        pluginID: 'open-pencil',
        key: 'relativeSize',
        value: JSON.stringify({ width: { size: 40, ...width } })
      }
    ]
  })
  const shown = await resizedInBoth([
    layer(60, FRAME, { ...share({ percent: 40, basis: 'PARENT' }), ...constrained('MAX') }),
    layer(61, FRAME, group),
    layer(62, 61, { ...share({ percent: 40, basis: 'VIEWPORT' }), ...constrained('CENTER') })
  ])
  expect(shown('Layer 60').width).toBeCloseTo(64.4)
  expect(shown('Layer 62').width).toBeCloseTo(64.4)
})

test('a section moves nothing in both readers', async () => {
  const shown = await resizedInBoth([layer(LAYER, FRAME, constrained('MAX'))], { type: 'SECTION' })
  expect(shown(`Layer ${LAYER}`)).toMatchObject({ x: 10, y: 8 })
})
