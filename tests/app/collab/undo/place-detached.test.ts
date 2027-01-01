import { beforeAll, describe, expect, test } from 'bun:test'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { settleAll, withRoom, type Room } from '#tests/helpers/collab/undo-room'

beforeAll(async () => {
  await initCodec()
})

const BOX = { width: 40, height: 20 }

const childIds = ({ graph }: Room, id: string) => graph.getChildren(id).map((child) => child.id)

/** A component Ann made of a frame holding a layer and an instance. */
async function made({ ann, graph, pageId, share }: Room): Promise<string> {
  const icon = graph.createNode('COMPONENT', pageId, { name: 'Icon', ...BOX }).id
  graph.createNode('RECTANGLE', icon, { name: 'Glyph', ...BOX })
  const frame = graph.createNode('FRAME', pageId, { name: 'Card', width: 200, height: 100 }).id
  graph.createNode('RECTANGLE', frame, { name: 'Plate', ...BOX, x: 30 })
  graph.createInstance(icon, frame, { name: 'Star', y: 40 })
  await share()
  ann.select([frame])
  ann.createComponentFromSelection()
  await settleAll()
  return expectDefined([...ann.state.selectedIds][0], 'component')
}

type Detach = (room: Room, useId: string) => void

const byHand: Detach = ({ ann }, useId) => {
  ann.select([useId])
  ann.detachInstance()
}

const DETACHES: [string, Detach][] = [
  ['hand', byHand],
  ['undoing its component', ({ ann }) => ann.undoAction()]
]

const CARD = 'Plate Star=Icon(Glyph)'

