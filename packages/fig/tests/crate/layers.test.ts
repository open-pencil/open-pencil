import { expect, test } from 'bun:test'

import { layerDifferences, readLayersWithCrate } from '#fig-tests/helpers/scene-graph-crate/layers'

import { readFixtureBytes } from '@open-pencil/test-support/paths'

const FIXTURES = [
  'circle-text.fig',
  'gold-preview.fig',
  'slots.fig',
  'variable-override-precedence.fig'
]

test.each(FIXTURES)(
  'the scene graph crate makes the same layers of the records in %s as the reader',
  async (fixture) => {
    const file = readFixtureBytes(fixture)
    const { compared, differences } = layerDifferences(file, await readLayersWithCrate(file))
    expect(differences.slice(0, 20)).toEqual([])
    expect(compared).toBeGreaterThan(0)
  }
)
