import { afterEach, describe, expect, test } from 'bun:test'

import {
  CARD_DOCUMENTS,
  cardEditor,
  disposeCardEditors,
  expectOneStep,
  fillMainSlot,
  firstPage,
  labelItem,
  layerNamed,
  layersIn,
  openEditor,
  outline,
  pageLayers,
  putSetInMainSlot,
  putUseInHost,
  reopen,
  selectSlot,
  slotOf
} from '#core-tests/helpers/slot-card'
import { pick } from 'es-toolkit/object'

import type { Editor } from '@open-pencil/core'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { slotScope } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

const SIZE = ['width', 'height', 'cornerRadius', 'componentScale'] as const

/** The bindings of the layer of that name in `Use` or `Host use`. */
const bindings = (graph: SceneGraph, name: string, root: string) =>
  layerNamed(graph, name, layerNamed(graph, root).id).componentPropertyReferences

describe.each(CARD_DOCUMENTS)(
  'pasting the copy of a component a slot shows, %s document',
  (kind) => {
    async function copiedFromSlot() {
      const editor = await cardEditor(kind)
      fillMainSlot(editor)
      const { graph } = editor
      editor.select([layerNamed(graph, 'Item', slotOf(graph).id).id])
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
      return { editor, graph, snapshot }
    }

    test('pastes an instance of the main component, again once the slot is edited', async () => {
      const { editor, graph, snapshot } = await copiedFromSlot()
      const main = layerNamed(graph, 'Item', slotOf(graph, 'Card').id)
      const pasteInSlot = async () => {
        selectSlot(editor)
        await editor.pasteSnapshot(snapshot)
        const [pastedId] = editor.state.selectedIds
        expect(graph.getNode(pastedId)?.componentId).toBe(main.id)
      }
      await expectOneStep(editor, pasteInSlot)
      await expectOneStep(editor, pasteInSlot)
      const shown = [
        'RECTANGLE Default',
        'FRAME Wrap',
        'INSTANCE Item',
        'INSTANCE Item',
        'INSTANCE Item'
      ]
      expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
      expect(pageLayers(graph)).toEqual(['COMPONENT Card', 'INSTANCE Use'])
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
    })

    async function overriddenCopy() {
      const editor = await cardEditor(kind)
      labelItem(editor)
      fillMainSlot(editor)
      const { graph } = editor
      const inUse = (name: string) => layerNamed(graph, name, layerNamed(graph, 'Use').id)
      editor.updateNodeWithUndo(inUse('Label').id, { text: 'Own' })
      editor.updateNodeWithUndo(inUse('Item').id, { opacity: 0.25 })
      editor.flushComponentSync()
      const main = layerNamed(graph, 'Item', slotOf(graph, 'Card').id)
      return { editor, graph, inUse, main }
    }

    const look = (graph: SceneGraph, node: SceneNode | undefined) =>
      node && [node.type, node.opacity, graph.getChildren(node.id).map((child) => child.text)]

    /** What each `Item` in the slot of `Use` looks like, in order. */
    const looks = (graph: SceneGraph) =>
      graph
        .flattenTree(slotOf(graph).id)
        .filter(({ node }) => node.name === 'Item')
        .map(({ node }) => look(graph, node))

    const OWN: ReturnType<typeof look> = ['INSTANCE', 0.25, ['Own']]

    test.each(['Item', 'Wrap'])(
      'copied as %s it keeps what the instance changed in it',
      async (name) => {
        const { editor, graph, inUse, main } = await overriddenCopy()
        const slotId = slotOf(graph).id
        editor.select([inUse(name).id])
        const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
        await expectOneStep(editor, async () => {
          selectSlot(editor)
          await editor.pasteSnapshot(snapshot)
        })
        expect(looks(graph)).toEqual([OWN, OWN])

        graph.updateNode(main.id, { cornerRadius: 3 })
        graph.syncInstances(main.id)
        expect(looks(graph)).toEqual([OWN, OWN])
        expect(graph.getChildren(slotId).at(-1)).not.toHaveProperty('children')
        const opened = await reopen(graph)
        expect(looks(opened)).toEqual([OWN, OWN])
      }
    )

    test('copied with a layer of its main component it keeps what the instance changed in it', async () => {
      const { editor, graph, inUse, main } = await overriddenCopy()
      editor.select([inUse('Item').id, layerNamed(graph, 'Label', main.id).id])
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
      editor.clearSelection()
      await editor.pasteSnapshot(snapshot, { x: 900, y: 900 })
      const [pastedId] = editor.state.selectedIds
      expect(look(graph, graph.getNode(pastedId))).toEqual(OWN)
      graph.syncInstances(main.id)
      expect(look(graph, graph.getNode(pastedId))).toEqual(OWN)
    })

    test('copied with the component an instance in it is swapped to it keeps the text there', async () => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      const page = firstPage(graph)
      const badge = graph.createNode('COMPONENT', page, { name: 'Badge', y: 900 })
      const board = graph.createNode('FRAME', page, { name: 'Board', y: 1200 })
      const other = graph.createNode('COMPONENT', board.id, { name: 'Other' })
      graph.createNode('TEXT', other.id, { name: 'Label', text: 'Hi' })
      graph.createInstance(badge.id, layerNamed(graph, 'Item').id, { name: 'Badge use' })
      fillMainSlot(editor)
      const inUse = (name: string) => layerNamed(graph, name, layerNamed(graph, 'Use').id)
      graph.swapInstanceComponent(inUse('Badge use').id, other.id, { keepName: true })
      editor.updateNodeWithUndo(inUse('Label').id, { text: 'Own' })
      editor.select([inUse('Item').id, board.id])
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
      editor.clearSelection()
      await editor.pasteSnapshot(snapshot, { x: 900, y: 900 })
      const pasted = [...editor.state.selectedIds].map((id) => expectDefined(graph.getNode(id)))
      const [item, pastedBoard] = ['Item', 'Board'].map((name) =>
        expectDefined(pasted.find((node) => node.name === name))
      )
      const pastedOther = layerNamed(graph, 'Other', pastedBoard.id)
      expect(pastedOther.id).not.toBe(other.id)
      const expectSwapped = () => {
        expect(layerNamed(graph, 'Badge use', item.id).componentId).toBe(pastedOther.id)
        expect(layerNamed(graph, 'Label', item.id).text).toBe('Own')
      }
      expectSwapped()
      graph.syncInstances(pastedOther.id)
      expectSwapped()
    })

    test('duplicated or pasted from a rescaled instance it keeps its size', async () => {
      const { editor, graph, inUse, main } = await overriddenCopy()
      graph.updateNode(main.id, { cornerRadius: 3 })
      graph.syncInstances(main.id)
      rescaleNodeTree(graph, layerNamed(graph, 'Use').id, 2)
      const shown = inUse('Item')
      const clone = expectDefined(editor.duplicateNode(shown, firstPage(graph), { x: 0, y: 900 }))
      editor.select([shown.id])
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
      editor.clearSelection()
      await editor.pasteSnapshot(snapshot, { x: 900, y: 900 })
      const [pastedId] = editor.state.selectedIds
      const size = (id: string) => pick(expectDefined(graph.getNode(id)), SIZE)
      const scaled = { width: 40, height: 40, cornerRadius: 6, componentScale: 2 }
      const expectScaled = () => {
        expect([clone.id, pastedId].map(size)).toEqual([scaled, scaled])
      }
      expectScaled()
      graph.syncInstances(main.id)
      expectScaled()
    })

    test('cut and pasted on the page it keeps it too', async () => {
      const { editor, graph, inUse, main } = await overriddenCopy()
      editor.select([inUse('Item').id])
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
      editor.deleteSelected()
      editor.clearSelection()
      await editor.pasteSnapshot(snapshot, { x: 900, y: 900 })
      const [pastedId] = editor.state.selectedIds
      expect(graph.getNode(pastedId)?.componentId).toBe(main.id)
      expect(look(graph, graph.getNode(pastedId))).toEqual(OWN)
      const opened = await reopen(graph)
      expect(look(opened, opened.getChildren(firstPage(opened)).at(-1))).toEqual(OWN)
    })

    test('duplicated for a drag it is an instance of the main component', async () => {
      const { editor, graph, inUse, main } = await overriddenCopy()
      const copy = inUse('Item')
      const clone = expectDefined(
        editor.duplicateNode(copy, firstPage(graph), { x: 900, y: 0 }),
        'clone'
      )
      expect([clone.componentId, clone.x]).toEqual([main.id, 900])
      expect(look(graph, clone)).toEqual(OWN)
      const opened = await reopen(graph)
      expect(look(opened, opened.getChildren(firstPage(opened)).at(-1))).toEqual(OWN)
    })

    test('pasted on the page it keeps its component in the file', async () => {
      const { editor, graph, snapshot } = await copiedFromSlot()
      editor.clearSelection()
      await editor.pasteSnapshot(snapshot, { x: 900, y: 900 })
      const opened = await reopen(graph)
      const pasted = opened.getChildren(firstPage(opened)).at(-1)
      expect(pasted?.type).toBe('INSTANCE')
      expect(opened.getNode(pasted?.componentId ?? '')?.name).toBe('Item')
    })

    test('pasted into that component it lands beside it', async () => {
      const { editor, graph, snapshot } = await copiedFromSlot()
      const main = layerNamed(graph, 'Item', slotOf(graph, 'Card').id)
      editor.select([main.id])
      await editor.pasteSnapshot(snapshot)
      const [pastedId] = editor.state.selectedIds
      expect(pastedId).not.toBe(main.id)
      expect(graph.getNode(pastedId)).toMatchObject({
        type: 'INSTANCE',
        componentId: main.id,
        parentId: main.parentId
      })
      expect(main.childIds).toEqual([])
      await reopen(graph)
    })
  }
)

