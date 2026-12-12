import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  readerVariables,
  readVariablesWithCrate,
  variableDifferences
} from '#fig-tests/helpers/scene-graph-crate/variables'
import { colorVariableWithModes } from '#fig-tests/helpers/variables'
import { createArchiveDocumentReader } from '#fig/document/read'
import { materializeVariableResources } from '#fig/document/variables'

import { readFixtureBytes } from '@open-pencil/test-support/paths'

/** The fixtures that define variables: collections with modes, aliases, and Figma's own tokens. */
const FIXTURES = ['gold-preview.fig', 'variable-override-precedence.fig']

test.each(FIXTURES)(
  'the scene graph crate reads and resolves the variables of %s as the reader does',
  async (fixture) => {
    const file = readFixtureBytes(fixture)
    const { reader } = createArchiveDocumentReader(new Uint8Array(file).buffer, new Set())
    const expected = readerVariables(reader.resources, materializeVariableResources)
    const { values, differences } = variableDifferences(
      expected,
      await readVariablesWithCrate(file),
      Infinity
    )
    expect(differences).toEqual([])
    expect(values).toBeGreaterThan(0)
  }
)

// Mode 99 is one the collection no longer has: its value is ignored, and a variable with no other
// value is refused.
test.each([[[10, 99]], [[99]]])(
  'the scene graph crate reads values for modes %p as the reader does',
  async (modeIds) => {
    const records = colorVariableWithModes(modeIds)
    const file = new Uint8Array(await figArchiveOf(records))
    const expected = readerVariables(records, materializeVariableResources)
    const { differences } = variableDifferences(
      expected,
      await readVariablesWithCrate(file),
      Infinity
    )
    expect(differences).toEqual([])
  }
)
