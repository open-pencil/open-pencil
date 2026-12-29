import { afterEach, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, isFigPagePending } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { extendedCollectionFile } from '@open-pencil/test-support/fig/extended-collection'
import { repoPath } from '@open-pencil/test-support/paths'

import { readFigDocument } from '@/app/document/io/fig'
import { toast } from '@/app/shell/ui'

import { clearToasts } from '#tests/helpers/toasts'

afterEach(clearToasts)

test('reads a .fig with every page left to load as it is shown', async () => {
  const bytes = await Bun.file(repoPath('tests/fixtures/slots.fig')).arrayBuffer()

  const graph = await readFigDocument(new File([bytes], 'slots.fig'))

  const pages = graph.getPages()
  expect(pages.length).toBeGreaterThan(0)
  expect(
    pages.filter((page) => !isFigPagePending(graph, page.id)).map((page) => page.name)
  ).toEqual([])
})

test('leaves a Cover page unread until it is shown, then shows its layers', async () => {
  await initCodec()
  const source = new SceneGraph()
  const cover = source.addPage('Cover')
  source.createNode('FRAME', cover.id, { name: 'Cover art', width: 1920, height: 960 })
  const bytes = await exportFigFile(source)

  const graph = await readFigDocument(new File([bytes.slice()], 'cover.fig'))
  const opened = graph.getPages().find((page) => page.name === 'Cover')
  if (!opened) throw new Error('Expected the Cover page')
  expect(isFigPagePending(graph, opened.id)).toBe(true)
  expect(graph.getChildren(opened.id)).toEqual([])

  const editor = createEditor({ graph })
  await editor.switchPage(opened.id)

  expect(isFigPagePending(graph, opened.id)).toBe(false)
  expect(graph.getChildren(opened.id).map((node) => node.name)).toEqual(['Cover art'])
  editor.dispose()
})

test('names the extended collections whose values it cannot read, until dismissed', async () => {
  await readFigDocument(new File([await extendedCollectionFile()], 'brand.fig'))

  expect(toast.toasts.value).toHaveLength(1)
  expect(toast.toasts.value[0]).toMatchObject({ variant: 'warning', sticky: true })
  expect(toast.toasts.value[0].message).toEndWith(': Brand.')
})

test('opens a file without extended collections without a warning', async () => {
  await initCodec()
  const bytes = await exportFigFile(new SceneGraph())

  await readFigDocument(new File([bytes.slice()], 'plain.fig'))

  expect(toast.toasts.value).toEqual([])
})
