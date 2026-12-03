import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { createSpecNode, readSpecMarkdown, renderSpecMarkdown } from '@open-pencil/core/specs'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { uint8ArrayToArrayBuffer } from '@open-pencil/test-support/paths'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

test('a spec saves to .fig as a frame with its layers and opens again as a spec', async () => {
  await initCodec()
  const graph = makeSceneGraph()
  const spec = createSpecNode(graph, graph.getPages()[0].id)
  const markdown = '# Title\n\nWords with **bold**.\n\n```\ncode\n```\n'
  await renderSpecMarkdown(graph, spec.id, markdown)

  const parsed = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))
  const reopened = [...parsed.getAllNodes()].find((node) => node.type === 'SPEC')
  if (!reopened) throw new Error('the spec did not open as a spec')
  expect(await readSpecMarkdown(parsed, reopened)).toBe(markdown)
  expect(
    parsed.getChildren(reopened.id).map((layer) => [layer.type, readSpecBlock(layer)?.kind])
  ).toEqual([
    ['TEXT', 'heading'],
    ['TEXT', 'paragraph'],
    ['FRAME', 'code']
  ])
})

test("a spec's tokens save to .fig and open again bound to their variables", async () => {
  await initCodec()
  const graph = makeSceneGraph()
  const collection = graph.createCollection('Brand')
  graph.createVariable('color/primary', 'COLOR', collection.id, { r: 0.2, g: 0.4, b: 1, a: 1 })
  graph.createVariable('radius/control', 'FLOAT', collection.id, 8)
  const spec = createSpecNode(graph, graph.getPages()[0].id)
  const markdown = 'Fill :token{name="color/primary"}, corners :token{name="radius/control"}.\n'
  await renderSpecMarkdown(graph, spec.id, markdown)

  const parsed = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))
  const reopened = [...parsed.getAllNodes()].find((node) => node.type === 'SPEC')
  if (!reopened) throw new Error('the spec did not open as a spec')
  expect(await readSpecMarkdown(parsed, reopened)).toBe(markdown)
})

test('a token naming a variable the document lacks keeps its name through .fig', async () => {
  await initCodec()
  const graph = makeSceneGraph()
  const spec = createSpecNode(graph, graph.getPages()[0].id)
  const markdown = 'Fill :token{name="color/missing"}.\n'
  await renderSpecMarkdown(graph, spec.id, markdown)

  const parsed = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))
  const reopened = [...parsed.getAllNodes()].find((node) => node.type === 'SPEC')
  if (!reopened) throw new Error('the spec did not open as a spec')
  expect(await readSpecMarkdown(parsed, reopened)).toBe(markdown)
})
