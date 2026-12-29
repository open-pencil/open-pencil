import { expect, test } from 'bun:test'

import { COLLECTION, documentRecords, MODES, PAGE } from '#fig-tests/helpers/bindings/locked-ratio'
import {
  STALE_WIDE_WIDTH,
  swappedDocument,
  WIDE_WIDTH
} from '#fig-tests/helpers/bindings/swapped-width'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { boundTo, expectSameShown, readerShown } from '#fig-tests/helpers/scene-graph-crate/shown'

import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

const STYLE = guid(30)
const RANGE_STYLE = guid(31)
const SIZE = 40
const WEIGHT = 41
const LENGTH = 42

const textStyle = (id: GUID, fields: Record<string, number>): NodeChange => ({
  guid: id,
  type: 'TEXT',
  styleType: 'TEXT',
  parentIndex: { guid: PAGE, position: '!' },
  fontSize: 14,
  parameterConsumptionMap: boundTo(fields)
})

/** The layer both readers show for one with these fields, its variables 20, 700 and 3. */
async function shownInBoth(layer: Partial<NodeChange>): Promise<SceneNode> {
  const records: NodeChange[] = [
    ...documentRecords({ [SIZE]: [20, 24], [WEIGHT]: [700, 400], [LENGTH]: [3, 6] }),
    textStyle(STYLE, { FONT_SIZE: SIZE }),
    textStyle(RANGE_STYLE, { FONT_SIZE: SIZE, FONT_STYLE: WEIGHT, LINE_HEIGHT: LENGTH }),
    {
      guid: guid(50),
      name: 'Bound',
      parentIndex: { guid: PAGE, position: 'z' },
      size: { x: 100, y: 40 },
      ...layer
    }
  ]
  const file = await figArchiveOf(records, [new Uint8Array([0])])
  const { named } = await expectSameShown(new Uint8Array(file))
  return named('Bound')
}

/** A one-letter text whose glyph Figma saved at `fontSize`. */
const shapedText = (fontSize: number): Partial<NodeChange> => ({
  type: 'TEXT',
  fontSize: 14,
  textData: { characters: 'A' },
  derivedTextData: {
    layoutSize: { x: 12, y: 24 },
    glyphs: [
      { commandsBlob: 0, position: { x: 0, y: 18 }, fontSize, firstCharacter: 0, advance: 12 }
    ]
  }
})

test.each([
  ['keeps glyphs shaped at the size its style gives', 20, 1],
  ['drops glyphs shaped at another size', 14, 0]
])('a text both readers show %s', async (_, glyphSize, glyphs) => {
  const text = await shownInBoth({ ...shapedText(glyphSize), styleIdForText: { guid: STYLE } })
  expect(text.fontSize).toBe(20)
  expect(text.derivedTextGlyphs ?? []).toHaveLength(glyphs)
  expect(text.derivedLayout != null).toBe(glyphs > 0)
})

test('a text both readers show drops its glyphs for a size it binds itself, at any glyph size', async () => {
  const text = await shownInBoth({
    ...shapedText(20),
    variableConsumptionMap: boundTo({ FONT_SIZE: SIZE })
  })
  expect(text.fontSize).toBe(20)
  expect(text.derivedTextGlyphs ?? []).toHaveLength(0)
})

test('a range of a text takes what its style binds in both readers', async () => {
  const text = await shownInBoth({
    ...shapedText(14),
    textData: {
      characters: 'AB',
      characterStyleIDs: [0, 1],
      styleOverrideTable: [{ styleID: 1, fontSize: 14, styleIdForText: { guid: RANGE_STYLE } }]
    }
  })
  expect(text.fontSize).toBe(14)
  expect(text.styleRuns.map(({ style }) => style)).toMatchObject([
    { fontSize: 20, fontWeight: 700, lineHeight: { value: 3, unit: 'PIXELS' } }
  ])
})

test('a bound stroke weight and bound gaps show in both readers', async () => {
  const frame = await shownInBoth({
    type: 'FRAME',
    strokeWeight: 1,
    strokePaints: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    variableConsumptionMap: boundTo({
      STROKE_WEIGHT: LENGTH,
      MIN_WIDTH: SIZE,
      GRID_ROW_GAP: LENGTH,
      GRID_COLUMN_GAP: SIZE
    })
  })
  expect(frame.strokes.map(({ weight }) => weight)).toEqual([3])
  expect(frame).toMatchObject({ strokeWeight: 3, minWidth: 20, gridRowGap: 3, gridColumnGap: 20 })
})

