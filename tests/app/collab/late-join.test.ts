import { describe, expect, test } from 'bun:test'

import * as Y from 'yjs'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'

import {
  editsFile,
  FILE_SCREENS,
  layerNamed,
  layout,
  named,
  pageOf,
  saved,
  savedScreens,
  withFileTabs,
  type BeforeJoin,
  type OpenTab,
  type FileTab
} from '#tests/helpers/collab/file-room'

type Peer = FileTab

/**
 * Holds back the file's answers to which page builds a layer until `answer`, so a test decides
 * what happens before the file answers; `asked` lists the layers the room asked about.
 */
function heldAnswers() {
  const asked: string[] = []
  const answered = createDeferred<undefined>()
  return {
    asked,
    answer: () => answered.resolve(undefined),
    beforeJoin(store: EditorStore) {
      const find = store.pageHoldingNode.bind(store)
      store.pageHoldingNode = async (nodeId) => {
        asked.push(nodeId)
        await answered.promise
        return find(nodeId)
      }
    }
  }
}

/** The first peer loads the screens and edits them; then the second peer joins. */
async function joinAfter(
  open: (options?: OpenTab) => Promise<Peer>,
  settle: () => Promise<void>,
  edit: (first: Peer) => void,
  beforeJoin?: BeforeJoin
): Promise<{ first: Peer; late: Peer }> {
  const first = await open()
  await first.store.loadPageNodes(pageOf(first, 'Screens'))
  await settle()
  edit(first)
  await settle()
  const late = await open({ beforeJoin })
  await settle()
  return { first, late }
}

const moveBackdropToCover = (first: Peer) =>
  first.store.graph.reparentNode(layerNamed(first, 'Backdrop').id, pageOf(first, 'Cover'))

const MOVED = { cover: ['Title', 'Backdrop'], screens: ['Card', 'Panel'] }

describe('a peer joining after edits to a page it has not loaded keeps them', () => {
  test('a layer deleted before it joins stays deleted in its save', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const { late } = await joinAfter(open, settle, (first) =>
        first.store.graph.deleteNode(layerNamed(first, 'Card').id)
      )
      expect(late.loaded).toEqual(['Screens'])
      expect(await savedScreens(late)).toEqual(['Backdrop', 'Panel'])
    })
  })

  test('a layer moved off the page before it joins shows and saves where it was moved', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const { late } = await joinAfter(open, settle, moveBackdropToCover)
      expect(late.loaded).toEqual(['Screens'])
      expect(layout(late.store.graph)).toMatchObject(MOVED)
      expect(layout(await saved(late))).toMatchObject(MOVED)
    })
  })

  test('a page loaded before the file answers is not loaded again', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const answers = heldAnswers()
      const { late } = await joinAfter(open, settle, moveBackdropToCover, answers.beforeJoin)
      expect(answers.asked).toHaveLength(1)
      await late.store.loadPageNodes(pageOf(late, 'Screens'))
      await settle()
      answers.answer()
      await settle()

      expect(late.loaded).toEqual(['Screens'])
      expect(layout(late.store.graph)).toMatchObject(MOVED)
    })
  })

  test('a moved layer deleted before the file answers stays deleted in the save', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const answers = heldAnswers()
      const { first, late } = await joinAfter(open, settle, moveBackdropToCover, answers.beforeJoin)
      first.store.graph.deleteNode(layerNamed(first, 'Backdrop').id)
      await settle()
      expect(late.loaded).toEqual([])
      answers.answer()
      await settle()

      expect(late.loaded).toEqual(['Screens'])
      expect(layout(await saved(late))).toMatchObject({
        cover: ['Title'],
        screens: ['Card', 'Panel']
      })
    })
  })

  test('the file is asked once for a layer edited again before it answers', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const answers = heldAnswers()
      const { first, late } = await joinAfter(open, settle, moveBackdropToCover, answers.beforeJoin)
      first.store.graph.updateNode(layerNamed(first, 'Backdrop').id, { name: 'Renamed' })
      await settle()
      answers.answer()
      await settle()

      expect(answers.asked).toHaveLength(1)
      expect(late.loaded).toEqual(['Screens'])
      expect(layout(late.store.graph).cover).toEqual(['Title', 'Renamed'])
    })
  })

  test('a deleted layer restored before the file answers loads its page once', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const answers = heldAnswers()
      let card = ''
      const { first, late } = await joinAfter(
        open,
        settle,
        (peer) => {
          card = layerNamed(peer, 'Card').id
          peer.store.select([card])
          peer.store.deleteSelected()
        },
        answers.beforeJoin
      )
      expect(answers.asked).toEqual([card])
      first.store.undoAction()
      await settle()
      expect(layout(first.store.graph).screens).toEqual(FILE_SCREENS)
      answers.answer()
      await settle()

      expect(late.loaded).toEqual(['Screens'])
      expect(await savedScreens(late)).toEqual(FILE_SCREENS)
    })
  })

  test('a peer that leaves before the file answers loads nothing', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const answers = heldAnswers()
      const { late } = await joinAfter(open, settle, moveBackdropToCover, answers.beforeJoin)
      late.session.dispose()
      answers.answer()
      await settle()

      expect(answers.asked).toHaveLength(1)
      expect(late.loaded).toEqual([])
    })
  })
})

