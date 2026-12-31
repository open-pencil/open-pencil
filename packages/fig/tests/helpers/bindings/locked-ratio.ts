import type { Vector } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

export const PAGE = guid(2)
export const COLLECTION = guid(3)
export const MODES = [guid(10), guid(11)]
const IN_SECOND_MODE = {
  entries: [{ variableSetID: { guid: COLLECTION }, variableModeID: MODES[1] }]
}

type SizeField = 'WIDTH' | 'HEIGHT'

export function documentRecords(values: Record<number, readonly number[]>): NodeChange[] {
  return [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: PAGE, type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
    {
      guid: COLLECTION,
      type: 'VARIABLE_SET',
      variableSetModes: MODES.map((id, index) => ({ id, name: `Mode ${index}` }))
    },
    ...Object.entries(values).map(([localID, perMode]) => ({
      guid: guid(Number(localID)),
      type: 'VARIABLE' as const,
      variableResolvedType: 'FLOAT' as const,
      variableSetID: { guid: COLLECTION },
      variableDataValues: {
        entries: MODES.map((modeID, index) => ({
          modeID,
          variableData: { dataType: 'FLOAT' as const, value: { floatValue: perMode[index] } }
        }))
      }
    }))
  ]
}

export function bindings(
  fields: Partial<Record<SizeField, number>>
): NodeChange['variableConsumptionMap'] {
  return {
    entries: Object.entries(fields).map(([variableField, variable]) => ({
      variableField: variableField as SizeField,
      variableData: { dataType: 'ALIAS' as const, value: { alias: { guid: guid(variable) } } }
    }))
  }
}

export function boundRectangle(
  size: Vector | undefined,
  ratio: NodeChange['targetAspectRatio'],
  fields: Partial<Record<SizeField, number>>
): NodeChange {
  return {
    guid: guid(20),
    type: 'RECTANGLE',
    parentIndex: { guid: PAGE, position: 'a' },
    size,
    targetAspectRatio: ratio,
    variableConsumptionMap: bindings(fields)
  }
}

function componentRecords(layer: Partial<NodeChange>) {
  return [
    { guid: guid(30), type: 'SYMBOL', parentIndex: { guid: PAGE, position: 'a' } },
    {
      guid: guid(31),
      type: 'RECTANGLE',
      parentIndex: { guid: guid(30), position: 'a' },
      size: { x: 40, y: 20 },
      ...layer
    }
  ]
}

export function instanceRecords(child: Partial<NodeChange>, override: Partial<NodeChange>) {
  return [
    ...documentRecords({ 5: [20, 60] }),
    ...componentRecords({ targetAspectRatio: { value: { x: 2, y: 1 } }, ...child }),
    {
      guid: guid(32),
      type: 'INSTANCE',
      parentIndex: { guid: PAGE, position: 'b' },
      variableModeBySetMap: IN_SECOND_MODE,
      symbolData: {
        symbolID: guid(30),
        symbolOverrides: [{ guidPath: { guids: [guid(31)] }, ...override }]
      }
    }
  ] as NodeChange[]
}

export function nestedInstanceRecords(
  child: Partial<NodeChange>,
  outerOverride: Partial<NodeChange>
): NodeChange[] {
  return [
    ...componentRecords(child),
    { guid: guid(40), type: 'SYMBOL', parentIndex: { guid: PAGE, position: 'b' } },
    {
      guid: guid(41),
      type: 'INSTANCE',
      parentIndex: { guid: guid(40), position: 'a' },
      symbolData: { symbolID: guid(30), symbolOverrides: [] }
    },
    {
      guid: guid(42),
      type: 'INSTANCE',
      parentIndex: { guid: PAGE, position: 'c' },
      variableModeBySetMap: IN_SECOND_MODE,
      symbolData: {
        symbolID: guid(40),
        symbolOverrides: [{ guidPath: { guids: [guid(41), guid(31)] }, ...outerOverride }]
      }
    }
  ] as NodeChange[]
}

export function inAutoLayoutRow(layer: NodeChange, layout: Partial<NodeChange>): NodeChange[] {
  return [
    {
      guid: guid(19),
      type: 'FRAME',
      parentIndex: { guid: PAGE, position: 'a' },
      size: { x: 300, y: 100 },
      stackMode: 'HORIZONTAL'
    },
    { ...layer, parentIndex: { guid: guid(19), position: 'a' }, ...layout }
  ]
}

const TWO_TO_ONE = { value: { x: 2, y: 1 } }
const GRID = { stackMode: 'GRID' as const }

/** A column whose minimum and maximum differ, so its grid opens as a plain frame. */
const MIXED_COLUMN: Partial<NodeChange> = {
  gridColumns: { entries: [{ id: guid(12), position: '!' }] },
  gridColumnsSizing: {
    entries: [
      {
        id: guid(12),
        trackSize: { minSizing: { type: 'HUG', value: 1 }, maxSizing: { type: 'FLEX', value: 1 } }
      }
    ]
  }
}

/** A grid with a locked ratio that binds one size, with the other fields it saves. */
const gridBinding = (size: SizeField, fields: Partial<NodeChange>): NodeChange[] => [
  ...documentRecords({ 5: [60, 60] }),
  {
    ...boundRectangle({ x: 40, y: 20 }, TWO_TO_ONE, { [size]: 5 }),
    type: 'FRAME',
    ...GRID,
    ...fields
  }
]

