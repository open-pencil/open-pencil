import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

test('renamed variables and collections keep their new names across export → re-import', async () => {
  await initCodec()

  const graph = new SceneGraph()
  const col = graph.createCollection('Theme')
  const brand = graph.createVariable('color/primary', 'COLOR', col.id, {
    r: 1,
    g: 0,
    b: 0,
    a: 1
  })
  col.name = 'Brand'
  brand.name = 'color/accent'

  const reimported = await parseFigFile((await exportFigFile(graph)).buffer as ArrayBuffer)

  const importedCollection = expectDefined(
    [...reimported.variableCollections.values()][0],
    'collection'
  )
  expect(importedCollection.name).toBe('Brand')
  const importedVariable = expectDefined(reimported.variables.get(brand.id), 'variable')
  expect(importedVariable.name).toBe('color/accent')
})
