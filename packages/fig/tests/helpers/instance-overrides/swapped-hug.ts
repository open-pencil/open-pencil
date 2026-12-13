import { propertyBinding } from '#fig-tests/helpers/component-props'
import { variableBinding } from '#fig-tests/helpers/swapped-layer'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

export const HUGGED_LENGTH = 188
export const SAVED_LENGTH = 254
export const BAR_LENGTH = 164
export const THICKNESS = 24
export const ROW_LENGTH = 284
export const OUTER_ID = '1:50'
export const WRAPPER_ID = '1:56'

export type Direction = 'HORIZONTAL' | 'VERTICAL'

/**
 * What puts Meter in place of Label: the outer instance's swap, the default of Row's property,
 * or the outer instance's assignment to that property.
 */
export type SwapBy = 'override' | 'default' | 'assignment'

export interface SwappedHugScene {
  direction: Direction
  replacement: Partial<NodeChange>
  replaced: Partial<NodeChange>
  placed: Partial<NodeChange>
  row: Partial<NodeChange>
  outer: Partial<NodeChange>
  outerOverrides: Partial<NodeChange>[]
  outerSavesLength: number
  outerSavesBar: boolean
  frame: Partial<NodeChange> | undefined
  wrapperOverrides: Partial<NodeChange>[] | undefined
  swapBy: SwapBy
  /** Whether Row places a rectangle after the swapped layer. */
  sibling: boolean
  /** The uniform scale the outer instance is placed at. */
  outerScale: number | undefined
  /** Whether the wrapping instance also swaps the bar inside Meter for Pill, which hugs. */
  swapsBar: boolean
  /** Whether the outer instance swaps Label for Meter where the wrapping one swaps the bar. */
  outerSwapsLayer: boolean
}

const DEFAULT_SCENE: SwappedHugScene = {
  direction: 'HORIZONTAL',
  replacement: {},
  replaced: {},
  placed: {},
  row: {},
  outer: {},
  outerOverrides: [],
  outerSavesLength: HUGGED_LENGTH,
  outerSavesBar: false,
  frame: undefined,
  wrapperOverrides: undefined,
  swapBy: 'override',
  sibling: false,
  outerScale: undefined,
  swapsBar: false,
  outerSwapsLayer: false
}

export const along = (direction: Direction, length: number) =>
  direction === 'HORIZONTAL' ? { x: length, y: THICKNESS } : { x: THICKNESS, y: length }

const FIXED = { stackPrimarySizing: 'FIXED' } as const
const SWAP_PROPERTY = guid(90)

export type Fill = 'stretch' | 'grow'

export function filledInRowScene(direction: Direction, fill: Fill): Partial<SwappedHugScene> {
  const fills: Partial<NodeChange> =
    fill === 'grow' ? { stackChildPrimaryGrow: 1 } : { stackChildAlignSelf: 'STRETCH' }
  return {
    direction,
    row: fill === 'grow' ? { stackMode: direction } : {},
    placed: { ...FIXED, ...fills, size: along(direction, ROW_LENGTH) },
    replaced: FIXED,
    outerSavesLength: ROW_LENGTH
  }
}

export function stretchNotFillingLengthScenes(): [string, Partial<SwappedHugScene>][] {
  const stretched = filledInRowScene('HORIZONTAL', 'stretch')
  return [
    ['in a parent running its own way', { ...stretched, row: { stackMode: 'HORIZONTAL' } }],
    [
      'while placed absolutely',
      { ...stretched, placed: { ...stretched.placed, stackPositioning: 'ABSOLUTE' } }
    ],
    ['in a parent without auto layout', { ...stretched, row: { stackMode: 'NONE' } }]
  ]
}

const onSwappedLayer = (fields: Partial<NodeChange>): Partial<NodeChange> => ({
  guidPath: { guids: [guid(41)] },
  ...fields
})

const rounded = (length: number) => Math.round(length * 100) / 100

const scaledBar = (length: number) => rounded((BAR_LENGTH * length) / HUGGED_LENGTH)

/** A length and a scale whose product a ratio of the two does not give back exactly. */
const UNEVEN_LENGTH = 100.3
const UNEVEN_SCALE = 1.1

export const SCALED_BAR_OF_ROW_LENGTH = scaledBar(ROW_LENGTH)

