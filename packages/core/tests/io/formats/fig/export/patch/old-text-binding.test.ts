import { expect, setDefaultTimeout, test } from 'bun:test'

import { encodeArchive, open } from '#core-tests/helpers/fig/archive'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { layerNamed } from '@open-pencil/test-support/traversal'

setDefaultTimeout(60_000)

const textBindings = (bytes: Uint8Array) =>
  parseFigBuffer(bytes.slice().buffer).nodeChanges.flatMap((record) =>
    (record.parameterConsumptionMap?.entries ?? []).flatMap((entry) =>
      entry.variableField === 'TEXT_DATA' && entry.variableData ? [entry.variableData] : []
    )
  )

/** A card with a Caption text property and an instance that sets it, as OpenPencil 0.19 saved it. */
async function oldArchive(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const card = graph.createNode('COMPONENT', page.id, {
    name: 'Card',
    componentPropertyDefinitions: [
      { id: '80:1', name: 'Caption', type: 'TEXT', defaultValue: 'Hello' }
    ]
  })
  graph.createNode('TEXT', card.id, {
    name: 'Caption',
    text: 'Hello',
    componentPropertyReferences: [{ propertyId: '80:1', field: 'TEXT' }]
  })
  graph.createNode('RECTANGLE', page.id, { name: 'Box' })
  graph.createInstance(card.id, page.id, {
    name: 'Card instance',
    componentPropertyAssignments: { '80:1': 'Goodbye' }
  })
  const parsed = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  for (const record of parsed.nodeChanges) {
    for (const entry of record.parameterConsumptionMap?.entries ?? []) {
      if (entry.variableField === 'TEXT_DATA' && entry.variableData) {
        entry.variableData.resolvedDataType = 'STRING'
      }
    }
  }
  return encodeArchive(parsed)
}

test('saving a file from an older OpenPencil lets Figma change its text properties', async () => {
  const bytes = await oldArchive()
  expect(textBindings(bytes).map((data) => data.resolvedDataType)).toEqual(['STRING'])

  const graph = await open(bytes)
  const shown = (document: SceneGraph) =>
    document.getChildren(layerNamed(document, 'Card instance').id).map((layer) => layer.text)
  expect(shown(graph)).toEqual(['Goodbye'])

  graph.updateNode(layerNamed(graph, 'Box').id, { name: 'Renamed box' })
  const saved = await exportFigFile(graph)
  expect(textBindings(saved).map((data) => data.resolvedDataType)).toEqual(['TEXT_DATA'])
  expect(shown(await open(saved))).toEqual(['Goodbye'])
})
