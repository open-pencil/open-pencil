import { describe, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import type { EditorStore } from '@/app/editor/session'

import {
  layerNamed,
  pageOf,
  saved,
  withFileTabs,
  type FileTab,
  type OpenTab
} from '#tests/helpers/collab/file-room'

const PAGES = ['Cover', 'Screens', 'Archive', 'Extra'] as const
type Page = (typeof PAGES)[number]

/** A cover, then three pages that load when first shown, one layer or two on each. */
async function pagesFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  graph.createNode('RECTANGLE', cover.id, { name: 'Title' })
  const screens = graph.addPage('Screens')
  graph.createNode('RECTANGLE', screens.id, { name: 'Backdrop' })
  graph.createNode('RECTANGLE', screens.id, { name: 'Card' })
  graph.createNode('RECTANGLE', graph.addPage('Archive').id, { name: 'Old' })
  graph.createNode('RECTANGLE', graph.addPage('Extra').id, { name: 'Spare' })
  return exportFigFile(graph)
}

/** Each page's layers by name. */
function pageLayers(graph: SceneGraph): Record<Page, string[]> {
  const names = (name: Page) => {
    const page = graph.getPages().find((candidate) => candidate.name === name)
    return page ? graph.getChildren(page.id).map((layer) => layer.name) : []
  }
  return {
    Cover: names('Cover'),
    Screens: names('Screens'),
    Archive: names('Archive'),
    Extra: names('Extra')
  }
}

/**
 * Counts what the room asks the file about, by layer; with `none`, the file answers that no
 * pending page builds any of them.
 */
function countedAnswers({ none = false } = {}) {
  const asked: string[] = []
  return {
    asked,
    beforeJoin(store: EditorStore) {
      const find = store.pageHoldingNode.bind(store)
      store.pageHoldingNode = async (nodeId) => {
        asked.push(nodeId)
        return none ? null : find(nodeId)
      }
    }
  }
}

function move(peer: FileTab, layer: string, page: Page) {
  peer.store.graph.reparentNode(layerNamed(peer, layer).id, pageOf(peer, page))
}

/**
 * The first peer loads every page, so the order it gives a moved layer is its own, and runs
 * `edit`; then a peer joins, which has loaded none of them. It saves what the first peer does.
 */
async function joinAfterMoves(
  edit: (first: FileTab) => void,
  { join, shows }: { join?: OpenTab; shows?: Partial<Record<Page, string[]>> } = {}
): Promise<string[]> {
  let loaded: string[] = []
  await withFileTabs(await pagesFile(), async (open, settle) => {
    const first = await open()
    for (const page of ['Screens', 'Archive', 'Extra'] as const) {
      await first.store.loadPageNodes(pageOf(first, page))
    }
    await settle()
    edit(first)
    await settle()
    const late = await open(join)
    await settle()

    if (shows) expect(pageLayers(late.store.graph)).toMatchObject(shows)
    expect(pageLayers(await saved(late))).toEqual(pageLayers(await saved(first)))
    loaded = late.loaded.toSorted()
  })
  return loaded
}

