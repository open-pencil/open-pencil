import { beforeAll, expect, test } from 'bun:test'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { settleAll, withRoom, type Room } from '#tests/helpers/collab/undo-room'

beforeAll(async () => {
  await initCodec()
})

function drawButton({ ann, graph, pageId }: Room): string {
  return ann.recordEdit({ label: 'Create' }, () => {
    const main = graph.createNode('COMPONENT', pageId, { name: 'Button', width: 80, height: 40 })
    graph.createNode('RECTANGLE', main.id, { name: 'Plate', width: 80, height: 40 })
    return main.id
  })
}

async function deleteScreens({ ben, screensId }: Room) {
  void ben.deletePage(screensId)
  await settleAll()
}

test('an instance detached by undo stays when redo deletes its page again', async () => {
  await withRoom(async (opened) => {
    const { ann, ben, screensId, seen, place } = opened
    await place(drawButton(opened), screensId)
    await deleteScreens(opened)
    ann.undoAction()
    await settleAll()
    ben.undoAction()
    await settleAll()
    ann.redoAction()
    const pages = ['Page 1(Button(Plate))', 'Screens(Use(Plate))']
    expect((await seen()).pages).toEqual(pages)
    for (let round = 0; round < 2; round++) {
      ben.redoAction()
      expect((await seen()).pages).toEqual(pages)
      ben.undoAction()
      expect((await seen()).pages).toEqual(pages)
    }
  })
})

const ADDED_BY_ANN: [string, (room: Room, boxId: string, mainId: string) => void, string][] = [
  ['a layer', ({ graph }, boxId) => graph.createNode('ELLIPSE', boxId, { name: 'Dot' }), 'Dot'],
  [
    'an instance',
    ({ graph, screensId }, _boxId, mainId) =>
      graph.createInstance(mainId, screensId, { name: 'Hers' }),
    'Hers=Button(Plate)'
  ]
]

test.each(ADDED_BY_ANN)(
  '%s someone added to a page keeps it when redo deletes it again',
  async (_name, add, added) => {
    await withRoom(async (opened) => {
      const { ann, ben, graph, screensId, seen } = opened
      const mainId = drawButton(opened)
      const box = graph.createNode('FRAME', screensId, { name: 'Box', width: 90, height: 90 })
      await settleAll()
      await deleteScreens(opened)
      ben.undoAction()
      await settleAll()
      ann.recordEdit({ label: 'Add' }, () => add(opened, box.id, mainId))
      for (let round = 0; round < 2; round++) {
        await settleAll()
        ben.redoAction()
        expect((await seen()).pages).toEqual(['Page 1(Button(Plate))', `Screens(${added})`])
        ben.undoAction()
        const [, screens] = (await seen()).pages
        expect(screens).toContain('Box')
        expect(screens).toContain(added)
      }
    })
  }
)

test('a page goes again though its instance got a layer its main component was given', async () => {
  await withRoom(async (opened) => {
    const { ann, ben, graph, screensId, seen, place } = opened
    const mainId = drawButton(opened)
    await place(mainId, screensId)
    await deleteScreens(opened)
    ben.undoAction()
    await settleAll()
    ann.recordEdit({ label: 'Add' }, () => graph.createNode('ELLIPSE', mainId, { name: 'Dot' }))
    ann.flushComponentSync()
    await settleAll()
    expect(getNodeOrThrow(graph, screensId).childIds).toHaveLength(1)
    ben.redoAction()
    expect((await seen()).pages).toEqual(['Page 1(Button(Plate Dot))'])
  })
})
