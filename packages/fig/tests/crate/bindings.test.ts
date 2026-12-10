import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { LOCKED_RATIO_DOCUMENTS } from '#fig-tests/helpers/locked-ratio'
import {
  bindingDifferences,
  readBindingsWithCrate,
  readerBindings
} from '#fig-tests/helpers/scene-graph-crate/bindings'

import { readFixtureBytes } from '@open-pencil/test-support/paths'

/** The fixtures whose layers bind variables. */
const FIXTURES = ['gold-preview.fig', 'variable-override-precedence.fig']

test.each(FIXTURES)(
  'the scene graph crate gives the layers of %s the values their variables give them',
  async (fixture) => {
    const file = readFixtureBytes(fixture)
    const { compared, differences } = bindingDifferences(
      readerBindings(file),
      await readBindingsWithCrate(file)
    )
    expect(differences).toEqual([])
    expect(compared).toBeGreaterThan(0)
  }
)

test.each(Object.entries(LOCKED_RATIO_DOCUMENTS))(
  'the scene graph crate sizes a layer with a locked ratio as the reader does: %s',
  async (_, records) => {
    const file = new Uint8Array(await figArchiveOf(records))
    const { compared, differences } = bindingDifferences(
      readerBindings(file),
      await readBindingsWithCrate(file)
    )
    expect(differences).toEqual([])
    expect(compared).toBeGreaterThan(0)
  }
)