export function outerOverrideScenes(): [string, Partial<SwappedHugScene>, number, number][] {
  const stretched = filledInRowScene('HORIZONTAL', 'stretch')
  return [
    [
      'fills its parent',
      {
        placed: FIXED,
        replaced: FIXED,
        outerOverrides: [
          onSwappedLayer({ stackChildAlignSelf: 'STRETCH', size: along('HORIZONTAL', ROW_LENGTH) })
        ],
        outerSavesLength: ROW_LENGTH
      },
      ROW_LENGTH,
      SCALED_BAR_OF_ROW_LENGTH
    ],
    [
      'fixes its length',
      {
        outerOverrides: [onSwappedLayer({ ...FIXED, size: along('HORIZONTAL', 300) })],
        outerSavesLength: 300
      },
      300,
      scaledBar(300)
    ],
    [
      'makes it hug',
      { placed: FIXED, outerOverrides: [onSwappedLayer({ stackPrimarySizing: 'RESIZE_TO_FIT' })] },
      HUGGED_LENGTH,
      BAR_LENGTH
    ],
    [
      'places it absolutely',
      {
        ...stretched,
        outerOverrides: [onSwappedLayer({ stackPositioning: 'ABSOLUTE' })],
        outerSavesLength: HUGGED_LENGTH
      },
      HUGGED_LENGTH,
      BAR_LENGTH
    ],
    [
      'turns the stretching parent to its own direction',
      { ...stretched, outer: { stackMode: 'HORIZONTAL' }, outerSavesLength: HUGGED_LENGTH },
      HUGGED_LENGTH,
      BAR_LENGTH
    ]
  ]
}

interface InFrame {
  row: NodeChange['stackMode']
  frame: NodeChange['stackMode']
  turnedTo?: NodeChange['stackMode']
  turnedAtKey?: boolean
  /** Turned once more, after `turnedTo`, by an override at the frame's override key. */
  thenAtKey?: NodeChange['stackMode']
  fill: Fill
  fills: boolean
}

const FRAME_OVERRIDE_KEY = guid(142)

function inFrameScene({
  row,
  frame,
  turnedTo,
  turnedAtKey,
  thenAtKey,
  fill,
  fills
}: InFrame): Partial<SwappedHugScene> {
  const frameOverrideId = turnedAtKey ? FRAME_OVERRIDE_KEY : guid(42)
  const keyed = turnedAtKey || thenAtKey !== undefined
  return {
    ...filledInRowScene('HORIZONTAL', fill),
    row: { stackMode: row },
    outer: { stackMode: row },
    frame: { stackMode: frame, ...(keyed ? { overrideKey: FRAME_OVERRIDE_KEY } : {}) },
    outerOverrides: [
      ...(turnedTo ? [{ guidPath: { guids: [frameOverrideId] }, stackMode: turnedTo }] : []),
      ...(thenAtKey ? [{ guidPath: { guids: [FRAME_OVERRIDE_KEY] }, stackMode: thenAtKey }] : [])
    ],
    outerSavesLength: fills ? ROW_LENGTH : HUGGED_LENGTH
  }
}

const lengthsOf = ({ fills }: InFrame) =>
  fills ? ([ROW_LENGTH, SCALED_BAR_OF_ROW_LENGTH] as const) : ([HUGGED_LENGTH, BAR_LENGTH] as const)

