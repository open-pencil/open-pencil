import { beforeAll, describe, expect, test } from 'bun:test'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import type { SyncedStores } from '#tests/helpers/collab/synced-stores'
import {
  hiddenLayers,
  reopened,
  settleAll,
  visiblePages,
  withRoom,
  type Room
} from '#tests/helpers/collab/undo-room'

type Store = SyncedStores['hostStore']

beforeAll(async () => {
  await initCodec()
})

function button(graph: SceneGraph, parentId: string, name = 'Button'): string {
  const main = graph.createNode('COMPONENT', parentId, {
    name,
    x: 40,
    y: 60,
    width: 80,
    height: 40
  })
  graph.createNode('RECTANGLE', main.id, { name: 'Plate', width: 80, height: 40 })
  return main.id
}

function selectedLayer(store: Store): string {
  return expectDefined([...store.state.selectedIds][0], 'selected layer')
}

function drawn({ ann, graph, pageId }: Room): string {
  return ann.recordEdit({ label: 'Create' }, () => button(graph, pageId))
}

async function pasted({ ann, graph, pageId, share }: Room): Promise<string> {
  const source = button(graph, pageId)
  await share()
  ann.select([source])
  const { html } = await ann.prepareCopy()
  graph.deleteNode(source)
  await ann.pasteFromHTML(html)
  return selectedLayer(ann)
}

async function duplicatedInFrame({ ann, graph, pageId, share }: Room): Promise<string> {
  const panel = graph.createNode('FRAME', pageId, { name: 'Panel', x: 20, width: 200, height: 200 })
  button(graph, panel.id)
  await share()
  ann.select([panel.id])
  ann.duplicateSelected()
  return expectDefined(graph.getChildren(selectedLayer(ann))[0], 'copied component').id
}

async function duplicatedSet({ ann, graph, pageId, share }: Room): Promise<string> {
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Chip', width: 200, height: 200 })
  button(graph, set.id, 'Size=Small')
  button(graph, set.id, 'Size=Large')
  await share()
  ann.select([set.id])
  ann.duplicateSelected()
  return expectDefined(graph.getChildren(selectedLayer(ann))[1], 'copied variant').id
}

const PANEL = 'Panel(Button(Plate))'
const CHIP = 'Chip(Size=Small(Plate) Size=Large(Plate))'

const MAKERS: {
  name: string
  make: (room: Room) => string | Promise<string>
  made: string
  undone: string
  use: string
  hidden: string
  readBack?: string
}[] = [
  {
    name: 'a drawn component',
    make: drawn,
    made: 'Page 1(Button(Plate))',
    undone: 'Page 1',
    use: 'Use=Button(Plate)',
    hidden: 'Button(Plate)'
  },
  {
    name: 'a pasted component',
    make: pasted,
    made: 'Page 1(Button(Plate))',
    undone: 'Page 1',
    use: 'Use=Button(Plate)',
    hidden: 'Button(Plate)'
  },
  {
    name: 'a component in a duplicated frame',
    make: duplicatedInFrame,
    made: `Page 1(${PANEL} ${PANEL})`,
    undone: `Page 1(${PANEL})`,
    use: 'Use=Button(Plate)',
    hidden: 'Button(Plate)'
  },
  {
    name: 'a duplicated variant set',
    make: duplicatedSet,
    made: `Page 1(${CHIP} ${CHIP})`,
    undone: `Page 1(${CHIP})`,
    use: 'Use=Size=Large(Plate)',
    hidden: CHIP,
    readBack: 'Chip(Size=Large(Plate))'
  }
]