describe('a tab that loads a page before it knows the room’s document', () => {
  /**
   * The first tab shares the file; the second loads the screens while what the room sends it
   * is held back, then makes `edit`, then hears the room; a third joins afterwards.
   */
  async function loadBeforeRoot(edit: (tab: Peer) => void) {
    let third: Peer | undefined
    let saved3: string[] = []
    await withFileTabs(await editsFile(), async (open, settle) => {
      await open()
      const room = createDeferred<undefined>()
      const second = await open({ receiveAfter: room.promise })
      await second.store.loadPageNodes(pageOf(second, 'Screens'))
      edit(second)
      await settle()
      room.resolve(undefined)
      await settle()
      third = await open()
      await settle()
      saved3 = layout(await saved(third)).screens
      expect(layout(second.store.graph).screens).toEqual(saved3)
    })
    return { third: expectDefined(third, 'third tab'), screens: saved3 }
  }

  test('sends the page as loaded, so a later peer loads nothing', async () => {
    const { third, screens } = await loadBeforeRoot(() => undefined)
    expect(screens).toEqual(FILE_SCREENS)
    expect(third.loaded).toEqual([])
  })

  test('keeps an edit made with it marked, so a later peer loads that page', async () => {
    const { third, screens } = await loadBeforeRoot((tab) =>
      tab.store.graph.updateNode(layerNamed(tab, 'Card').id, { name: 'Renamed' })
    )
    expect(screens).toEqual(['Backdrop', 'Renamed', 'Panel'])
    expect(third.loaded).toEqual(['Screens'])
  })

  test('keeps the page’s layers when it writes their order, and the order', async () => {
    const { third, screens } = await loadBeforeRoot((tab) => {
      const page = pageOf(tab, 'Screens')
      const [backdrop, card, panel] = tab.store.graph.getNode(page)?.childIds ?? []
      tab.store.graph.updateNode(page, { childIds: [panel, card, backdrop] })
    })
    expect(screens).toEqual(['Panel', 'Card', 'Backdrop'])
    expect(third.loaded).toEqual(['Screens'])
  })

  test('keeps the page’s layers it reordered, and their order', async () => {
    const { third, screens } = await loadBeforeRoot((tab) =>
      tab.store.graph.insertChildAt(layerNamed(tab, 'Card').id, pageOf(tab, 'Screens'), 0)
    )
    expect(screens).toEqual(['Card', 'Backdrop', 'Panel'])
    expect(third.loaded).toEqual(['Screens'])
  })
})

/** A button component on one page, and an instance of it on another. */
async function buttonFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  const button = graph.createNode('COMPONENT', graph.addPage('Components').id, { name: 'Button' })
  graph.createNode('RECTANGLE', button.id, { name: 'Face', width: 20 })
  graph.createNode('RECTANGLE', button.id, { name: 'Edge', width: 20 })
  graph.createInstance(button.id, graph.addPage('Screens').id, { name: 'Primary' })
  return exportFigFile(graph)
}

describe('a tab that loads a component and then its instances before it hears the room', () => {
  /** The first tab makes `edit` to the button's face; the second then hears of it. */
  async function hearAfterLoading(
    edit: (graph: SceneGraph, face: string) => void,
    check: (second: Peer) => Promise<void>
  ) {
    await withFileTabs(await buttonFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Components'))
      await settle()
      edit(first.store.graph, layerNamed(first, 'Face').id)
      await settle()
      const room = createDeferred<undefined>()
      const second = await open({ receiveAfter: room.promise })
      for (const page of ['Components', 'Screens']) {
        await second.store.loadPageNodes(pageOf(second, page))
        await settle()
      }
      room.resolve(undefined)
      await settle()
      await check(second)
    })
  }

  test('shows the room’s edit of the component in the instances', async () => {
    await hearAfterLoading(
      (graph, face) => graph.updateNode(face, { width: 77 }),
      async (second) => {
        const widths = named(second.store.graph, 'Face').map((layer) => layer.width)
        expect(widths.length).toBeGreaterThan(1)
        expect(new Set(widths)).toEqual(new Set([77]))
      }
    )
  })

  test('drops what the room deleted from the component, and saves', async () => {
    await hearAfterLoading(
      (graph, face) => graph.deleteNode(face),
      async (second) => {
        expect(named(second.store.graph, 'Face')).toEqual([])
        expect(named(await saved(second), 'Face')).toEqual([])
      }
    )
  })
})

