import { expect, setDefaultTimeout, test } from 'bun:test'

import {
  definitionsOf,
  guidOf,
  type SavedCopy,
  specsOf,
  variantRecords
} from '#core-tests/helpers/fig/component-sets'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { heavy } from '@open-pencil/test-support/heavy'
import { readFixtureArrayBuffer } from '@open-pencil/test-support/paths'

import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'

setDefaultTimeout(180_000)

/** Each component set's property GUIDs, and the GUIDs its variants' specs and copies name. */
function setProperties(records: NodeChange[]) {
  const sets = new Map<
    string | null,
    { definitions: (string | null)[]; named: (string | null)[] }
  >()
  for (const set of records.filter((record) => record.isStateGroup)) {
    const named = variantRecords(records, set).flatMap((variant) => [
      ...specsOf(variant).map((spec) => guidOf(spec.propDefId)),
      ...((variant.componentPropDefs ?? []) as SavedCopy[]).map((copy) =>
        guidOf(copy.parentPropDefId)
      )
    ])
    sets.set(guidOf(set.guid), {
      definitions: definitionsOf(set).map((definition) => guidOf(definition.id)),
      named: [...new Set(named)].sort()
    })
  }
  return sets
}

// The sets Figma saved in this file give their properties GUIDs past 31 bits.
heavy('a full save of a file Figma saved', () => {
  test('keeps every component set’s property GUIDs, which its variants still name', async () => {
    await initCodec()
    const before = setProperties(
      parseFigBuffer(readFixtureArrayBuffer('gold-preview.fig')).nodeChanges
    )
    expect(before.size).toBeGreaterThan(0)

    const graph = await parseFigFile(readFixtureArrayBuffer('gold-preview.fig'))
    // Without its archive the export encodes every record, which is what this checks.
    releaseFigPopulationWorker(graph)
    const bytes = await exportFigFile(graph)
    const after = setProperties(parseFigBuffer(bytes.slice().buffer as ArrayBuffer).nodeChanges)

    expect(after).toEqual(before)
    for (const { definitions, named } of after.values())
      expect(named.filter((id) => !definitions.includes(id))).toEqual([])
  })
})