describe('undoing a component someone else already uses keeps it for the instance', () => {
  test.each(MAKERS)('$name', async ({ make, made, undone, use, hidden, readBack = hidden }) => {
    await withRoom(async (opened) => {
      const { ann, graph, screensId, seen, place } = opened
      const mainId = await make(opened)
      const useId = await place(mainId, screensId)
      const main = getNodeOrThrow(graph, mainId)
      const placedAt = [main.parentId, main.x, main.y]
      for (let round = 0; round < 2; round++) {
        ann.undoAction()
        expect(await seen([readBack])).toEqual({
          pages: [undone, `Screens(${use})`],
          hidden: [hidden]
        })
        ann.redoAction()
        expect(await seen()).toEqual({ pages: [made, `Screens(${use})`], hidden: [] })
        const back = getNodeOrThrow(graph, mainId)
        expect([back.parentId, back.x, back.y]).toEqual(placedAt)
        expect(back.deletedFrom).toEqual([])
        expect(getNodeOrThrow(graph, useId).componentId).toBe(mainId)
      }
    })
  })

  test('a variant back in its set has no properties of its own', async () => {
    await withRoom(async (opened) => {
      const { ann, graph, pageId, screensId, share, seen, place } = opened
      const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Chip', width: 200 }).id
      button(graph, set, 'Size=Small')
      await share()
      const large = ann.recordEdit({ label: 'Add variant' }, () => button(graph, set, 'Size=Large'))
      await place(large, screensId)
      ann.undoAction()
      expect((await seen()).hidden).toEqual(['Size=Large(Plate)'])
      graph.updateNode(large, {
        componentPropertyDefinitions: [
          { id: 'icon:1', name: 'Icon', type: 'BOOLEAN', defaultValue: 'true' }
        ]
      })
      ann.redoAction()
      expect((await seen()).pages[0]).toBe(`Page 1(${CHIP})`)
      expect(getNodeOrThrow(graph, large).componentPropertyDefinitions).toEqual([])
    })
  })

  test('an instance inside another main component counts', async () => {
    await withRoom(async (opened) => {
      const { ann, graph, pageId, share, seen, place } = opened
      const card = graph.createNode('COMPONENT', pageId, { name: 'Card', width: 300, height: 300 })
      await share()
      await place(drawn(opened), card.id)
      ann.undoAction()
      expect(await seen()).toEqual({
        pages: ['Page 1(Card(Use=Button(Plate)))', 'Screens'],
        hidden: ['Button(Plate)']
      })
      ann.redoAction()
      expect((await seen()).pages[0]).toBe('Page 1(Card(Use=Button(Plate)) Button(Plate))')
    })
  })

  test('an instance put into the frame that goes away stays with its main component', async () => {
    await withRoom(async (opened) => {
      const { ann, graph, seen, place } = opened
      const mainId = await duplicatedInFrame(opened)
      await place(mainId, expectDefined(graph.getNode(mainId)?.parentId, 'copied frame'))
      ann.undoAction()
      expect(await seen()).toEqual({
        pages: [`Page 1(${PANEL} Use=Button(Plate))`, 'Screens'],
        hidden: ['Button(Plate)']
      })
    })
  })

  test('redo keeps what the other person changed in the component', async () => {
    await withRoom(async (opened) => {
      const { ann, ben, graph, screensId, seen, place } = opened
      const mainId = drawn(opened)
      await place(mainId, screensId)
      ben.graph.updateNode(mainId, { name: 'Primary', opacity: 0.5 })
      await settleAll()
      expect(getNodeOrThrow(graph, mainId)).toMatchObject({ name: 'Primary', opacity: 0.5 })
      ann.undoAction()
      expect((await seen()).hidden).toEqual(['Primary(Plate)'])
      ann.redoAction()
      expect((await seen()).pages[0]).toBe('Page 1(Primary(Plate))')
      expect(getNodeOrThrow(graph, mainId).opacity).toBe(0.5)
    })
  })

  test('a change of the component racing the undo leaves it there to bring back', async () => {
    await withRoom(async (opened) => {
      const { ann, ben, screensId, seen, place } = opened
      const mainId = drawn(opened)
      await place(mainId, screensId)
      ben.graph.updateNode(mainId, { name: 'Primary' })
      ann.undoAction()
      expect((await seen()).hidden).toEqual(['Primary(Plate)'])
      ann.redoAction()
      expect(await seen()).toEqual({
        pages: ['Page 1(Primary(Plate))', 'Screens(Use=Primary(Plate))'],
        hidden: []
      })
    })
  })

  test('a frame the other person made a component of is kept too', async () => {
    await withRoom(async ({ ann, ben, graph, pageId, screensId, seen, place }) => {
      const frame = ann.recordEdit({ label: 'Create' }, () =>
        graph.createNode('FRAME', pageId, { name: 'Tile', width: 50, height: 50 })
      )
      await settleAll()
      ben.select([frame.id])
      ben.createComponentFromSelection()
      await place(frame.id, screensId)
      ann.undoAction()
      expect(await seen()).toEqual({ pages: ['Page 1', 'Screens(Use=Tile)'], hidden: ['Tile'] })
      ann.redoAction()
      expect(await seen()).toEqual({ pages: ['Page 1(Tile)', 'Screens(Use=Tile)'], hidden: [] })
    })
  })
})