describe('a layer moved between pages a joining peer has not loaded', () => {
  test('shows and saves on the page it was moved to, both pages loaded', async () => {
    const loaded = await joinAfterMoves((first) => move(first, 'Backdrop', 'Archive'), {
      shows: { Archive: ['Old', 'Backdrop'], Screens: ['Card'] }
    })
    expect(loaded).toEqual(['Archive', 'Screens'])
  })

  test('moved the other way, from the later page to the earlier one', async () => {
    const loaded = await joinAfterMoves((first) => move(first, 'Old', 'Screens'), {
      shows: { Screens: ['Backdrop', 'Card', 'Old'], Archive: [] }
    })
    expect(loaded).toEqual(['Archive', 'Screens'])
  })

  test('moved on again, through a third page, loads the first and the last', async () => {
    const loaded = await joinAfterMoves(
      (first) => {
        move(first, 'Backdrop', 'Archive')
        move(first, 'Backdrop', 'Extra')
      },
      { shows: { Extra: ['Spare', 'Backdrop'], Screens: ['Card'] } }
    )
    expect(loaded).toEqual(['Extra', 'Screens'])
  })

  test('deleted after the move loads only the page the file builds it on', async () => {
    const loaded = await joinAfterMoves((first) => {
      move(first, 'Backdrop', 'Archive')
      first.store.graph.deleteNode(layerNamed(first, 'Backdrop').id)
    })
    expect(loaded).toEqual(['Screens'])
  })

  test('keeps the move when the joiner loaded the page it came from before hearing of it', async () => {
    const room = createDeferred<undefined>()
    let loaded: string[] = []
    await withFileTabs(await pagesFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      move(first, 'Backdrop', 'Archive')
      await settle()
      const late = await open({ receiveAfter: room.promise })
      await late.store.loadPageNodes(pageOf(late, 'Screens'))
      await settle()
      room.resolve(undefined)
      await settle()

      // Neither peer loaded the archive, whose own layers wait in the file.
      expect(pageLayers(late.store.graph)).toEqual(pageLayers(first.store.graph))
      expect(pageLayers(await saved(late))).toEqual(pageLayers(await saved(first)))
      loaded = late.loaded
    })
    expect(loaded).toEqual(['Screens'])
  })

  test('deleted while the joiner waits on the file, after the page it moved to loaded', async () => {
    const answered = createDeferred<undefined>()
    const asked: string[] = []
    let loaded: string[] = []
    await withFileTabs(await pagesFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      move(first, 'Backdrop', 'Archive')
      await settle()
      const late = await open({
        beforeJoin(store) {
          const find = store.pageHoldingNode.bind(store)
          store.pageHoldingNode = async (nodeId) => {
            asked.push(nodeId)
            await answered.promise
            return find(nodeId)
          }
        }
      })
      await settle()
      expect(late.loaded).toEqual(['Archive'])
      expect(asked).toEqual([layerNamed(first, 'Backdrop').id])
      first.store.graph.deleteNode(layerNamed(first, 'Backdrop').id)
      await settle()
      answered.resolve(undefined)
      await settle()

      expect(pageLayers(await saved(late))).toEqual(pageLayers(await saved(first)))
      loaded = late.loaded.toSorted()
    })
    expect(loaded).toEqual(['Archive', 'Screens'])
  })

  test('deleted before the page it moved to finished loading', async () => {
    const loads = createDeferred<undefined>()
    let loaded: string[] = []
    await withFileTabs(await pagesFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      move(first, 'Backdrop', 'Archive')
      await settle()
      const late = await open({
        beforeJoin(store) {
          const load = store.loadPageNodes.bind(store)
          store.loadPageNodes = async (pageId) => {
            await loads.promise
            return load(pageId)
          }
        }
      })
      await settle()
      expect(late.loaded).toEqual([])
      first.store.graph.deleteNode(layerNamed(first, 'Backdrop').id)
      await settle()
      loads.resolve(undefined)
      await settle()

      expect(pageLayers(await saved(late))).toEqual(pageLayers(await saved(first)))
      loaded = late.loaded.toSorted()
    })
    expect(loaded).toEqual(['Archive', 'Screens'])
  })

  test('a page nobody edited loads alone and asks the file nothing', async () => {
    const answers = countedAnswers()
    let loaded: string[] = []
    await withFileTabs(await pagesFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await first.store.loadPageNodes(pageOf(first, 'Archive'))
      await settle()
      const late = await open({ beforeJoin: answers.beforeJoin })
      await settle()
      expect(late.loaded).toEqual([])
      await late.store.loadPageNodes(pageOf(late, 'Screens'))
      await settle()
      loaded = late.loaded
    })
    expect(loaded).toEqual(['Screens'])
    expect(answers.asked).toEqual([])
  })

  test('a layer no pending page builds is asked about once, however many pages load', async () => {
    const answers = countedAnswers({ none: true })
    await withFileTabs(await pagesFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      move(first, 'Backdrop', 'Archive')
      await settle()
      const late = await open({ beforeJoin: answers.beforeJoin })
      await settle()
      await late.store.loadPageNodes(pageOf(late, 'Extra'))
      await settle()

      expect(late.loaded).toEqual(['Archive', 'Extra'])
      expect(answers.asked).toEqual([layerNamed(first, 'Backdrop').id])
    })
  })
})
