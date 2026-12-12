import { expect, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createPageFolder, getPageTree, movePageItem } from '#core/editor/pages/folders'

test('nested folders and native page order survive a full save and a first-page-only patch', async () => {
  await initCodec()
  const graph = new SceneGraph()
  const [first] = graph.getPages()
  const second = graph.addPage('Draft')
  const third = graph.addPage('Draft')
  const outer = createPageFolder(graph, 'Project', null, 0)
  const inner = createPageFolder(graph, 'Designs', outer, 0, [first.id])
  createPageFolder(graph, 'Empty', outer)

  const opened = await open(await exportFigFile(graph))
  expect(getPageTree(opened)).toEqual(getPageTree(graph))

  movePageItem(opened, third.id, inner, 0)
  const reopened = await open(await exportFigFile(opened))
  expect(reopened.getPages().map((page) => page.id)).toEqual([third.id, first.id, second.id])
  expect(getPageTree(reopened)).toEqual(getPageTree(opened))
})

test('a folder still refers to its page when export assigns the page a numeric GUID', async () => {
  await initCodec()
  const graph = new SceneGraph()
  const page = graph.createNode('CANVAS', graph.rootId, { id: 'custom:page', name: 'Draft' })
  const folder = createPageFolder(graph, 'Designs', null, 1, [page.id])

  const opened = await open(await exportFigFile(graph))
  const draft = opened.getPages()[1]
  expect(draft.id).not.toBe(page.id)
  expect(getPageTree(opened)).toContainEqual({
    kind: 'page',
    id: draft.id,
    name: 'Draft',
    parentId: folder,
    index: 0,
    depth: 1
  })
  expect(getPageTree(graph).at(-1)?.id).toBe(page.id)
})
