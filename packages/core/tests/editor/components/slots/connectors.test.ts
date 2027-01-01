import { afterEach, describe, expect, test } from 'bun:test'

import {
  CARD_DOCUMENTS,
  cardEditor,
  copied,
  disposeCardEditors,
  expectOneStep,
  fillMainSlot,
  firstPage,
  layerNamed,
  putUseInHost,
  reopen,
  selectSlot,
  slotOf,
  wrapItem
} from '#core-tests/helpers/slot-card'

import type { Editor } from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  boundEndpoint,
  connectorEndIds,
  createConnector
} from '@open-pencil/scene-graph/connectors'
import { createSticky, stickySublayers } from '@open-pencil/scene-graph/generated'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

/** Puts a sticky `Note` in `Item`, and joins it by `Link` to a `Dot` beside `Item`. */
function joinNoteToDot({ graph }: Editor): void {
  const item = layerNamed(graph, 'Item')
  const holderId = item.parentId ?? firstPage(graph)
  const note = createSticky(graph, item.id, { text: 'Hello' })
  const dot = graph.createNode('RECTANGLE', holderId, { x: 400, width: 10, height: 10 })
  const link = createConnector(graph, holderId, {
    start: boundEndpoint(note.id),
    end: boundEndpoint(dot.id)
  })
  graph.updateNode(note.id, { name: 'Note' })
  graph.updateNode(dot.id, { name: 'Dot' })
  graph.updateNode(link.id, { name: 'Link' })
}

function expectJoined(graph: SceneGraph, rootId: string): void {
  const note = layerNamed(graph, 'Note', rootId)
  expect(layerNamed(graph, 'Item', rootId).type).toBe('INSTANCE')
  expect(connectorEndIds(graph, layerNamed(graph, 'Link', rootId))).toEqual([
    note.id,
    layerNamed(graph, 'Dot', rootId).id
  ])
  expect(stickySublayers(graph, note)?.body.text).toBe('Hello')
}

/** A file holds no end on a layer inside an instance, so that one is saved as a free end. */
async function expectKeptInFile(graph: SceneGraph): Promise<void> {
  const opened = await reopen(graph)
  const slotId = slotOf(opened).id
  const note = layerNamed(opened, 'Note', slotId)
  const [start, end] = connectorEndIds(opened, layerNamed(opened, 'Link', slotId))
  expect(stickySublayers(opened, note)?.body.text).toBe('Hello')
  expect(start).toBeNull()
  expect(end).toBe(layerNamed(opened, 'Dot', slotId).id)
}

describe.each(CARD_DOCUMENTS)('a connector to a layer of a component, %s document', (kind) => {
  test('pasted into a slot in a frame joins the instance pasted for the component', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    wrapItem(editor)
    joinNoteToDot(editor)
    const snapshot = await copied(editor, 'Wrap')
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot)
    expectJoined(graph, slotOf(graph).id)
    editor.flushComponentSync()
    expectJoined(graph, slotOf(graph).id)
    await expectKeptInFile(graph)
  })

  test('pasted into a slot beside the component joins its instance', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    joinNoteToDot(editor)
    editor.select(['Link', 'Item', 'Dot'].map((name) => layerNamed(graph, name).id))
    const { snapshot } = await editor.prepareCopy()
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot ?? expect.unreachable())
    expectJoined(graph, slotOf(graph).id)
    await expectKeptInFile(graph)
  })

  test('pasted into a slot with an instance of the component joins the two', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    const wrap = wrapItem(editor)
    const item = layerNamed(graph, 'Item')
    const use = expectDefined(graph.createInstance(item.id, wrap.id, { name: 'Item use' }))
    const link = createConnector(graph, wrap.id, {
      start: boundEndpoint(item.id),
      end: boundEndpoint(use.id)
    })
    graph.updateNode(link.id, { name: 'Link' })
    const snapshot = await copied(editor, 'Wrap')
    selectSlot(editor)
    await expectOneStep(editor, () => editor.pasteSnapshot(snapshot))

    for (const document of [graph, await reopen(graph)]) {
      const slotId = slotOf(document).id
      const shown = layerNamed(document, 'Item', slotId)
      const shownUse = layerNamed(document, 'Item use', slotId)
      expect(shown.type).toBe('INSTANCE')
      expect(shownUse.componentId).toBe(shown.componentId)
      expect(document.getNode(shown.componentId ?? '')?.type).toBe('COMPONENT')
      expect(connectorEndIds(document, layerNamed(document, 'Link', slotId))).toEqual([
        shown.id,
        shownUse.id
      ])
    }
  })

  async function shownInSlot() {
    const editor = await cardEditor(kind)
    fillMainSlot(editor)
    joinNoteToDot(editor)
    editor.graph.syncInstances(layerNamed(editor.graph, 'Card').id)
    editor.flushComponentSync()
    const { graph } = editor
    editor.select([layerNamed(graph, 'Wrap', slotOf(graph).id).id])
    return { editor, graph }
  }

  test('copied from a slot that shows both joins the instance pasted for the copy', async () => {
    const { editor, graph } = await shownInSlot()
    const { snapshot } = await editor.prepareCopy()
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot ?? expect.unreachable())
    const [pastedId] = editor.state.selectedIds
    expectJoined(graph, pastedId)
  })

  test('copied from the slot of a scaled instance keeps the point it is pinned to', async () => {
    const { editor, graph } = await shownInSlot()
    const start = {
      nodeId: layerNamed(graph, 'Note').id,
      magnet: 'NONE',
      position: { x: 8, y: 6 }
    } as const
    graph.updateNode(layerNamed(graph, 'Link').id, { connectorStart: start })
    graph.syncInstances(layerNamed(graph, 'Card').id)
    rescaleNodeTree(graph, layerNamed(graph, 'Use').id, 2)
    editor.select([layerNamed(graph, 'Wrap', slotOf(graph).id).id])
    const { snapshot } = await editor.prepareCopy()
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot ?? expect.unreachable())
    const [pastedId] = editor.state.selectedIds
    expect(layerNamed(graph, 'Note', pastedId).componentScale).toBe(2)
    const link = layerNamed(graph, 'Link', pastedId)
    expect(link.connectorStart?.position).toEqual({ x: 16, y: 12 })
  })

  test('stays joined in a slot once an edit makes the copy an instance', async () => {
    const { editor, graph } = await shownInSlot()
    editor.select([layerNamed(graph, 'Default', slotOf(graph).id).id])
    editor.deleteSelected()
    expectJoined(graph, slotOf(graph).id)
  })

  test('stays joined once the instance is detached inside another', async () => {
    const { editor, graph } = await shownInSlot()
    putUseInHost(editor)
    editor.select([layerNamed(graph, 'Use').id])
    editor.detachInstance()
    expectJoined(graph, slotOf(graph, 'Host use').id)
  })
})
