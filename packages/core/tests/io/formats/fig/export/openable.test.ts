import { beforeAll, expect, test } from 'bun:test'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { exportFigFile } from '#core/io/formats/fig/export'
import { parseFigFile } from '#core/io/formats/fig/read'

/** The nesting a read follows below a page. */
const DEEPEST = 256

beforeAll(initCodec)

/** Nests `count` frames in `parentId`, each in the one before. */
function nest(graph: SceneGraph, parentId: string, count: number): string {
  let parent = parentId
  for (let level = 0; level < count; level++)
    parent = graph.createNode('FRAME', parent, { name: 'Nested', width: 10, height: 10 }).id
  return parent
}

const nested = (count: number) => {
  const graph = new SceneGraph()
  return { graph, deepest: nest(graph, graph.getPages()[0].id, count) }
}

test('a document at the deepest nesting a read follows saves and opens again', async () => {
  const opened = await parseFigFile(await exportFigFile(nested(DEEPEST).graph))
  expect(opened.getPages()).toHaveLength(1)
})

test('a new document that would not open again is not written', async () => {
  await expect(exportFigFile(nested(DEEPEST + 1).graph)).rejects.toThrow('would not open again')
})

test('an edit that keeps an opened file from opening again is not written', async () => {
  const graph = await parseFigFile(await exportFigFile(nested(DEEPEST).graph))
  let deepest = graph.getPages()[0].id
  for (
    let child = graph.getChildren(deepest).at(0);
    child;
    child = graph.getChildren(deepest).at(0)
  )
    deepest = child.id
  nest(graph, deepest, 1)
  await expect(exportFigFile(graph)).rejects.toThrow('would not open again')
})