/** Panel's layers in order. */
function panelChildren(graph: SceneGraph): string[] {
  return graph.getChildren(expectDefined(named(graph, 'Panel')[0], 'panel').id).map((l) => l.name)
}

/** A peer's document and save hold the cover and the panel as another peer's do. */
async function expectJoinedAs(late: Peer, first: Peer) {
  expect(layout(late.store.graph).cover).toEqual(layout(first.store.graph).cover)
  expect(panelChildren(late.store.graph)).toEqual(panelChildren(first.store.graph))
  const [file, reference] = [await saved(late), await saved(first)]
  expect(layout(file)).toEqual(layout(reference))
  expect(panelChildren(file)).toEqual(panelChildren(reference))
}

describe('a frame on a page a peer has not loaded, filled before the peer joins', () => {
  /** Moves the panel to the cover, then `fill`s it; a peer joins and ends as the first does. */
  async function expectPanelJoined(fill: (first: Peer, panel: string) => void) {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const { first, late } = await joinAfter(open, settle, (peer) => {
        const panel = layerNamed(peer, 'Panel').id
        peer.store.graph.reparentNode(panel, pageOf(peer, 'Cover'))
        fill(peer, panel)
      })
      expect(late.loaded).toEqual(['Screens'])
      await expectJoinedAs(late, first)
    })
  }

  test('keeps a layer added to it after it moved to a loaded page', async () => {
    await expectPanelJoined((first, panel) =>
      first.store.graph.createNode('RECTANGLE', panel, { name: 'Note' })
    )
  })

  test('keeps a layer moved into it after it moved to a loaded page', async () => {
    await expectPanelJoined((first, panel) =>
      first.store.graph.reparentNode(layerNamed(first, 'Title').id, panel)
    )
  })

  test('keeps a layer moved into it from a loaded page', async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const { first, late } = await joinAfter(open, settle, (peer) =>
        peer.store.graph.reparentNode(layerNamed(peer, 'Title').id, layerNamed(peer, 'Panel').id)
      )
      expect(late.loaded).toEqual(['Screens'])
      await expectJoinedAs(late, first)
    })
  })

  const FILLS = {
    'a layer added to it': (first: Peer, panel: string) =>
      first.store.graph.createNode('RECTANGLE', panel, { name: 'Note' }).id,
    'a layer moved into it': (first: Peer, panel: string) => {
      const title = layerNamed(first, 'Title').id
      first.store.graph.reparentNode(title, panel)
      return title
    }
  }

  /** The parents the room records for a layer, as a peer's copy of the room has them. */
  function roomParents(peer: Peer, id: string): string[] {
    const parents = peer.room().getMap<Y.Map<unknown>>('nodes').get(id)?.get('parents')
    return parents instanceof Y.Map ? [...parents.keys()] : []
  }

  for (const [fill, apply] of Object.entries(FILLS)) {
    for (const moved of [false, true]) {
      const where = moved ? ', the frame moved to a loaded page' : ''
      test(`keeps ${fill} when its writer's link is ahead of the frame author's${where}`, async () => {
        await withFileTabs(await editsFile(), async (open, settle) => {
          const first = await open()
          const second = await open()
          const link = createDeferred<undefined>()
          const third = await open({ receiveFrom: { tab: second, after: link.promise } })
          // The second peer sends the screens; the third hears of them only once its slow link
          // from the second delivers, after the first peer's change that builds on them, which
          // the third's room cannot place under the frame until the frame arrives.
          await second.store.loadPageNodes(pageOf(second, 'Screens'))
          if (moved) {
            second.store.graph.reparentNode(layerNamed(second, 'Panel').id, pageOf(second, 'Cover'))
          }
          await settle()
          await first.store.loadPageNodes(pageOf(first, 'Screens'))
          await settle()
          const panel = layerNamed(first, 'Panel').id
          const layer = apply(first, panel)
          await settle()
          expect(third.room().getMap('nodes').has(panel)).toBe(false)
          expect(roomParents(third, layer)).not.toContain(panel)
          expect(third.store.graph.getNode(layer)?.parentId).not.toBe(panel)
          link.resolve(undefined)
          await settle()

          expect(third.loaded).toEqual(['Screens'])
          await expectJoinedAs(third, first)
        })
      })
    }
  }
})
