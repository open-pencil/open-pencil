import { beforeAll, expect, test } from 'bun:test'
import { join } from 'node:path'

import { buildFigmaClipboardHTML, importClipboardNodes } from '@open-pencil/core/clipboard'
import { exportFigFile, parseFigFile, populateAllFigPages } from '@open-pencil/core/io/formats/fig'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { sharedStyleLayers } from '@open-pencil/scene-graph/shared-styles'
import { expectDefined } from '@open-pencil/test-support/assert'
import { solidFill } from '@open-pencil/test-support/library'
import { FIXTURES } from '@open-pencil/test-support/paths'

beforeAll(initCodec)

async function pasteTwice(html: string): Promise<{ graph: SceneGraph; layers: SceneNode[] }> {
  const graph = new SceneGraph()
  const layers: SceneNode[] = []
  for (const _ of [0, 1]) {
    const parsed = expectDefined(await parseFigmaClipboard(html))
    const ids = importClipboardNodes(
      parsed.nodes,
      graph,
      graph.getPages()[0].id,
      0,
      0,
      parsed.blobs
    )
    layers.push(expectDefined(graph.getNode(expectDefined(ids[0]))))
  }
  return { graph, layers }
}

async function reopened(graph: SceneGraph): Promise<SceneGraph> {
  const opened = await parseFigFile((await exportFigFile(graph)).slice().buffer, {
    populate: 'first-page'
  })
  populateAllFigPages(opened)
  return opened
}

function keyedStyles(graph: SceneGraph): SceneNode[] {
  return [...sharedStyleLayers(graph).values()].filter(
    (style) => typeof style.source.fig.rawNodeFields.key === 'string'
  )
}

// #2441: each paste brought its own copy, and the saved file could not be opened again.
test('a Figma library style pasted twice is one style, and the document opens again', async () => {
  const html = await Bun.file(join(FIXTURES, 'clipboard', 'vector-region-style.html')).text()
  const { graph } = await pasteTwice(html)
  expect(keyedStyles(graph)).toHaveLength(1)
  expect(keyedStyles(await reopened(graph))).toHaveLength(1)
})

test('a library variable pasted twice is one variable in one collection', async () => {
  const source = new SceneGraph()
  const collection = source.createCollection('Brand')
  const red = source.createVariable('Brand/Red', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
  const rect = source.createNode('RECTANGLE', source.getPages()[0].id, {
    fills: solidFill({ r: 1, g: 0, b: 0, a: 1 }),
    boundVariables: { 'fills/0/color': red.id }
  })
  const html = expectDefined(await buildFigmaClipboardHTML([rect], source))

  const { graph, layers } = await pasteTwice(html)
  expect(graph.variableCollections.size).toBe(1)
  expect(graph.variables.size).toBe(1)
  expect(layers[1].boundVariables).toEqual(layers[0].boundVariables)

  const opened = await reopened(graph)
  expect(opened.variables.size).toBe(1)
})
