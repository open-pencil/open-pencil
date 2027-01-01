import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { loadSVGStyles } from '@open-pencil/core/io/formats/svg'
import { compileScript } from '@open-pencil/core/tools'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'

import { settleAll, withRoom, type Room } from '#tests/helpers/collab/undo-room'

beforeAll(async () => {
  await Promise.all([initCodec(), loadSVGStyles()])
})

const CARD_TAKEN_APART = `
  while (figma.getNodeById(cardId)?.type === 'COMPONENT') {
    await new Promise((resolve) => setTimeout(resolve, 1))
  }
`

/** A component Ann made of a frame, which her undo turns back into that frame. */
async function makeCard({ ann, graph, pageId, share }: Room): Promise<string> {
  const frame = graph.createNode('FRAME', pageId, { name: 'Card', width: 200, height: 100 }).id
  graph.createNode('RECTANGLE', frame, { name: 'Plate', width: 40, height: 20 })
  await share()
  ann.select([frame])
  ann.createComponentFromSelection()
  await settleAll()
  return expectDefined([...ann.state.selectedIds][0], 'component')
}

/** Ben's script runs `edit`, commits it, and takes it back once Ann has undone the component. */
async function takeBackAfterAnnUndoes({ ann, ben }: Room, cardId: string, edit: string) {
  const script = compileScript(`
    const cardId = ${JSON.stringify(cardId)}
    ${edit}
    figma.commitUndo()
    ${CARD_TAKEN_APART}
    figma.triggerUndo()
  `)
  const run = ben.recordEditAsync({ label: 'Agent: eval' }, () => script(new FigmaAPI(ben.graph)))
  await settleAll()
  ann.undoAction()
  await run
}

test('a script’s undo leaves the instance it placed once someone’s undo detached it', async () => {
  await withRoom(async (room) => {
    const cardId = await makeCard(room)
    await takeBackAfterAnnUndoes(
      room,
      cardId,
      `const use = figma.getNodeById(cardId).createInstance()
       use.name = 'Use'
       figma.getNodeById(${JSON.stringify(room.screensId)}).appendChild(use)`
    )
    expect((await room.seen()).pages).toEqual(['Page 1(Card(Plate))', 'Screens(Use(Plate))'])
  })
})

test('a script’s undo detaches the instance it brings back once its component is gone', async () => {
  await withRoom(async (room) => {
    const cardId = await makeCard(room)
    const useId = await room.place(cardId, room.screensId)
    await takeBackAfterAnnUndoes(
      room,
      cardId,
      `figma.getNodeById(${JSON.stringify(useId)}).remove()`
    )
    expect(room.graph.getNode(useId)?.type).toBe('FRAME')
    expect((await room.seen()).pages).toEqual(['Page 1(Card(Plate))', 'Screens(Use(Plate))'])
  })
})