/** A layer in a grid with a locked ratio that binds one size, with the fields that place it. */
const inGrid = (size: SizeField, layer: Partial<NodeChange>, parent: Partial<NodeChange> = {}) => {
  const [grid, child] = inAutoLayoutRow(
    boundRectangle({ x: 40, y: 20 }, TWO_TO_ONE, { [size]: 5 }),
    layer
  )
  return [...documentRecords({ 5: [60, 60] }), { ...grid, ...GRID, ...parent }, child]
}

const BOUND_HEIGHT = bindings({ HEIGHT: 5 })

export const LOCKED_RATIO_DOCUMENTS: Record<string, NodeChange[]> = {
  'a bound height': [
    ...documentRecords({ 5: [40, 40] }),
    boundRectangle({ x: 100, y: 50 }, TWO_TO_ONE, { HEIGHT: 5 })
  ],
  'a bound width': [
    ...documentRecords({ 5: [120, 120] }),
    boundRectangle({ x: 20, y: 20 }, { value: { x: 160, y: 90 } }, { WIDTH: 5 })
  ],
  'two bound sizes': [
    ...documentRecords({ 5: [70, 70], 6: [30, 30] }),
    boundRectangle({ x: 20, y: 20 }, TWO_TO_ONE, { WIDTH: 5, HEIGHT: 6 })
  ],
  'a bound height on a layer with no saved size': [
    ...documentRecords({ 5: [20, 20] }),
    boundRectangle(undefined, TWO_TO_ONE, { HEIGHT: 5 })
  ],
  'a bound height on a layer with no saved size and no locked ratio': [
    ...documentRecords({ 5: [20, 20] }),
    boundRectangle(undefined, undefined, { HEIGHT: 5 })
  ],
  'a bound width on a layer with no saved size and no locked ratio': [
    ...documentRecords({ 5: [20, 20] }),
    boundRectangle(undefined, undefined, { WIDTH: 5 })
  ],
  'a bound height equal to the side a layer with no saved size counts as': [
    ...documentRecords({ 5: [100, 100] }),
    boundRectangle(undefined, TWO_TO_ONE, { HEIGHT: 5 })
  ],
  'a bound height equal to the saved one': [
    ...documentRecords({ 5: [20, 20] }),
    boundRectangle({ x: 50, y: 20 }, TWO_TO_ONE, { HEIGHT: 5 })
  ],
  'a width filling an auto layout row': [
    ...documentRecords({ 5: [40, 40] }),
    ...inAutoLayoutRow(boundRectangle({ x: 20, y: 20 }, TWO_TO_ONE, { HEIGHT: 5 }), {
      stackChildPrimaryGrow: 1
    })
  ],
  'a height stretched across an auto layout row': [
    ...documentRecords({ 5: [40, 40] }),
    ...inAutoLayoutRow(boundRectangle({ x: 20, y: 20 }, TWO_TO_ONE, { WIDTH: 5 }), {
      stackChildAlignSelf: 'STRETCH'
    })
  ],
  'a fixed width in an auto layout row': [
    ...documentRecords({ 5: [40, 40] }),
    ...inAutoLayoutRow(boundRectangle({ x: 20, y: 20 }, TWO_TO_ONE, { HEIGHT: 5 }), {})
  ],
  'a bound width of a grid that hugs its height': gridBinding('WIDTH', {
    stackPrimarySizing: 'FIXED',
    stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'
  }),
  'a bound width of a grid with a fixed height': gridBinding('WIDTH', {
    stackPrimarySizing: 'FIXED',
    stackCounterSizing: 'FIXED'
  }),
  'a bound height of a grid that opens as a plain frame': gridBinding('HEIGHT', MIXED_COLUMN),
  'a width filling a cell of a grid that opens as a plain frame': inGrid(
    'HEIGHT',
    { stackChildPrimaryGrow: 1 },
    MIXED_COLUMN
  ),
  'a width filling a grid cell': inGrid('HEIGHT', { stackChildPrimaryGrow: 1 }),
  'a height stretched in a grid cell': inGrid('WIDTH', { stackChildAlignSelf: 'STRETCH' }),
  'a height in a grid that stretches its rows': inGrid(
    'WIDTH',
    {},
    { stackCounterAlign: 'STRETCH' }
  ),
  'a height the component binds in an instance mode': instanceRecords(
    { variableConsumptionMap: BOUND_HEIGHT },
    {}
  ),
  'a height the instance binds': instanceRecords({}, { variableConsumptionMap: BOUND_HEIGHT }),
  'an instance that unlocks the ratio': instanceRecords(
    { variableConsumptionMap: BOUND_HEIGHT },
    { targetAspectRatio: {} as NodeChange['targetAspectRatio'] }
  ),
  'an instance that overrides the size': instanceRecords(
    { variableConsumptionMap: BOUND_HEIGHT },
    { size: { x: 50, y: 30 } }
  ),
  'an outer instance that overrides the size': [
    ...documentRecords({ 5: [20, 60] }),
    ...nestedInstanceRecords(
      { targetAspectRatio: TWO_TO_ONE, variableConsumptionMap: BOUND_HEIGHT },
      { size: { x: 50, y: 30 } }
    )
  ],
  'text on a path that sizes to its content': [
    ...documentRecords({ 5: [40, 40] }),
    {
      ...boundRectangle({ x: 100, y: 50 }, TWO_TO_ONE, { HEIGHT: 5 }),
      type: 'TEXT_PATH',
      textAutoResize: 'WIDTH_AND_HEIGHT',
      textData: { characters: 'a' }
    }
  ]
}