describe.each(CARD_DOCUMENTS)(
  'detaching an instance in the slot of another, %s document',
  (kind) => {
    async function nested() {
      const editor = await cardEditor(kind)
      labelItem(editor)
      fillMainSlot(editor)
      putUseInHost(editor)
      const { graph } = editor
      editor.select([layerNamed(graph, 'Use').id])
      return { editor, graph }
    }

    test('leaves instances where the instance showed components', async () => {
      const { editor, graph } = await nested()
      await expectOneStep(editor, () => editor.detachInstance())
      const shown = [
        'FRAME Use',
        'FRAME Body',
        'RECTANGLE Default',
        'FRAME Wrap',
        'INSTANCE Item',
        'TEXT Label'
      ]
      expect(layersIn(graph, slotOf(graph, 'Host use').id)).toEqual(shown)
      expect(bindings(graph, 'Body', 'Host use')).toEqual([])
      const main = layerNamed(graph, 'Item', slotOf(graph, 'Card').id)
      const shownItem = layerNamed(graph, 'Item', slotOf(graph, 'Host use').id)
      expect(shownItem.componentId).toBe(main.id)
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened, 'Host use').id)).toEqual(shown)
    })

    test('leaves a frame with instances of the variants where it showed a set', async () => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      putSetInMainSlot(editor)
      putUseInHost(editor)
      editor.select([layerNamed(graph, 'Use').id])
      await expectOneStep(editor, () => editor.detachInstance())
      const shown = ['FRAME Set', 'INSTANCE State=On', 'INSTANCE State=Off']
      expect(layersIn(graph, slotOf(graph, 'Host use').id).slice(-3)).toEqual(shown)
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened, 'Host use').id).slice(-3)).toEqual(shown)
    })

    test('leaves that frame in a file that was saved with the set', async () => {
      const editor = await cardEditor(kind)
      putSetInMainSlot(editor)
      putUseInHost(editor)
      const saved = openEditor(await reopen(editor.graph))
      saved.select([layerNamed(saved.graph, 'Use').id])
      saved.detachInstance()
      const opened = await reopen(saved.graph)
      const shown = ['FRAME Set', 'INSTANCE State=On', 'INSTANCE State=Off']
      expect(layersIn(opened, slotOf(opened, 'Host use').id).slice(-3)).toEqual(shown)
    })

    test('reaches an instance inside a component it shows', async () => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      const dot = graph.createNode('COMPONENT', firstPage(graph), { name: 'Dot', y: 700 })
      graph.createInstance(dot.id, layerNamed(graph, 'Item').id, { name: 'Dot use' })
      fillMainSlot(editor)
      putUseInHost(editor)
      editor.select([layerNamed(graph, 'Dot use', layerNamed(graph, 'Use').id).id])
      await expectOneStep(editor, () => editor.detachInstance())
      const shown = [
        'FRAME Use',
        'FRAME Body',
        'RECTANGLE Default',
        'FRAME Wrap',
        'FRAME Item',
        'FRAME Dot use'
      ]
      expect(layersIn(graph, slotOf(graph, 'Host use').id)).toEqual(shown)
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened, 'Host use').id)).toEqual(shown)
    })

    test.each<[string, (editor: Editor, id: string) => void]>([
      [
        'moving a layer out of',
        (editor, id) => editor.reorderChildWithUndo(id, firstPage(editor.graph), 0)
      ],
      [
        'deleting a layer of',
        (editor, id) => {
          editor.select([id])
          editor.deleteSelected()
        }
      ]
    ])('%s the detached frame saves a file that opens', async (_, edit) => {
      const { editor, graph } = await nested()
      editor.detachInstance()
      const item = layerNamed(graph, 'Item', layerNamed(graph, 'Host use').id)
      await expectOneStep(editor, () => edit(editor, item.id))
      expect(layerNamed(graph, 'Host use').componentPropertyAssignments).not.toHaveProperty([
        'card:body'
      ])
      const opened = await reopen(graph)
      expect(outline(opened)).toEqual(outline(graph))
    })
  }
)

