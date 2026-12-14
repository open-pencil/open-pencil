import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

import { nestedScaledText } from '../instance-overrides/nested-scale'

const ALIASES = guid(20)
const ALIASES_MODE = guid(21)
const SIZES = guid(22)
const DEFAULT_SIZE = guid(23)
const LARGE_SIZE = guid(24)
const SIZE = guid(25)
const ALIAS = guid(26)

/**
 * A size of 12, or 24 in the Large mode of its own collection, and in another collection a
 * variable that names it, which a layer binds.
 */
const RESOURCES = [
  {
    guid: SIZES,
    type: 'VARIABLE_SET',
    variableSetModes: [
      { id: DEFAULT_SIZE, name: 'Default', sortPosition: 'a' },
      { id: LARGE_SIZE, name: 'Large', sortPosition: 'b' }
    ]
  },
  {
    guid: SIZE,
    type: 'VARIABLE',
    variableResolvedType: 'FLOAT',
    variableSetID: { guid: SIZES },
    variableDataValues: {
      entries: [
        { modeID: DEFAULT_SIZE, variableData: { dataType: 'FLOAT', value: { floatValue: 12 } } },
        { modeID: LARGE_SIZE, variableData: { dataType: 'FLOAT', value: { floatValue: 24 } } }
      ]
    }
  },
  {
    guid: ALIASES,
    type: 'VARIABLE_SET',
    variableSetModes: [{ id: ALIASES_MODE, name: 'Default', sortPosition: 'a' }]
  },
  {
    guid: ALIAS,
    type: 'VARIABLE',
    variableResolvedType: 'FLOAT',
    variableSetID: { guid: ALIASES },
    variableDataValues: {
      entries: [
        {
          modeID: ALIASES_MODE,
          variableData: { dataType: 'ALIAS', value: { alias: { guid: SIZE } } }
        }
      ]
    }
  }
] as NodeChange[]

const BOUND_TO_ALIAS = {
  parameterConsumptionMap: {
    entries: [
      {
        variableField: 'FONT_SIZE',
        variableData: {
          dataType: 'ALIAS',
          resolvedDataType: 'FLOAT',
          value: { alias: { guid: ALIAS } }
        }
      }
    ]
  }
}

const LARGE = {
  variableModeBySetMap: {
    entries: [{ variableSetID: { guid: SIZES }, variableModeID: LARGE_SIZE }]
  }
}

/** A text in a frame set to the Large size mode, its font size bound to the alias. */
export function framedAliasText(): NodeChange[] {
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
    {
      guid: guid(2),
      type: 'FRAME',
      parentIndex: { guid: guid(1), position: '!' },
      size: { x: 200, y: 100 },
      ...LARGE
    },
    {
      guid: guid(3),
      type: 'TEXT',
      parentIndex: { guid: guid(2), position: '!' },
      size: { x: 60, y: 20 },
      textData: { characters: 'Label' },
      fontSize: 12,
      ...BOUND_TO_ALIAS
    },
    ...RESOURCES
  ] as NodeChange[]
}

/**
 * `nestedScaledText` unscaled, its font size bound to the alias and the outer instance set to the
 * Large size mode, which the text two instances down takes.
 */
export function nestedAliasText(): NodeChange[] {
  const records = nestedScaledText({ fontSize: 12, letterSpacing: 1, lineHeight: 12 }, 1, 1)
  Object.assign(expectDefined(records.find((record) => record.type === 'TEXT')), BOUND_TO_ALIAS)
  Object.assign(expectDefined(records.find((record) => record.guid?.localID === 5)), LARGE)
  return [...records, ...RESOURCES]
}

/** The documents a bound alias across collections is read from, by name. */
export const ALIAS_MODE_DOCUMENTS = { framed: framedAliasText(), nested: nestedAliasText() }