export function inFrameScenes(): [string, Partial<SwappedHugScene>, number, number][] {
  const turnsRowHorizontal = [{ guidPath: { guids: [guid(50)] }, stackMode: 'HORIZONTAL' as const }]
  const cases: [string, InFrame, Partial<SwappedHugScene>][] = [
    [
      'stretched in a vertical frame of a horizontal row',
      { row: 'HORIZONTAL', frame: 'VERTICAL', fill: 'stretch', fills: true },
      {}
    ],
    [
      'stretched in a vertical frame of a row without auto layout',
      { row: 'NONE', frame: 'VERTICAL', fill: 'stretch', fills: true },
      {}
    ],
    [
      'stretched in a frame without auto layout',
      { row: 'VERTICAL', frame: 'NONE', fill: 'stretch', fills: false },
      {}
    ],
    [
      'grown in a horizontal frame of a vertical row',
      { row: 'VERTICAL', frame: 'HORIZONTAL', fill: 'grow', fills: true },
      {}
    ],
    [
      'stretched in a horizontal frame of a vertical row',
      { row: 'VERTICAL', frame: 'HORIZONTAL', fill: 'stretch', fills: false },
      {}
    ],
    [
      'stretched in a horizontal frame the swapping instance turns vertical',
      {
        row: 'HORIZONTAL',
        frame: 'HORIZONTAL',
        turnedTo: 'VERTICAL',
        fill: 'stretch',
        fills: true
      },
      {}
    ],
    [
      'stretched in a horizontal frame the swapping instance turns vertical at its override key',
      {
        row: 'HORIZONTAL',
        frame: 'HORIZONTAL',
        turnedTo: 'VERTICAL',
        turnedAtKey: true,
        fill: 'stretch',
        fills: true
      },
      {}
    ],
    [
      'grown in a vertical frame the swapping instance turns horizontal',
      { row: 'VERTICAL', frame: 'VERTICAL', turnedTo: 'HORIZONTAL', fill: 'grow', fills: true },
      {}
    ],
    [
      'stretched in a vertical frame the swapping instance turns horizontal',
      {
        row: 'HORIZONTAL',
        frame: 'VERTICAL',
        turnedTo: 'HORIZONTAL',
        fill: 'stretch',
        fills: false
      },
      {}
    ],
    [
      'stretched in a vertical frame the swapping instance turns horizontal, then back at its override key',
      {
        row: 'HORIZONTAL',
        frame: 'VERTICAL',
        turnedTo: 'HORIZONTAL',
        thenAtKey: 'VERTICAL',
        fill: 'stretch',
        fills: true
      },
      {}
    ],
    [
      'stretched in a vertical frame, swapped by an instance that turns the row horizontal',
      { row: 'VERTICAL', frame: 'VERTICAL', fill: 'stretch', fills: true },
      { wrapperOverrides: turnsRowHorizontal }
    ]
  ]
  return cases.map(([name, frame, extra]) => [
    name,
    { ...inFrameScene(frame), ...extra },
    ...lengthsOf(frame)
  ])
}

export function chosenAndScaledScenes(): [string, Partial<SwappedHugScene>, number, number][] {
  const scaled = (scene: Partial<SwappedHugScene>): Partial<SwappedHugScene> => ({
    wrapperOverrides: [],
    outerScale: 2,
    ...scene
  })
  return [
    [
      "chosen by its property's default, stretched in a row that places a sibling after it",
      { ...filledInRowScene('HORIZONTAL', 'stretch'), swapBy: 'default', sibling: true },
      ROW_LENGTH,
      SCALED_BAR_OF_ROW_LENGTH
    ],
    [
      'chosen by the assignment of an outer instance that makes it fill',
      {
        swapBy: 'assignment',
        placed: FIXED,
        replaced: FIXED,
        outerOverrides: [
          onSwappedLayer({ stackChildAlignSelf: 'STRETCH', size: along('HORIZONTAL', ROW_LENGTH) })
        ],
        outerSavesLength: ROW_LENGTH
      },
      ROW_LENGTH,
      SCALED_BAR_OF_ROW_LENGTH
    ],
    [
      "chosen by its property's default, stretched in a placed row turned the other way",
      {
        ...filledInRowScene('HORIZONTAL', 'stretch'),
        swapBy: 'default',
        row: { stackMode: 'HORIZONTAL' },
        outer: { stackMode: 'VERTICAL' }
      },
      ROW_LENGTH,
      SCALED_BAR_OF_ROW_LENGTH
    ],
    [
      'fixed, inside an instance scaled between it and the swapping one',
      scaled({ placed: FIXED, outerSavesLength: SAVED_LENGTH * 2 }),
      SAVED_LENGTH * 2,
      scaledBar(SAVED_LENGTH * 2)
    ],
    [
      'hugging, inside an instance scaled between it and the swapping one',
      scaled({ outerSavesLength: HUGGED_LENGTH * 2 }),
      HUGGED_LENGTH * 2,
      BAR_LENGTH * 2
    ],
    [
      'hugging from an uneven length, inside an instance scaled unevenly between it and the swapping one',
      scaled({
        outerScale: UNEVEN_SCALE,
        placed: { size: along('HORIZONTAL', UNEVEN_LENGTH) },
        outerSavesLength: rounded(HUGGED_LENGTH * UNEVEN_SCALE)
      }),
      rounded(HUGGED_LENGTH * UNEVEN_SCALE),
      rounded(BAR_LENGTH * UNEVEN_SCALE)
    ]
  ]
}

/** Pill's length, and that of the rectangle it holds. */
export const PILL_LENGTH = 120
export const PILL_CONTENT_LENGTH = 100

/**
 * Meter's bar swapped for Pill by the wrapping instance, as Label is for Meter by that instance or
 * by the outer one.
 */
export function swappedBarScenes(): [string, Partial<SwappedHugScene>][] {
  return [
    ['the instance swapping the layer', { wrapperOverrides: [], swapsBar: true }],
    [
      'an instance outside the one swapping the layer',
      { wrapperOverrides: [], swapsBar: true, outerSwapsLayer: true }
    ]
  ]
}

