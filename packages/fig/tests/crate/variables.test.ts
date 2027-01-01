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

import { guid } from '@open-pencil/test-support/fig/guid'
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

// OpenPencil 0.17 saved such duplicates when a paste brought in a variable the document had.
test('the first of two collections sharing a library key and version answers for it', async () => {
  const [collection, variable] = colorVariableWithModes([10])
  const published = { key: 'theme', version: '1' }
  const records = [
    { ...collection, ...published },
    { ...collection, ...published, guid: guid(5) },
    { ...variable, variableSetID: { assetRef: published } }
  ]
  const expected = readerVariables(records, materializeVariableResources)
  const { values, differences } = variableDifferences(
    expected,
    await readVariablesWithCrate(new Uint8Array(await figArchiveOf(records))),
    Infinity
  )
  expect(differences).toEqual([])
  expect(values).toBeGreaterThan(0)
})

test.each([
  ["the file's own collection", {}, true],
  ["a library's copy", { key: 'theme' }, false]
])(
  'the scene graph crate reads %s hidden from publishing as the reader does',
  async (_, saved, hidden) => {
    const [collection, variable] = colorVariableWithModes([10])
    const records = [{ ...collection, ...saved, isPublishable: false }, variable]
    const expected = readerVariables(records, materializeVariableResources)
    expect('hiddenFromPublishing' in expected.collections[0]).toBe(hidden)
    const { differences } = variableDifferences(
      expected,
      await readVariablesWithCrate(new Uint8Array(await figArchiveOf(records))),
      Infinity
    )
    expect(differences).toEqual([])
  }
)