describe('redoing a delete of a component used since', () => {
  test('keeps it for the instance', async () => {
    await withRoom(async ({ ann, graph, pageId, screensId, share, seen, place }) => {
      const mainId = button(graph, pageId)
      await share()
      ann.select([mainId])
      ann.deleteSelected()
      ann.undoAction()
      await place(mainId, screensId)
      for (let round = 0; round < 2; round++) {
        ann.redoAction()
        expect(await seen()).toEqual({
          pages: ['Page 1', 'Screens(Use=Button(Plate))'],
          hidden: ['Button(Plate)']
        })
        ann.undoAction()
        expect(await seen()).toEqual({
          pages: ['Page 1(Button(Plate))', 'Screens(Use=Button(Plate))'],
          hidden: []
        })
      }
    })
  })
})

describe('both people undo', () => {
  test('the instance goes and comes back with its main component hidden', async () => {
    await withRoom(async (opened) => {
      const { ann, ben, screensId, seen, place } = opened
      await place(drawn(opened), screensId)
      ann.undoAction()
      await settleAll()
      ben.undoAction()
      await settleAll()
      expect(visiblePages(ann.graph)).toEqual(['Page 1', 'Screens'])
      expect(hiddenLayers(await reopened(ann.graph))).toEqual([])
      ben.redoAction()
      expect(await seen()).toEqual({
        pages: ['Page 1', 'Screens(Use=Button(Plate))'],
        hidden: ['Button(Plate)']
      })
      ann.redoAction()
      expect((await seen()).pages).toEqual(['Page 1(Button(Plate))', 'Screens(Use=Button(Plate))'])
    })
  })

  test('an instance placed again without its main component becomes a frame', async () => {
    await withRoom(async (opened) => {
      const { ann, ben, screensId, seen, place } = opened
      await place(drawn(opened), screensId)
      ben.undoAction()
      await settleAll()
      ann.undoAction()
      await settleAll()
      const placed = { pages: ['Page 1', 'Screens(Use(Plate))'], hidden: [] }
      for (let round = 0; round < 2; round++) {
        ben.redoAction()
        expect(await seen()).toEqual(placed)
        ben.undoAction()
        expect(await seen()).toEqual(placed)
      }
      ann.redoAction()
      await settleAll()
      ben.redoAction()
      expect((await seen()).pages).toEqual(['Page 1(Button(Plate))', 'Screens(Use(Plate))'])
    })
  })

  test('undoing a detach whose component is deleted since leaves the frame', async () => {
    await withRoom(async ({ ann, ben, graph, pageId, screensId, share, seen }) => {
      const mainId = button(graph, pageId)
      const use = expectDefined(graph.createInstance(mainId, screensId, { name: 'Use' }), 'use')
      await share()
      ann.select([use.id])
      ann.detachInstance()
      await settleAll()
      ben.select([mainId])
      ben.deleteSelected()
      await settleAll()
      for (let round = 0; round < 2; round++) {
        ann.undoAction()
        expect((await seen()).pages).toEqual(['Page 1', 'Screens(Use(Plate))'])
        ann.redoAction()
        expect((await seen()).pages).toEqual(['Page 1', 'Screens(Use(Plate))'])
      }
    })
  })

  test('a component the other person deleted and brought back stays on redo', async () => {
    await withRoom(async (opened) => {
      const { ann, ben, screensId, seen, place } = opened
      const mainId = drawn(opened)
      await place(mainId, screensId)
      ben.select([mainId])
      ben.deleteSelected()
      await settleAll()
      ann.undoAction()
      await settleAll()
      ben.undoAction()
      await settleAll()
      ann.redoAction()
      expect(await seen()).toEqual({
        pages: ['Page 1(Button(Plate))', 'Screens(Use=Button(Plate))'],
        hidden: []
      })
    })
  })

  test('undoing a delete leaves the page that keeps the other person’s component', async () => {
    await withRoom(async ({ ann, ben, graph, pageId, screensId, share, seen, place }) => {
      const mine = button(graph, pageId, 'Mine')
      await share()
      await place(mine, screensId, 'First')
      const other = ben.recordEdit({ label: 'Create' }, () => button(ben.graph, pageId, 'Other'))
      await settleAll()
      graph.createInstance(other, screensId, { name: 'Second' })
      ann.select([mine])
      ann.deleteSelected()
      await settleAll()
      ben.undoAction()
      expect((await seen()).hidden).toEqual(['Mine(Plate)', 'Other(Plate)'])
      const uses = 'Screens(First=Mine(Plate) Second=Other(Plate))'
      ann.undoAction()
      expect(await seen()).toEqual({
        pages: ['Page 1(Mine(Plate))', uses],
        hidden: ['Other(Plate)']
      })
      ann.redoAction()
      expect((await seen()).pages).toEqual(['Page 1', uses])
    })
  })
})

