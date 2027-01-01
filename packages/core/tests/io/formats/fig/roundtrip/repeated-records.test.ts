import { expect, setDefaultTimeout, test } from 'bun:test'

import { encodeArchive, open } from '#core-tests/helpers/fig/archive'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'
import { layerNamed } from '@open-pencil/test-support/traversal'

setDefaultTimeout(60_000)

const recordsOf = (bytes: Uint8Array) => parseFigBuffer(bytes.slice().buffer).nodeChanges

const parentsOf = (records: readonly NodeChange[], name: string) =>
  records
    .filter((record) => record.name === name)
    .map((record) => record.parentIndex?.guid && guidToString(record.parentIndex.guid))

/**
 * A frame holding a Button component, which the page lists as well, as pasting it into another
 * document left it in 0.19: the component and its label are saved on the page, then in the frame.
 */
async function savedTwice() {
  await initCodec()
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, { name: 'Shared' })
  const button = graph.createNode('COMPONENT', frame.id, { name: 'Button' })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Go' })
  graph.createInstance(button.id, page.id, { name: 'Used' })
  const parsed = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  const at = parsed.nodeChanges.findIndex((record) => record.name === 'Shared')
  const [shared] = parsed.nodeChanges.slice(at)
  const misplaced = parsed.nodeChanges
    .filter((record) => record.name === 'Button' || record.name === 'Label')
    .map((record) =>
      record.name === 'Button' ? { ...record, parentIndex: shared.parentIndex } : record
    )
  parsed.nodeChanges = [
    ...parsed.nodeChanges.slice(0, at),
    ...misplaced,
    ...parsed.nodeChanges.slice(at)
  ]
  return { bytes: encodeArchive(parsed), frameId: frame.id, buttonId: button.id }
}

test('a file that saved a component twice opens with it in its frame', async () => {
  const { bytes, frameId, buttonId } = await savedTwice()
  expect(parentsOf(recordsOf(bytes), 'Button')).toHaveLength(2)

  const graph = await open(bytes)
  expect(layerNamed(graph, 'Button')).toMatchObject({ id: buttonId, parentId: frameId })
  expect(graph.getChildren(graph.getPages()[0].id).map(({ name }) => name)).toEqual([
    'Shared',
    'Used'
  ])
  expect(graph.getChildren(layerNamed(graph, 'Used').id).map(({ text }) => text)).toEqual(['Go'])
})

test.each([
  { edited: null, saves: 'unchanged' },
  { edited: 'Shared', saves: 'with another layer edited' },
  { edited: 'Button', saves: 'with the component edited' }
])('a file that saved a component twice saves it once $saves', async ({ edited }) => {
  const { bytes, frameId, buttonId } = await savedTwice()
  const graph = await open(bytes)
  if (edited) graph.updateNode(layerNamed(graph, edited).id, { opacity: 0.5 })

  const saved = recordsOf(await exportFigFile(graph))
  expect(parentsOf(saved, 'Button')).toEqual([frameId])
  expect(parentsOf(saved, 'Label')).toEqual([buttonId])
  const faded = saved.filter((record) => record.opacity === 0.5).map((record) => record.name)
  expect(faded).toEqual(edited ? [edited] : [])
})
