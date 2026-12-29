import { expect, test } from 'bun:test'

import { documentRecords, PAGE } from '#fig-tests/helpers/bindings/locked-ratio'
import {
  STALE_WIDE_WIDTH,
  swappedDocument,
  WIDE_WIDTH
} from '#fig-tests/helpers/bindings/swapped-width'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { boundTo, expectSameShown, readerShown } from '#fig-tests/helpers/scene-graph-crate/shown'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { GUID } from '@open-pencil/scene-graph/primitives'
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

const slotContent = (dataType: 'SLOT_CONTENT_ID' | 'PROP_REF', value: object) => ({
  value,
  dataType,
  resolvedDataType: 'SLOT_CONTENT_ID'
})

/** A card with a title and a slot, and a doubled instance of it that assigns its content. */
const scaledCard = (swapped: boolean) => {
  const [card, property, content, other] = [guid(60), guid(61), guid(70), guid(80)]
  const shows = (target: GUID) =>
    slotContent('SLOT_CONTENT_ID', { slotContentIdValue: { guid: target } })
  const box = (id: GUID, name: string, parent: GUID) => ({
    guid: id,
    type: 'FRAME',
    name,
    parentIndex: { guid: parent, position: 'b' },
    size: { x: 30, y: 10 },
    transform: { m00: 1, m01: 0, m02: 4, m10: 0, m11: 1, m12: 6 },
    cornerRadius: 2
  })
  const component = (id: GUID) => [
    {
      guid: id,
      type: 'SYMBOL',
      parentIndex: { guid: PAGE, position: 'a' },
      size: { x: 100, y: 40 },
      componentPropDefs: [{ id: property, name: 'Content', type: 'SLOT', varValue: shows(content) }]
    },
    box(guid((id.localID ?? 0) + 5), 'Title', id),
    {
      ...box(guid((id.localID ?? 0) + 6), 'Slot', id),
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'SLOT_CONTENT_ID',
            variableData: slotContent('PROP_REF', { propRefValue: { defId: property } })
          }
        ]
      }
    }
  ]
  return [
    ...documentRecords({}),
    ...component(card),
    ...component(other),
    {
      guid: guid(64),
      type: 'INSTANCE',
      name: 'Bound',
      parentIndex: { guid: PAGE, position: 'c' },
      size: { x: 200, y: 80 },
      symbolData: {
        symbolID: card,
        uniformScaleFactor: 2,
        ...(swapped && {
          overriddenSymbolID: other,
          symbolOverrides: [{ overriddenSymbolID: other }]
        })
      },
      componentPropAssignments: [{ defID: property, varValue: shows(content) }]
    },
    {
      guid: guid(98),
      type: 'CANVAS',
      internalOnly: true,
      parentIndex: { guid: guid(1), position: '~' }
    },
    { ...box(content, 'Content', guid(98)) },
    box(guid(71), 'Filled', content),
    box(guid(72), 'Inside', guid(71))
  ] as NodeChange[]
}

test.each([
  ['an instance', false],
  ['a swapped instance', true]
])(
  '%s that is scaled shows the slot content it assigned unscaled in both readers',
  async (_, swapped) => {
    const file = new Uint8Array(await figArchiveOf(scaledCard(swapped)))
    await expectSameShown(file)
    const layers = readerShown(file).pages.flatMap((page) => page.layers)
    const inInstance = layers.slice(layers.findIndex(({ name }) => name === 'Bound'))
    const shown = (name: string) => inInstance.find((layer) => layer.name === name)
    expect(shown('Title')).toMatchObject({ width: 60, height: 20, cornerRadius: 4, x: 8 })
    for (const name of ['Filled', 'Inside']) {
      expect(shown(name)).toMatchObject({ width: 30, height: 10, cornerRadius: 2, x: 4 })
    }
  }
)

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