describe('without anyone else using it, the component goes as before', () => {
  test('when its own instance is undone first', async () => {
    await withRoom(async (opened) => {
      const { ann, graph, screensId, seen } = opened
      const mainId = drawn(opened)
      ann.recordEdit({ label: 'Place' }, () => graph.createInstance(mainId, screensId))
      ann.undoAction()
      ann.undoAction()
      expect(await seen()).toEqual({ pages: ['Page 1', 'Screens'], hidden: [] })
      expect(graph.getNode(mainId)).toBeUndefined()
      expect(graph.getPages(true)).toHaveLength(2)
    })
  })

  test('when two undos run at once and copies of its instance are still there', async () => {
    await withRoom(async (opened) => {
      const { ann, graph, screensId, share, seen } = opened
      const panel = graph.createNode('COMPONENT', screensId, { name: 'Panel', width: 200 }).id
      graph.createInstance(panel, screensId, { name: 'Outer' })
      await share()
      const mainId = drawn(opened)
      ann.recordEdit({ label: 'Place' }, () => graph.createInstance(mainId, panel))
      await settleAll()
      ann.undoAction()
      ann.undoAction()
      expect((await seen()).pages).toEqual(['Page 1', 'Screens(Panel Outer=Panel)'])
      expect(graph.getNode(mainId)).toBeUndefined()
      expect(graph.getPages(true)).toHaveLength(2)
    })
  })

  test('when the edit linked an older instance to it', async () => {
    await withRoom(async ({ ann, graph, pageId, screensId, seen }) => {
      const old = button(graph, pageId, 'Old')
      const use = expectDefined(graph.createInstance(old, screensId, { name: 'Use' }), 'instance')
      ann.recordEdit({ label: 'Swap' }, () => {
        graph.swapInstanceComponent(use.id, button(graph, pageId, 'New'))
      })
      ann.undoAction()
      expect(await seen()).toEqual({
        pages: ['Page 1(Old(Plate))', 'Screens(Use=Old(Plate))'],
        hidden: []
      })
      expect(graph.getPages(true)).toHaveLength(2)
    })
  })
})