const FAMILY = 43
const FACE = 44
const FONT_STYLES: Record<string, number> = { FONT_FAMILY: FAMILY, FONT_STYLE: FACE }

const stringVariable = (id: number, texts: readonly string[]): NodeChange => ({
  guid: guid(id),
  type: 'VARIABLE',
  variableResolvedType: 'STRING',
  variableSetID: { guid: COLLECTION },
  variableDataValues: {
    entries: MODES.map((modeID, mode) => ({
      modeID,
      variableData: {
        dataType: 'STRING',
        resolvedDataType: 'STRING',
        value: { textValue: texts[mode] }
      }
    }))
  }
})

/** Binds font fields to the variables of a face as Figma does: its style's inside a wrapper. */
const boundFont = (...fields: string[]): NodeChange['variableConsumptionMap'] => ({
  entries: fields.map((variableField): VariableConsumptionEntry => {
    const alias = {
      dataType: 'ALIAS' as const,
      resolvedDataType: 'STRING' as const,
      value: { alias: { guid: guid(FONT_STYLES[variableField]) } }
    }
    if (variableField !== 'FONT_STYLE') return { variableField: 'FONT_FAMILY', variableData: alias }
    return {
      variableField,
      variableData: {
        dataType: 'FONT_STYLE',
        resolvedDataType: 'FONT_STYLE',
        value: { fontStyleValue: { asString: alias } }
      }
    }
  })
})

const ROBOTO = { family: 'Roboto', style: 'Regular', postscript: 'Roboto-Regular' }
const FONT_STYLE_NODE = guid(32)
const SIZED_FONT_STYLE = guid(33)
const SECOND_MODE = {
  entries: [{ variableSetID: { guid: COLLECTION }, variableModeID: MODES[1] }]
}

/** The text named "Bound", in an instance in the second mode, as both readers show it. */
async function fontShownInBoth(
  text: Partial<NodeChange>,
  override: Partial<NodeChange> = {}
): Promise<SceneNode> {
  const records: NodeChange[] = [
    ...documentRecords({ [SIZE]: [24, 20], [WEIGHT]: [700, 500] }),
    stringVariable(FAMILY, ['Roboto', 'Inter']),
    stringVariable(FACE, ['Medium', 'Bold Italic']),
    textStyle(STYLE, { LINE_HEIGHT: WEIGHT }),
    {
      ...textStyle(FONT_STYLE_NODE, {}),
      parameterConsumptionMap: boundFont('FONT_FAMILY', 'FONT_STYLE')
    },
    {
      ...textStyle(SIZED_FONT_STYLE, {}),
      parameterConsumptionMap: {
        entries: [
          ...(boundTo({ FONT_SIZE: SIZE })?.entries ?? []),
          ...(boundFont('FONT_FAMILY', 'FONT_STYLE')?.entries ?? [])
        ]
      }
    },
    {
      guid: guid(50),
      type: 'SYMBOL',
      parentIndex: { guid: PAGE, position: 'b' },
      size: { x: 100, y: 40 }
    },
    {
      ...shapedText(14),
      guid: guid(51),
      parentIndex: { guid: guid(50), position: 'a' },
      size: { x: 100, y: 40 },
      fontName: ROBOTO,
      ...text
    },
    {
      guid: guid(52),
      type: 'INSTANCE',
      name: 'Bound',
      parentIndex: { guid: PAGE, position: 'c' },
      size: { x: 100, y: 40 },
      variableModeBySetMap: SECOND_MODE,
      symbolData: {
        symbolID: guid(50),
        symbolOverrides: [{ guidPath: { guids: [guid(51)] }, name: 'Text', ...override }]
      } as NodeChange['symbolData']
    }
  ]
  const file = new Uint8Array(await figArchiveOf(records, [new Uint8Array([0])]))
  await expectSameShown(file)
  const layers = readerShown(file).pages.flatMap((page) => page.layers)
  return expectDefined(layers[layers.findIndex(({ name }) => name === 'Bound') + 1], 'text')
}

