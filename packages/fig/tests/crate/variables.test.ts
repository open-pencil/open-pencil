import { expect, test } from 'bun:test'

import {
  readerVariables,
  readVariablesWithCrate,
  variableDifferences
} from '#fig-tests/helpers/scene-graph-crate/variables'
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
