import { propertyBinding } from '#fig-tests/helpers/component-props'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

export const HUGGED_LENGTH = 188
export const SAVED_LENGTH = 254
export const BAR_LENGTH = 164
export const THICKNESS = 24
export const ROW_LENGTH = 284
export const OUTER_ID = '1:50'
export const WRAPPER_ID = '1:56'
/** Pill's length, and that of the rectangle it holds. */
export const PILL_LENGTH = 120
export const PILL_CONTENT_LENGTH = 100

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

export const FIXED = { stackPrimarySizing: 'FIXED' } as const
const SWAP_PROPERTY = guid(90)

const at = (x: number, y = 0) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
const under = (parent: number, position: string) => ({ guid: guid(parent), position })
const overrideAt = (path: number[], fields: Partial<NodeChange>): Partial<NodeChange> => ({
  guidPath: { guids: path.map((localID) => guid(localID)) },
  ...fields
})

/** What Row, its placed layer and the outer instance carry for a swap by Row's property. */
function propertySwap(swapBy: SwapBy): Record<'row' | 'placed' | 'outer', Partial<NodeChange>> {
  if (swapBy === 'override') return { row: {}, placed: {}, outer: {} }
  return {
    row: {
      componentPropDefs: [
        {
          id: SWAP_PROPERTY,
          type: 'INSTANCE_SWAP',
          initialValue: { guidValue: guid(swapBy === 'default' ? 20 : 30) }
        }
      ]
    },
    placed: {
      ...propertyBinding(SWAP_PROPERTY, 'OVERRIDDEN_SYMBOL_ID'),
      componentPropRefs: [{ defID: SWAP_PROPERTY, componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }]
    },
    outer:
      swapBy === 'assignment'
        ? { componentPropAssignments: [{ defID: SWAP_PROPERTY, value: { guidValue: guid(20) } }] }
        : {}
  }
}

/** Bar, Meter holding an instance of it, and Label. */
function componentRecords(
  direction: Direction,
  { replacement, replaced }: Pick<SwappedHugScene, 'replacement' | 'replaced'>
): Partial<NodeChange>[] {
  const alongRow = (length: number) => along(direction, length)
  return [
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
      derivedSymbolData: [overrideAt([11], { size: alongRow(BAR_LENGTH) })],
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
    }
  ]
}

/** Pill, a hugging component holding a rectangle that scales with it. */
function pillRecords(direction: Direction): Partial<NodeChange>[] {
  return [
    {
      guid: guid(12),
      type: 'SYMBOL',
      name: 'Pill',
      stackMode: direction,
      size: along(direction, PILL_LENGTH),
      parentIndex: under(1, "'")
    },
    {
      guid: guid(13),
      type: 'RECTANGLE',
      size: along(direction, PILL_CONTENT_LENGTH),
      transform: at(10),
      horizontalConstraint: 'SCALE',
      verticalConstraint: 'SCALE',
      stackPositioning: 'ABSOLUTE',
      parentIndex: under(12, '!')
    }
  ]
}

/** Row's frame around the layer, and the rectangle after the layer. */
function rowContentRecords(
  direction: Direction,
  { frame, sibling }: Pick<SwappedHugScene, 'frame' | 'sibling'>
): Partial<NodeChange>[] {
  const holder = frame ? 42 : 40
  return [
    ...(sibling
      ? [
          {
            guid: guid(43),
            type: 'RECTANGLE',
            size: along(direction, THICKNESS),
            transform: at(0),
            parentIndex: under(holder, '"')
          }
        ]
      : []),
    ...(frame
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
      : [])
  ]
}

/** Wrap, holding the outer instance, and the instance of Wrap that carries `overrides`. */
function wrapperRecords(
  overrides: Partial<NodeChange>[],
  saved: Partial<NodeChange>[]
): NodeChange[] {
  return [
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
      symbolData: { symbolID: guid(55), symbolOverrides: overrides },
      derivedSymbolData: saved,
      parentIndex: under(1, '(')
    }
  ] as NodeChange[]
}

/**
 * A page where Row stacks an instance of Label laid out to 254 along its direction, and an
 * instance of Row swaps it for Meter: a hugging component as long as Label, holding Track, an
 * absolutely placed instance of Bar that scales with it.
 */
export function swappedHugRecords(scene: Partial<SwappedHugScene> = {}): NodeChange[] {
  const full = { ...DEFAULT_SCENE, ...scene }
  const { direction, wrapperOverrides, outerSwapsLayer, swapsBar } = full
  const alongRow = (length: number) => along(direction, length)
  const layerPath = wrapperOverrides ? [50, 41] : [41]
  const saved = [
    overrideAt(layerPath, { size: alongRow(full.outerSavesLength) }),
    ...(full.outerSavesBar ? [overrideAt([...layerPath, 21], { size: alongRow(BAR_LENGTH) })] : [])
  ]
  const swap = (path: number[]) => overrideAt(path, { overriddenSymbolID: guid(20) })
  const byProperty = propertySwap(full.swapBy)
  // The outer instance swaps the layer unless a property or the wrapping instance does.
  const outerSwaps = full.swapBy === 'override' && (!wrapperOverrides || outerSwapsLayer)
  const wrapping = wrapperOverrides && [
    ...wrapperOverrides,
    ...(outerSwapsLayer ? [] : [swap(layerPath)]),
    ...(swapsBar ? [overrideAt([...layerPath, 21], { overriddenSymbolID: guid(12) })] : [])
  ]
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: under(0, '!') },
    ...componentRecords(direction, full),
    {
      guid: guid(40),
      type: 'SYMBOL',
      name: 'Row',
      stackMode: direction === 'HORIZONTAL' ? 'VERTICAL' : 'HORIZONTAL',
      size: { x: ROW_LENGTH, y: ROW_LENGTH },
      parentIndex: under(1, '$'),
      ...byProperty.row,
      ...full.row
    },
    {
      guid: guid(41),
      type: 'INSTANCE',
      stackMode: direction,
      size: alongRow(SAVED_LENGTH),
      transform: at(0),
      symbolData: { symbolID: guid(30) },
      parentIndex: under(full.frame ? 42 : 40, '!'),
      ...byProperty.placed,
      ...full.placed
    },
    ...rowContentRecords(direction, full),
    {
      guid: guid(50),
      type: 'INSTANCE',
      size: { x: ROW_LENGTH, y: ROW_LENGTH },
      transform: at(0, 400),
      symbolData: {
        symbolID: guid(40),
        symbolOverrides: [...(outerSwaps ? [swap([41])] : []), ...full.outerOverrides],
        ...(full.outerScale ? { uniformScaleFactor: full.outerScale } : {})
      },
      ...byProperty.outer,
      derivedSymbolData: wrapping ? [] : saved,
      parentIndex: wrapping ? under(55, '!') : under(1, '%'),
      ...full.outer
    },
    ...(wrapping ? wrapperRecords(wrapping, saved) : []),
    ...(swapsBar ? pillRecords(direction) : [])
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
          overrideAt([30], { overriddenSymbolID: guid(20), ...(fixed ? FIXED : {}) })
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
