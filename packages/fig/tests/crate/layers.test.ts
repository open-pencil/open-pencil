import { expect, test } from 'bun:test'

import { boundRectangle, documentRecords } from '#fig-tests/helpers/bindings/locked-ratio'
import {
  INSTANCE_SCALE,
  scaledCards,
  withShaderEffectFirst
} from '#fig-tests/helpers/bindings/scaled-shadow'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  layerDifferences,
  readerLayers,
  readLayersWithCrate
} from '#fig-tests/helpers/scene-graph-crate/layers'
import { savedGrid } from '#fig/node-change/grid/read'

import type { GridTrackSize, NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { guid } from '@open-pencil/test-support/fig/guid'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

type GridTrackSizing = NonNullable<GridTrackSize['minSizing']>

async function expectCrateConvertsAsReader(file: Uint8Array) {
  const { compared, differences } = layerDifferences(
    readerLayers(file),
    await readLayersWithCrate(file)
  )
  expect(differences.slice(0, 20)).toEqual([])
  expect(compared).toBeGreaterThan(0)
}

const FIXTURES = [
  'circle-text.fig',
  'gold-preview.fig',
  'slots.fig',
  'variable-override-precedence.fig'
]

test.each(FIXTURES)(
  'the scene graph crate makes the same layers of the records in %s as the reader',
  async (fixture) => {
    await expectCrateConvertsAsReader(readFixtureBytes(fixture))
  }
)

test('the scene graph crate names the effect a variable binds as the reader does, after a shader effect', async () => {
  const records = scaledCards({ factor: INSTANCE_SCALE, instanceWritesEffects: true })
  await expectCrateConvertsAsReader(
    new Uint8Array(await figArchiveOf(withShaderEffectFirst(records)))
  )
})

test('the scene graph crate centers a stroke whose alignment the scene graph has no name for', async () => {
  const rectangle = boundRectangle({ x: 40, y: 20 }, undefined, {})
  const file = await figArchiveOf([
    ...documentRecords({}),
    { ...rectangle, strokeAlign: 'OFFSET', strokePaints: [{ type: 'SOLID' }] }
  ])
  await expectCrateConvertsAsReader(new Uint8Array(file))
})

test('the scene graph crate keeps the unit of an underline, on a text and on a range of it', async () => {
  const text = boundRectangle({ x: 40, y: 20 }, undefined, {})
  const lengths = (units: string) => ({
    textDecoration: 'UNDERLINE',
    textDecorationThickness: { value: 6.25, units },
    textUnderlineOffset: { value: 25, units }
  })
  for (const [own, range] of [
    ['PIXELS', 'PERCENT'],
    ['PERCENT', 'RAW'],
    ['RAW', 'PIXELS']
  ]) {
    const textData = {
      characters: 'ab',
      characterStyleIDs: [0, 1],
      styleOverrideTable: [{ styleID: 1, ...lengths(range) }]
    }
    const record = { ...text, type: 'TEXT', ...lengths(own), textData } as typeof text
    await expectCrateConvertsAsReader(
      new Uint8Array(await figArchiveOf([...documentRecords({}), record]))
    )
  }
})

test.each(['SPEC', 'COMPONENT_RENDER'])(
  'the scene graph crate reads a frame marked as %s as the reader does',
  async (value) => {
    const frame = boundRectangle({ x: 40, y: 20 }, undefined, {})
    const pluginData = [{ pluginID: 'open-pencil', key: 'nodeType', value }]
    const file = new Uint8Array(
      await figArchiveOf([...documentRecords({}), { ...frame, type: 'FRAME', pluginData }])
    )
    const { pages } = await readLayersWithCrate(file)
    expect(pages.flatMap((page) => page.layers)).toContainEqual(
      expect.objectContaining({ nodeType: value })
    )
    await expectCrateConvertsAsReader(file)
  }
)

test('the scene graph crate fills a Figma code layer with the picture of its render, as the reader does', async () => {
  const layer = { ...boundRectangle({ x: 40, y: 20 }, undefined, {}), type: 'CODE_INSTANCE' }
  const picture = {
    type: 'IMAGE' as const,
    image: { hash: new Uint8Array(20).fill(0xab) },
    imageScaleMode: 'STRETCH' as const
  }
  for (const fields of [
    { codeSnapshot: { paints: [picture] } },
    { codeSnapshot: { paints: [picture] }, fillPaints: [{ type: 'SOLID' as const }] },
    {}
  ])
    await expectCrateConvertsAsReader(
      new Uint8Array(await figArchiveOf([...documentRecords({}), { ...layer, ...fields }]))
    )
})

test('the scene graph crate reads grids as the reader does, and leaves one it cannot hold a frame', async () => {
  const [column, row] = [guid(9, 1), guid(9, 2)]
  const tracks = (id: GUID, minimum: GridTrackSizing, maximum = minimum) => ({
    entries: [{ id, trackSize: { minSizing: minimum, maxSizing: maximum } }]
  })
  const grid = (index: number, fields: Partial<NodeChange>): NodeChange => ({
    ...boundRectangle({ x: 40, y: 20 }, undefined, {}),
    guid: guid(8, index),
    type: 'FRAME',
    stackMode: 'GRID',
    gridColumns: { entries: [{ id: column, position: '!' }] },
    gridRows: { entries: [{ id: row, position: '!' }] },
    gridColumnsSizing: tracks(column, { type: 'FIXED', value: 60 }),
    gridRowsSizing: tracks(row, { type: 'HUG', value: 1 }),
    ...fields
  })
  const mixed = tracks(column, { type: 'HUG', value: 1 }, { type: 'FLEX', value: 1 })
  const file = await figArchiveOf([
    ...documentRecords({}),
    grid(1, { gridColumnGap: 4, gridAutoTracks: 'ROWS', gridReflowEnabled: true }),
    grid(2, { gridColumnsSizing: mixed }),
    grid(3, { gridColumns: undefined }),
    grid(5, { fillPaints: [{ type: 'SOLID' }] }),
    grid(4, { gridChildHorizontalAlign: 'CENTER', gridChildVerticalAlign: 'MAX' })
  ])
  const layers = readerLayers(new Uint8Array(file)).pages.flatMap((page) => page.layers)
  expect(layers.filter(({ properties }) => savedGrid(properties))).toHaveLength(3)
  await expectCrateConvertsAsReader(new Uint8Array(file))
})

test.each([
  ['code point', [0, 1, 2]],
  ['UTF-16 unit, as older OpenPencil did', [0, 1, 1, 2]]
])(
  'the scene graph crate counts the styles of a text with emoji saved for each %s as the reader',
  async (_, characterStyleIDs) => {
    const text = boundRectangle({ x: 40, y: 20 }, undefined, {})
    const textData = {
      characters: 'a\u{1F3C6}b',
      characterStyleIDs,
      styleOverrideTable: [
        { styleID: 1, fontSize: 20 },
        { styleID: 2, fontSize: 30 }
      ]
    }
    for (const link of [{}, { hyperlink: { url: 'https://example.com' } }]) {
      const record = { ...text, type: 'TEXT', textData, ...link } as typeof text
      const file = new Uint8Array(await figArchiveOf([...documentRecords({}), record]))
      await expectCrateConvertsAsReader(file)
    }
  }
)
