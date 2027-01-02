import { beforeAll, expect, test } from 'bun:test'

import {
  exportFigFile,
  madeDuplicateResourcesLocal,
  parseFigFile,
  populateAllFigPages
} from '@open-pencil/core/io/formats/fig'
import { figArchiveRecordInfo, parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { LIBRARY_RED, libraryResourcesPastedTwice } from '@open-pencil/test-support/library'
import { layerNamed } from '@open-pencil/test-support/traversal'

beforeAll(initCodec)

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
    imageHashes: [],
    componentNeeds: { pageIds: [], targets: new Map() }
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
  const saved = await exportFigFile(libraryResourcesPastedTwice())
  expect(duplicates(saved)).toHaveLength(3)

  const graph = await opened(saved)
  // A change the file does not have yet, which the app saves.
  expect(madeDuplicateResourcesLocal(graph)).toBe(true)
  // The first copy of each stays the library's; the others are the document's own.
  expect(keyed(graph.variableCollections.values())).toHaveLength(1)
  expect(keyed(graph.variables.values())).toHaveLength(1)
  expect(libraryStyles(graph)).toHaveLength(1)
  expect(graph.variableCollections.size).toBe(2)
  expect(graph.variables.size).toBe(2)
  const layer = (name: string) => layerNamed(graph, name)
  for (const index of [0, 1]) {
    expect(layer(`Pasted ${index}`).fills[0]?.color).toEqual(LIBRARY_RED)
    expect(layer(`Pasted ${index}`).fillStyleId).toBeTruthy()
    expect(layer(`Bound ${index}`).boundVariables['fills/0/color']).toBeTruthy()
    expect(
      graph.resolveColorVariableForNode(
        layer(`Bound ${index}`).id,
        layer(`Bound ${index}`).boundVariables['fills/0/color'] ?? ''
      )
    ).toEqual(LIBRARY_RED)
  }

  const resaved = await exportFigFile(graph)
  expect(duplicates(resaved)).toEqual([])
  const reopened = await opened(resaved)
  expect(madeDuplicateResourcesLocal(reopened)).toBe(false)
  expect(keyed(reopened.variables.values())).toHaveLength(1)
  expect(libraryStyles(reopened)).toHaveLength(1)
})

test('a layer using the extra copy of a library resource still uses it after a save', async () => {
  const graph = await opened(await exportFigFile(libraryResourcesPastedTwice()))
  const bound = layerNamed(graph, 'Bound 1')
  const styled = layerNamed(graph, 'Pasted 1')
  const extraVariable = expectDefined(
    [...graph.variables.keys()].find((id) => id !== bound.boundVariables['fills/0/color'])
  )
  const extraStyle = expectDefined(
    [...graph.getAllNodes()].find(
      (node) => node.sharedStyleType !== null && node.id !== styled.fillStyleId
    )
  )
  graph.updateNode(bound.id, { boundVariables: { 'fills/0/color': extraVariable } })
  graph.updateNode(styled.id, { fillStyleId: extraStyle.id })

  const reopened = await opened(await exportFigFile(graph))
  expect(layerNamed(reopened, 'Bound 1').boundVariables['fills/0/color']).toBe(extraVariable)
  expect(layerNamed(reopened, 'Pasted 1').fillStyleId).toBe(extraStyle.id)
})
