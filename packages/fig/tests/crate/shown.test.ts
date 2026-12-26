import { expect, test } from 'bun:test'

import { documentRecords, PAGE } from '#fig-tests/helpers/bindings/locked-ratio'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { readBoundLayersWithCrate } from '#fig-tests/helpers/scene-graph-crate/layers'
import { readerShown, shownDifferences } from '#fig-tests/helpers/scene-graph-crate/shown'

import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { guid } from '@open-pencil/test-support/fig/guid'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

/** Compares the layers both show, and gives the one named "Bound" as the reader opens it. */
async function expectSameShown(file: Uint8Array): Promise<SceneNode | undefined> {
  const reader = readerShown(file)
  const { compared, differences } = shownDifferences(reader, await readBoundLayersWithCrate(file))
  expect(differences.slice(0, 20)).toEqual([])
  expect(compared).toBeGreaterThan(0)
  return reader.pages.flatMap(({ layers }) => layers).find(({ name }) => name === 'Bound')
}

const STYLE = guid(30)
const RANGE_STYLE = guid(31)
const SIZE = 40
const WEIGHT = 41
const LENGTH = 42

/** What binds fields to number variables, by the field Figma names. */
const boundTo = (fields: Record<string, number>): NodeChange['variableConsumptionMap'] => ({
  entries: Object.entries(fields).map(([variableField, variable]) => ({
    variableField: variableField as VariableConsumptionEntry['variableField'],
    variableData: {
      dataType: 'ALIAS',
      resolvedDataType: 'FLOAT',
      value: { alias: { guid: guid(variable) } }
    }
  }))
})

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
  const shown = await expectSameShown(
    new Uint8Array(await figArchiveOf(records, [new Uint8Array([0])]))
  )
  if (!shown) throw new Error('The reader opened no bound layer')
  return shown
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
