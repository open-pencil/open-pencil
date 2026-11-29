import { beforeAll, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile, populateAllFigPages } from '@open-pencil/core/io/formats/fig'
import { figArchiveRecordInfo, parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type Color, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { addLibraryFillStyle, solidFill } from '@open-pencil/test-support/library'

beforeAll(initCodec)

const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 }

/**
 * A document as OpenPencil 0.17 saved one after the same library style and variable were pasted
 * into it twice: each paste brought its own copy of the style, the variable, and its collection,
 * all keeping the library's key and version.
 */
function pastedTwice(): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  for (const index of [0, 1]) {
    const collection = graph.createCollection('Brand')
    Object.assign(collection, { key: 'collection-key', version: '1:1' })
    graph.createMode(collection.id, 'Dark')
    const variable = graph.createVariable('Brand/Red', 'COLOR', collection.id, RED)
    Object.assign(variable, { key: 'variable-key', version: '1:2' })
    const style = addLibraryFillStyle(graph, { key: 'style-key', version: '2158:4', color: RED })
    graph.createNode('RECTANGLE', page, {
      name: `Pasted ${index}`,
      fills: solidFill(RED),
      fillStyleId: expectDefined(style.source.id)
    })
    graph.createNode('RECTANGLE', page, {
      name: `Bound ${index}`,
      fills: solidFill(BLUE),
      boundVariables: { 'fills/0/color': variable.id }
    })
  }
  return graph
}

async function opened(bytes: Uint8Array): Promise<SceneGraph> {
  const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
  populateAllFigPages(graph)
  return graph
}

function duplicates(bytes: Uint8Array): string[] {
  const parsed = parseFigBuffer(bytes.slice().buffer)
  return figArchiveRecordInfo({
    records: parsed.nodeChanges,
    resources: [],
    slotContent: [],
    blobs: [],
    imageHashes: []
  }).duplicateResources
}

function keyed<T extends { key?: string }>(items: Iterable<T>): T[] {
  return [...items].filter((item) => item.key)
}

function libraryStyles(graph: SceneGraph): SceneNode[] {
  return [...graph.getAllNodes()].filter(
    (node) => node.sharedStyleType !== null && node.source.fig.rawNodeFields.key
  )
}

test('a document 0.17 saved with a library resource pasted twice opens, and saves as Figma would', async () => {
  const saved = await exportFigFile(pastedTwice())
  expect(duplicates(saved)).toHaveLength(3)

  const graph = await opened(saved)
  // The first copy of each stays the library's; the others are the document's own.
  expect(keyed(graph.variableCollections.values())).toHaveLength(1)
  expect(keyed(graph.variables.values())).toHaveLength(1)
  expect(libraryStyles(graph)).toHaveLength(1)
  expect(graph.variableCollections.size).toBe(2)
  expect(graph.variables.size).toBe(2)
  const layer = (name: string) =>
    expectDefined([...graph.getAllNodes()].find((node) => node.name === name))
  for (const index of [0, 1]) {
    expect(layer(`Pasted ${index}`).fills[0]?.color).toEqual(RED)
    expect(layer(`Pasted ${index}`).fillStyleId).toBeTruthy()
    expect(layer(`Bound ${index}`).boundVariables['fills/0/color']).toBeTruthy()
    expect(
      graph.resolveColorVariableForNode(
        layer(`Bound ${index}`).id,
        layer(`Bound ${index}`).boundVariables['fills/0/color'] ?? ''
      )
    ).toEqual(RED)
  }

  const resaved = await exportFigFile(graph)
  expect(duplicates(resaved)).toEqual([])
  const reopened = await opened(resaved)
  expect(keyed(reopened.variables.values())).toHaveLength(1)
  expect(libraryStyles(reopened)).toHaveLength(1)
})
