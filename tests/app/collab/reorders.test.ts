import { describe, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  layerNamed,
  named,
  pageOf,
  saved,
  withFileTabs,
  type FileTab
} from '#tests/helpers/collab/file-room'

/** A cover, and a page of screens whose panel holds two layers, loading when first shown. */
async function stackFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  graph.createNode('RECTANGLE', cover.id, { name: 'Title' })
  const screens = graph.addPage('Screens')
  graph.createNode('RECTANGLE', screens.id, { name: 'Backdrop' })
  graph.createNode('RECTANGLE', screens.id, { name: 'Card' })
  const panel = graph.createNode('FRAME', screens.id, { name: 'Panel' })
  graph.createNode('RECTANGLE', panel.id, { name: 'Field' })
  graph.createNode('RECTANGLE', panel.id, { name: 'Label' })
  return exportFigFile(graph)
}

function childNames(graph: SceneGraph, parentId: string): string[] {
  return graph.getChildren(parentId).map((layer) => layer.name)
}

function screensOf(graph: SceneGraph): string[] {
  const page = expectDefined(
    graph.getPages().find((candidate) => candidate.name === 'Screens'),
    'screens'
  )
  return childNames(graph, page.id)
}

function panelOf(graph: SceneGraph): string[] {
  return childNames(graph, expectDefined(named(graph, 'Panel')[0], 'panel').id)
}

/**
 * The first peer loads the screens and reorders layers there; the second, which never opens the
 * page, loads it for the reorder and saves the order the first peer shows.
 */
async function expectOrderSaved(reorder: (first: FileTab) => void) {
  await withFileTabs(await stackFile(), async (open, settle) => {
    const first = await open()
    const second = await open()
    await first.store.loadPageNodes(pageOf(first, 'Screens'))
    await settle()
    reorder(first)
    await settle()

    expect(second.loaded).toEqual(['Screens'])
    const file = await saved(second)
    expect(screensOf(file)).toEqual(screensOf(first.store.graph))
    expect(panelOf(file)).toEqual(panelOf(first.store.graph))
  })
}

function bringToFront(peer: FileTab, name: string) {
  peer.store.select([layerNamed(peer, name).id])
  peer.store.bringToFront()
}

describe('a reorder on a page a peer has not loaded reaches that peer’s save', () => {
  test('a layer brought to front', async () => {
    await expectOrderSaved((first) => bringToFront(first, 'Backdrop'))
  })

  test('a reorder undone back to an order the file does not have', async () => {
    await expectOrderSaved((first) => {
      bringToFront(first, 'Backdrop')
      bringToFront(first, 'Card')
      first.store.undoAction()
      expect(screensOf(first.store.graph)).toEqual(['Card', 'Panel', 'Backdrop'])
    })
  })

  test('a page’s children written in a new order', async () => {
    await expectOrderSaved((first) => {
      const page = pageOf(first, 'Screens')
      const [backdrop, card, panel] = first.store.graph.getNode(page)?.childIds ?? []
      first.store.graph.updateNode(page, { childIds: [panel, card, backdrop] })
    })
  })

  test('a layer brought to front inside a frame', async () => {
    await expectOrderSaved((first) => bringToFront(first, 'Field'))
  })
})
