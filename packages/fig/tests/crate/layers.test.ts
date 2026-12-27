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

import { readFixtureBytes } from '@open-pencil/test-support/paths'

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