describe.each(DETACHES)('an instance detached by %s since it was placed', (by, detach) => {
  const isGone = by !== 'hand'

  test('stays with all it holds when the placement is undone and redone', async () => {
    await withRoom(async (room) => {
      const { ann, ben, graph, screensId, share, seen, place } = room
      const older = graph.createNode('RECTANGLE', screensId, { name: 'Older', ...BOX, x: 600 }).id
      await share()
      const useId = await place(await made(room), screensId)
      detach(room, useId)
      await settleAll()
      ann.recordEdit({ label: 'Move in' }, () => graph.reparentNode(older, useId))
      const glyph = childIds(room, childIds(room, useId)[1])[0]
      ann.updateNodeWithUndo(glyph, { opacity: 0.25 }, 'Fade')
      const before = await seen()
      expect(before.pages[1]).toBe(`Screens(Use(${CARD} Older))`)
      const held = childIds(room, useId)
      for (let round = 0; round < 2; round++) {
        ben.undoAction()
        expect(await seen()).toEqual(before)
        expect(ben.undo.canUndo).toBe(false)
        ben.redoAction()
        expect(await seen()).toEqual(before)
        expect(ben.undo.canRedo).toBe(false)
      }
      expect(childIds(room, useId)).toEqual(held)
      expect(getNodeOrThrow(graph, glyph).opacity).toBe(0.25)
    })
  })

  test('stays in the frame someone moved it into', async () => {
    await withRoom(async (room) => {
      const { ben, graph, screensId, share, seen, place } = room
      const panel = graph.createNode('FRAME', screensId, { name: 'Panel', x: 500, width: 300 }).id
      await share()
      const useId = await place(await made(room), screensId)
      detach(room, useId)
      await settleAll()
      graph.reparentNode(useId, panel)
      const before = await seen()
      ben.undoAction()
      expect(await seen()).toEqual(before)
      ben.redoAction()
      expect(await seen()).toEqual(before)
    })
  })

  test('stays while the others placed in the same step go and come back', async () => {
    await withRoom(async (room) => {
      const { ben, screensId, seen } = room
      const mainId = await made(room)
      const useId = ben.recordEdit({ label: 'Paste' }, () => {
        ben.graph.createNode('RECTANGLE', screensId, { name: 'Under', ...BOX })
        const use = ben.graph.createInstance(mainId, screensId, { name: 'Use', x: 300 })
        ben.graph.createNode('RECTANGLE', screensId, { name: 'Over', ...BOX })
        return expectDefined(use, 'instance').id
      })
      await settleAll()
      detach(room, useId)
      const before = await seen()
      for (let round = 0; round < 2; round++) {
        ben.undoAction()
        expect((await seen()).pages[1]).toBe(`Screens(Use(${CARD}))`)
        ben.redoAction()
        expect((await seen()).pages[1]).toBe(before.pages[1])
      }
      expect(before.pages[1]).toBe(`Screens(Under Use(${CARD}) Over)`)
    })
  })

  test('moves out whole when the frame it was duplicated in goes', async () => {
    await withRoom(async (room) => {
      const { ben, graph, screensId, seen, place } = room
      const mainId = await made(room)
      const panel = graph.createNode('FRAME', screensId, { name: 'Panel', x: 20, width: 400 }).id
      const first = await place(mainId, panel)
      ben.state.currentPageId = screensId
      ben.select([panel])
      ben.duplicateSelected()
      await settleAll()
      const copy = expectDefined([...ben.state.selectedIds][0], 'copied frame')
      const useId = childIds(room, copy)[0]
      detach(room, useId)
      await settleAll()
      const placeOfUse = graph.getAbsolutePosition(useId)
      const kept = isGone ? `Panel(Use(${CARD}))` : `Panel(Use=Card(${CARD}))`
      ben.undoAction()
      expect((await seen()).pages[1]).toBe(`Screens(${kept} Use(${CARD}))`)
      expect(graph.getAbsolutePosition(useId)).toEqual(placeOfUse)
      ben.redoAction()
      const { pages } = await seen()
      expect(childIds(room, copy)).toEqual([])
      expect(pages[1].split('Use').length).toBe(3)
      expect(graph.getAbsolutePosition(useId)).toEqual(placeOfUse)
      ben.undoAction()
      expect((await seen()).pages[1]).toBe(`Screens(${kept} Use(${CARD}))`)
      expect(graph.getNode(first)?.parentId).toBe(panel)
    })
  })

  test('stays when someone made a component of it', async () => {
    await withRoom(async (room) => {
      const { ann, ben, screensId, seen, place } = room
      const useId = await place(await made(room), screensId)
      detach(room, useId)
      await settleAll()
      ann.select([useId])
      ann.createComponentFromSelection()
      const before = await seen()
      ben.undoAction()
      expect(await seen()).toEqual(before)
      ben.redoAction()
      expect(await seen()).toEqual(before)
    })
  })

  test('comes back on redo when someone deleted the frame', async () => {
    await withRoom(async (room) => {
      const { ben, graph, screensId, seen, place } = room
      const useId = await place(await made(room), screensId)
      detach(room, useId)
      await settleAll()
      graph.deleteNode(useId)
      await settleAll()
      ben.undoAction()
      expect((await seen()).pages[1]).toBe('Screens')
      ben.redoAction()
      const again = isGone ? `Screens(Use(${CARD}))` : `Screens(Use=Card(${CARD}))`
      expect((await seen()).pages[1]).toBe(again)
    })
  })

  test('stays when the component comes back between undo and redo', async () => {
    await withRoom(async (room) => {
      const { ann, ben, screensId, seen, place } = room
      const useId = await place(await made(room), screensId)
      detach(room, useId)
      await settleAll()
      ben.undoAction()
      await settleAll()
      if (isGone) {
        ann.redoAction()
      } else {
        ann.undoAction()
      }
      const between = await seen()
      ben.redoAction()
      expect(await seen()).toEqual(between)
      ben.undoAction()
      expect((await seen()).pages[1]).toBe(isGone ? between.pages[1] : 'Screens')
    })
  })
})

test('one person’s own detach is undone before the placement, as before', async () => {
  await withRoom(async (room) => {
    const { ann, graph, screensId, seen } = room
    const mainId = await made(room)
    const use = ann.recordEdit({ label: 'Place' }, () =>
      graph.createInstance(mainId, screensId, { name: 'Use' })
    )
    byHand(room, expectDefined(use, 'instance').id)
    const pages = async () => (await seen()).pages[1]
    for (let round = 0; round < 2; round++) {
      ann.undoAction()
      expect(await pages()).toBe(`Screens(Use=Card(${CARD}))`)
      ann.undoAction()
      expect(await pages()).toBe('Screens')
      ann.redoAction()
      expect(await pages()).toBe(`Screens(Use=Card(${CARD}))`)
      ann.redoAction()
      expect(await pages()).toBe(`Screens(Use(${CARD}))`)
    }
  })
})