const BOUND_FACE = { fontFamily: 'Inter', fontStyle: 'Bold Italic', fontWeight: 700, italic: true }
const OWN_FACE = { fontFamily: 'Roboto', fontStyle: 'Regular', fontWeight: 400, italic: false }
const WEIGHT_ALIAS = {
  dataType: 'ALIAS' as const,
  resolvedDataType: 'FLOAT' as const,
  value: { alias: { guid: guid(WEIGHT) } }
}
const FONTS = { variableConsumptionMap: boundFont('FONT_FAMILY', 'FONT_STYLE') }

test.each<[string, Partial<NodeChange>, Partial<NodeChange>, Partial<SceneNode>]>([
  ['it binds', FONTS, {}, BOUND_FACE],
  ['its override binds', {}, FONTS, BOUND_FACE],
  ['its text style binds', { styleIdForText: { guid: FONT_STYLE_NODE } }, {}, BOUND_FACE],
  [
    'its text style binds, not the one it binds itself',
    {
      variableConsumptionMap: boundTo({ FONT_FAMILY: SIZE }),
      styleIdForText: { guid: FONT_STYLE_NODE }
    },
    {},
    BOUND_FACE
  ],
  [
    'it has itself while its text style binds none',
    { ...FONTS, styleIdForText: { guid: STYLE } },
    {},
    OWN_FACE
  ],
  ['its override sets', FONTS, { fontName: ROBOTO }, OWN_FACE],
  [
    'it has itself where only its weight is bound',
    {
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'FONT_STYLE',
            variableData: {
              dataType: 'FONT_STYLE',
              resolvedDataType: 'FONT_STYLE',
              value: { fontStyleValue: { asFloat: WEIGHT_ALIAS } }
            }
          }
        ]
      }
    },
    {},
    OWN_FACE
  ]
])('a text shows the font %s in both readers', async (_, text, override, face) => {
  expect(await fontShownInBoth(text, override)).toMatchObject(face)
})

test('a range of a text shows the font it or its style binds in both readers', async () => {
  const text = await fontShownInBoth({
    textData: {
      characters: 'ABCD',
      characterStyleIDs: [0, 1, 2, 3],
      styleOverrideTable: [
        {
          styleID: 1,
          fontName: ROBOTO,
          parameterConsumptionMap: boundFont('FONT_FAMILY', 'FONT_STYLE')
        },
        { styleID: 2, fontName: ROBOTO, styleIdForText: { guid: FONT_STYLE_NODE } },
        { styleID: 3, fontName: ROBOTO, ...FONTS, styleIdForText: { guid: STYLE } }
      ]
    }
  })
  expect(text.styleRuns.map(({ style }) => style)).toMatchObject([BOUND_FACE, BOUND_FACE, OWN_FACE])
})

test('a range drops the glyphs of the font it had, at the size its style gives too', async () => {
  const text = await fontShownInBoth({
    ...shapedText(20),
    textData: {
      characters: 'A',
      characterStyleIDs: [1],
      styleOverrideTable: [
        { styleID: 1, fontSize: 14, fontName: ROBOTO, styleIdForText: { guid: SIZED_FONT_STYLE } }
      ]
    }
  })
  expect(text.styleRuns.map(({ style }) => style)).toMatchObject([{ ...BOUND_FACE, fontSize: 20 }])
  expect(text.derivedTextGlyphs ?? []).toHaveLength(0)
})

const FIXTURES = [
  'circle-text.fig',
  'gold-preview.fig',
  'slots.fig',
  'variable-override-precedence.fig'
]

test.each(FIXTURES)(
  'the scene graph crate shows the layers of %s as the reader opens them',
  async (fixture) => {
    await expectSameShown(readFixtureBytes(fixture))
  }
)

test.each([
  ['override', WIDE_WIDTH],
  ['override', STALE_WIDE_WIDTH],
  ['property', WIDE_WIDTH],
  ['property', STALE_WIDE_WIDTH]
] as const)(
  'a layer swapped by an outer %s takes the width its replacement binds in both readers, saved %d wide',
  async (swap, savedWidth) => {
    const file = await figArchiveOf(swappedDocument(swap, savedWidth))
    const { shown } = await expectSameShown(new Uint8Array(file))
    const swapped = shown.filter(({ name, type }) => name === 'Wide' && type === 'INSTANCE')
    expect(swapped.map(({ width }) => width)).toEqual([WIDE_WIDTH])
  }
)
