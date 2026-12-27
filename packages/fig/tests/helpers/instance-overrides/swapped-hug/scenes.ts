import {
  along,
  BAR_LENGTH,
  type Direction,
  FIXED,
  HUGGED_LENGTH,
  ROW_LENGTH,
  SAVED_LENGTH,
  type SwappedHugScene
} from '#fig-tests/helpers/instance-overrides/swapped-hug/records'
import { variableBinding } from '#fig-tests/helpers/swapped-layer'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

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
