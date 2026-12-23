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