test('a component on the page keeps its own bindings when its instance is detached', async () => {
  const editor = await cardEditor()
  labelItem(editor)
  fillMainSlot(editor)
  const { graph } = editor
  editor.select([layerNamed(graph, 'Use').id])
  editor.detachInstance()
  expect(layerNamed(graph, 'Item', layerNamed(graph, 'Use').id).type).toBe('COMPONENT')
  expect(bindings(graph, 'Label', 'Use')).toHaveLength(1)
  expect(bindings(graph, 'Body', 'Use')).toEqual([])
})

describe.each(CARD_DOCUMENTS)('a shown copy of a component an edit claims, %s document', (kind) => {
  async function labelled() {
    const editor = await cardEditor(kind)
    labelItem(editor)
    fillMainSlot(editor)
    const { graph } = editor
    const claim = () => {
      editor.undo.runBatch('Draw', () => {
        editor.createShape('RECTANGLE', 0, 0, 10, 10, slotOf(graph).id, 'Drawn')
      })
    }
    return { editor, graph, claim }
  }

  const label = (graph: SceneGraph) => layerNamed(graph, 'Label', layerNamed(graph, 'Use').id)

  test('keeps what the instance changed in it and follows the rest', async () => {
    const { editor, graph, claim } = await labelled()
    const shownItem = () => layerNamed(graph, 'Item', slotOf(graph).id)
    editor.updateNodeWithUndo(label(graph).id, { text: 'Own' })
    editor.updateNodeWithUndo(shownItem().id, { opacity: 0.25 })
    await expectOneStep(editor, claim)
    expect([label(graph).text, shownItem().opacity]).toEqual(['Own', 0.25])

    const main = layerNamed(graph, 'Label', layerNamed(graph, 'Card').id)
    graph.updateNode(main.id, { text: 'New', opacity: 0.5 })
    graph.syncInstances(main.parentId ?? '')
    expect([label(graph).text, label(graph).opacity]).toEqual(['Own', 0.5])
    expect(shownItem().opacity).toBe(0.25)
    const opened = await reopen(graph)
    expect(layerNamed(opened, 'Item', slotOf(opened).id).opacity).toBe(0.25)
    expect([label(opened).text, label(opened).opacity]).toEqual(['Own', 0.5])
  })

  test('keeps what a component around the instance changed in it', async () => {
    const editor = await cardEditor(kind, 1)
    labelItem(editor)
    fillMainSlot(editor)
    const { graph } = editor
    const inOuter = (name: string) => layerNamed(graph, name, layerNamed(graph, 'Outer 1').id)
    editor.updateNodeWithUndo(inOuter('Label').id, { text: 'Outer' })
    editor.updateNodeWithUndo(inOuter('Item').id, { opacity: 0.25 })
    editor.flushComponentSync()
    await expectOneStep(editor, () => {
      editor.undo.runBatch('Draw', () => {
        editor.createShape('RECTANGLE', 0, 0, 10, 10, slotOf(graph).id, 'Drawn')
      })
    })
    graph.syncInstances(layerNamed(graph, 'Item').id)
    expect(label(graph).text).toBe('Outer')
    expect(layerNamed(graph, 'Item', slotOf(graph).id).opacity).toBe(0.25)
  })

  test('becomes a frame without its bindings when the component is gone', async () => {
    const { editor, graph, claim } = await labelled()
    graph.deleteNode(layerNamed(graph, 'Item', layerNamed(graph, 'Card').id).id)
    await expectOneStep(editor, claim)
    expect(layersIn(graph, slotOf(graph).id)).toContain('FRAME Item')
    expect(label(graph).componentPropertyReferences).toEqual([])
    const opened = await reopen(graph)
    expect(layersIn(opened, slotOf(opened).id)).toContain('FRAME Item')
    expect(label(opened).componentPropertyReferences).toEqual([])
  })

  test('takes no layers inside it, as an instance does', async () => {
    const { editor, graph } = await labelled()
    const copy = layerNamed(graph, 'Item', slotOf(graph).id)
    const box = graph.createNode('RECTANGLE', firstPage(graph), { name: 'Box' })
    const before = outline(graph)
    editor.reparentNodes([box.id], copy.id)
    expect(outline(graph)).toEqual(before)
    expect(slotScope(graph, copy.id).kind).toBe('locked')
    expect(slotScope(graph, layerNamed(graph, 'Item', slotOf(graph, 'Card').id).id).kind).toBe(
      'free'
    )
  })
})
