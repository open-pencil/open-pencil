import { beforeAll, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile, populateAllFigPages } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { LIBRARY_RED, libraryResourcesPastedTwice } from '@open-pencil/test-support/library'

beforeAll(initCodec)

async function opened(bytes: Uint8Array): Promise<SceneGraph> {
  const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
  populateAllFigPages(graph)
  return graph
}

/** A 0.17 document's layers show their library color, through a style and through a variable. */
function expectPastedLayers(graph: SceneGraph): void {
  expect(graph.variableCollections.size).toBe(2)
  expect(graph.variables.size).toBe(2)
  // Each variable belongs to the copy of the collection its values are for.
  expect(new Set([...graph.variables.values()].map(({ collectionId }) => collectionId)).size).toBe(
    2
  )
  const layer = (name: string) =>
    expectDefined([...graph.getAllNodes()].find((node) => node.name === name))
  for (const index of [0, 1]) {
    expect(layer(`Pasted ${index}`).fills[0]?.color).toEqual(LIBRARY_RED)
    expect(layer(`Pasted ${index}`).fillStyleId).toBeTruthy()
    const variableId = expectDefined(layer(`Bound ${index}`).boundVariables['fills/0/color'])
    expect(graph.resolveColorVariableForNode(layer(`Bound ${index}`).id, variableId)).toEqual(
      LIBRARY_RED
    )
  }
}

test('a document 0.17 saved with a library resource pasted twice opens, and again once edited and saved', async () => {
  const graph = await opened(await exportFigFile(libraryResourcesPastedTwice()))
  expectPastedLayers(graph)

  graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Added' })
  const reopened = await opened(await exportFigFile(graph))
  expect([...reopened.getAllNodes()].some(({ name }) => name === 'Added')).toBe(true)
  expectPastedLayers(reopened)
})
