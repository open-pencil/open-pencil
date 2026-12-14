import { expect, test } from 'bun:test'

import { authoredLabel } from '#pixso/scene/plain-label.ts'

import { labelPlacement } from './plain-label.fixture'

test('admits a plain string edit with an occurrence-owned run at the placed width', () => {
  const { raw, master, source } = labelPlacement()
  expect(authoredLabel(raw, master, source)).toEqual({
    text: 'B',
    width: 40,
    height: 20,
    glyphs: 1
  })
})

test('rejects a run whose layout size does not match the placement', () => {
  const { raw, master, source, cache } = labelPlacement()
  cache.textData.layoutSize = master.size
  expect(authoredLabel(raw, master, source)).toBeUndefined()
})
