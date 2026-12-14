import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

/** The placed instance of `nestedScaledText`, whose text sits in an inner instance. */
export const NESTED_SCALE_OUTER = guid(5)

function childOf(parent: number, position: string) {
  return { parentIndex: { guid: guid(parent), position } }
}

function pixels(value: number) {
  return { value, units: 'PIXELS' }
}

/**
 * A text in a component, an instance of it scaled `inner` inside a second component, and an
 * instance of that one scaled `outer` on the page, with no lengths saved for either instance.
 * A file stores scales at float32, as Figma saves `uniformScaleFactor`.
 */
export function nestedScaledText(
  text: { fontSize: number; letterSpacing: number; lineHeight: number },
  inner: number,
  outer: number
): NodeChange[] {
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', ...childOf(0, '!') },
    { guid: guid(2), type: 'SYMBOL', ...childOf(1, '!'), size: { x: 120, y: 40 } },
    {
      guid: guid(3),
      type: 'TEXT',
      ...childOf(2, '!'),
      size: { x: 60, y: 20 },
      textData: { characters: 'Scaled' },
      fontSize: text.fontSize,
      letterSpacing: pixels(text.letterSpacing),
      lineHeight: pixels(text.lineHeight)
    },
    { guid: guid(4), type: 'SYMBOL', ...childOf(1, '"'), size: { x: 300, y: 120 } },
    {
      guid: guid(6),
      type: 'INSTANCE',
      ...childOf(4, '!'),
      size: { x: 120 * inner, y: 40 * inner },
      symbolData: { symbolID: guid(2), uniformScaleFactor: Math.fround(inner) }
    },
    {
      guid: NESTED_SCALE_OUTER,
      type: 'INSTANCE',
      ...childOf(1, '#'),
      size: { x: 300 * outer, y: 120 * outer },
      symbolData: { symbolID: guid(4), uniformScaleFactor: Math.fround(outer) }
    }
  ] as NodeChange[]
}

/** The variable `boundNestedScaledText` binds, and its one mode. */
export const NESTED_SCALE_VARIABLE = guid(13)
export const NESTED_SCALE_MODE = guid(11)
const INNER_INSTANCE = guid(6)
const TEXT = guid(3)

/** Where a binding of the nested text's font size is declared. */
export type NestedBindingPlacement = 'component' | 'inner override' | 'outer override'

const FONT_SIZE_BINDING = {
  parameterConsumptionMap: {
    entries: [
      {
        variableField: 'FONT_SIZE',
        variableData: {
          dataType: 'ALIAS',
          resolvedDataType: 'FLOAT',
          value: { alias: { guid: NESTED_SCALE_VARIABLE } }
        }
      }
    ]
  }
}

/** The instance `id` binds the font size of the layer at `path` as its override. */
function overrideIn(records: NodeChange[], id: number, path: GUID[]): void {
  const symbolData = expectDefined(
    records.find((record) => record.guid?.localID === id)?.symbolData
  )
  Object.assign(symbolData, {
    symbolOverrides: [{ guidPath: { guids: path }, ...FONT_SIZE_BINDING }]
  })
}

/**
 * `nestedScaledText` scaled 1.2 inside 1.3 with its font size of `size` bound to a variable of
 * `size`, declared where `placement` says (unbound for `null`), and the glyphs Figma saves for the
 * text at that size, their outline in blob 0.
 */
export function boundNestedScaledText(
  placement: NestedBindingPlacement | null,
  size: number
): NodeChange[] {
  const records = nestedScaledText({ fontSize: size, letterSpacing: 1, lineHeight: 12 }, 1.2, 1.3)
  const text = expectDefined(records.find((record) => record.type === 'TEXT'))
  text.derivedTextData = {
    layoutSize: { x: 60, y: 20 },
    glyphs: [
      { commandsBlob: 0, position: { x: 0, y: 10 }, fontSize: size, firstCharacter: 0, advance: 6 }
    ]
  }
  if (placement === 'component') Object.assign(text, FONT_SIZE_BINDING)
  if (placement === 'inner override') {
    overrideIn(records, INNER_INSTANCE.localID, [TEXT])
  }
  if (placement === 'outer override') {
    overrideIn(records, NESTED_SCALE_OUTER.localID, [INNER_INSTANCE, TEXT])
  }
  records.push(
    {
      guid: guid(10),
      type: 'VARIABLE_SET',
      variableSetModes: [{ id: NESTED_SCALE_MODE, name: 'Mode', sortPosition: 'a' }]
    },
    {
      guid: NESTED_SCALE_VARIABLE,
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(10) },
      variableDataValues: {
        entries: [
          {
            modeID: NESTED_SCALE_MODE,
            variableData: { dataType: 'FLOAT', value: { floatValue: size } }
          }
        ]
      }
    }
  )
  return records
}