export function ownBoundWidthScene(): Partial<SwappedHugScene> {
  return {
    placed: {
      ...FIXED,
      variableConsumptionMap: { entries: [variableBinding('WIDTH', guid(99))] }
    },
    replaced: FIXED
  }
}

const at = (x: number, y = 0) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
const under = (parent: number, position: string) => ({ guid: guid(parent), position })

/**
 * A page where Row stacks an instance of Label laid out to 254 along its direction, and an
 * instance of Row swaps it for Meter: a hugging component as long as Label, holding Track, an
 * absolutely placed instance of Bar that scales with it.
 */
export function swappedHugRecords(scene: Partial<SwappedHugScene> = {}): NodeChange[] {
  const {
    direction,
    replacement,
    replaced,
    placed,
    row,
    outer,
    outerOverrides,
    outerSavesLength,
    outerSavesBar,
    frame,
    wrapperOverrides,
    swapBy,
    sibling,
    outerScale,
    swapsBar,
    outerSwapsLayer
  } = { ...DEFAULT_SCENE, ...scene }
  const alongRow = (length: number) => along(direction, length)
  const savedHere = (path: number[], length: number) => ({
    guidPath: { guids: path.map((localID) => guid(localID)) },
    size: alongRow(length)
  })
  const swapPath = wrapperOverrides ? [50, 41] : [41]
  const swap = {
    guidPath: { guids: swapPath.map((localID) => guid(localID)) },
    overriddenSymbolID: guid(20)
  }
  const saved = [
    savedHere(swapPath, outerSavesLength),
    ...(outerSavesBar ? [savedHere([...swapPath, 21], BAR_LENGTH)] : [])
  ]
  const byProperty = swapBy !== 'override'
  const swapProperty = {
    componentPropDefs: [
      {
        id: SWAP_PROPERTY,
        type: 'INSTANCE_SWAP',
        initialValue: { guidValue: guid(swapBy === 'default' ? 20 : 30) }
      }
    ]
  }
  const boundToProperty = {
    ...propertyBinding(SWAP_PROPERTY, 'OVERRIDDEN_SYMBOL_ID'),
    componentPropRefs: [{ defID: SWAP_PROPERTY, componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }]
  }
  const barSwap = {
    guidPath: { guids: [...swapPath, 21].map((localID) => guid(localID)) },
    overriddenSymbolID: guid(12)
  }
  const pillRecords = swapsBar
    ? [
        {
          guid: guid(12),
          type: 'SYMBOL',
          name: 'Pill',
          stackMode: direction,
          size: alongRow(PILL_LENGTH),
          parentIndex: under(1, "'")
        },
        {
          guid: guid(13),
          type: 'RECTANGLE',
          size: alongRow(PILL_CONTENT_LENGTH),
          transform: at(10),
          horizontalConstraint: 'SCALE',
          verticalConstraint: 'SCALE',
          stackPositioning: 'ABSOLUTE',
          parentIndex: under(12, '!')
        }
      ]
    : []
  const siblingRecords = sibling
    ? [
        {
          guid: guid(43),
          type: 'RECTANGLE',
          size: alongRow(THICKNESS),
          transform: at(0),
          parentIndex: under(frame ? 42 : 40, '"')
        }
      ]
    : []
  const frameRecords = frame
    ? [
        {
          guid: guid(42),
          type: 'FRAME',
          size: { x: ROW_LENGTH, y: ROW_LENGTH },
          transform: at(0),
          parentIndex: under(40, '!'),
          ...frame
        }
      ]
    : []
  const wrapperRecords = wrapperOverrides
    ? [
        {
          guid: guid(55),
          type: 'SYMBOL',
          name: 'Wrap',
          size: { x: ROW_LENGTH, y: ROW_LENGTH },
          parentIndex: under(1, '&')
        },
        {
          guid: guid(56),
          type: 'INSTANCE',
          size: { x: ROW_LENGTH, y: ROW_LENGTH },
          transform: at(0, 800),
          symbolData: {
            symbolID: guid(55),
            symbolOverrides: [
              ...wrapperOverrides,
              ...(outerSwapsLayer ? [] : [swap]),
              ...(swapsBar ? [barSwap] : [])
            ]
          },
          derivedSymbolData: saved,
          parentIndex: under(1, '(')
        }
      ]
    : []
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: under(0, '!') },
    {
      guid: guid(10),
      type: 'SYMBOL',
      name: 'Bar',
      size: alongRow(280),
      parentIndex: under(1, '!')
    },
    {
      guid: guid(11),
      type: 'ROUNDED_RECTANGLE',
      size: alongRow(280),
      transform: at(0),
      horizontalConstraint: 'STRETCH',
      verticalConstraint: 'STRETCH',
      parentIndex: under(10, '!')
    },
    {
      guid: guid(20),
      type: 'SYMBOL',
      name: 'Meter',
      stackMode: direction,
      size: alongRow(HUGGED_LENGTH),
      parentIndex: under(1, '"'),
      ...replacement
    },
    {
      guid: guid(21),
      type: 'INSTANCE',
      size: alongRow(BAR_LENGTH),
      transform: at(0),
      horizontalConstraint: 'SCALE',
      verticalConstraint: 'SCALE',
      stackPositioning: 'ABSOLUTE',
      symbolData: { symbolID: guid(10) },
      derivedSymbolData: [savedHere([11], BAR_LENGTH)],
      parentIndex: under(20, '!')
    },
    {
      guid: guid(30),
      type: 'SYMBOL',
      name: 'Label',
      stackMode: direction,
      size: alongRow(HUGGED_LENGTH),
      parentIndex: under(1, '#'),
      ...replaced
    },
    {
      guid: guid(31),
      type: 'RECTANGLE',
      size: alongRow(HUGGED_LENGTH),
      transform: at(0),
      parentIndex: under(30, '!')
    },
    {
      guid: guid(40),
      type: 'SYMBOL',
      name: 'Row',
      stackMode: direction === 'HORIZONTAL' ? 'VERTICAL' : 'HORIZONTAL',
      size: { x: ROW_LENGTH, y: ROW_LENGTH },
      parentIndex: under(1, '$'),
      ...(byProperty ? swapProperty : {}),
      ...row
    },
    {
      guid: guid(41),
      type: 'INSTANCE',
      stackMode: direction,
      size: alongRow(SAVED_LENGTH),
      transform: at(0),
      symbolData: { symbolID: guid(30) },
      parentIndex: under(frame ? 42 : 40, '!'),
      ...(byProperty ? boundToProperty : {}),
      ...placed
    },
    ...siblingRecords,
    ...frameRecords,
    {
      guid: guid(50),
      type: 'INSTANCE',
      size: { x: ROW_LENGTH, y: ROW_LENGTH },
      transform: at(0, 400),
      symbolData: {
        symbolID: guid(40),
        symbolOverrides: [
          ...((wrapperOverrides && !outerSwapsLayer) || byProperty
            ? []
            : [{ ...swap, guidPath: { guids: [guid(41)] } }]),
          ...outerOverrides
        ],
        ...(outerScale ? { uniformScaleFactor: outerScale } : {})
      },
      ...(swapBy === 'assignment'
        ? { componentPropAssignments: [{ defID: SWAP_PROPERTY, value: { guidValue: guid(20) } }] }
        : {}),
      derivedSymbolData: wrapperOverrides ? [] : saved,
      parentIndex: wrapperOverrides ? under(55, '!') : under(1, '%'),
      ...outer
    },
    ...wrapperRecords,
    ...pillRecords
  ] as NodeChange[]
}

const MERGED_SWAP_RECORDS = new Set([0, 1, 10, 11, 20, 21, 30, 31])
export const MERGED_OUTER_ID = '1:71'
export const MERGED_SWAPPING_ID = '1:70'

/**
 * A page where an instance of Label swaps its own root for Meter, fixing its length unless told
 * not to, and an outer instance that saves no size of its own expands that instance as its
 * component.
 */
export function mergedSwapRecords({ fixed = true } = {}): NodeChange[] {
  return [
    ...swappedHugRecords().filter(({ guid: id }) => MERGED_SWAP_RECORDS.has(id?.localID ?? -1)),
    {
      guid: guid(70),
      type: 'INSTANCE',
      stackMode: 'HORIZONTAL',
      size: along('HORIZONTAL', SAVED_LENGTH),
      symbolData: {
        symbolID: guid(30),
        symbolOverrides: [
          { guidPath: { guids: [guid(30)] }, overriddenSymbolID: guid(20), ...(fixed ? FIXED : {}) }
        ]
      },
      parentIndex: under(1, '(')
    },
    {
      guid: guid(71),
      type: 'INSTANCE',
      symbolData: { symbolID: guid(70) },
      parentIndex: under(1, ')')
    }
  ] as NodeChange[]
}
