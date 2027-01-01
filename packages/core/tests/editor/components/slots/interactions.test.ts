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
  layersIn,
  openEditor,
  putSetInMainSlot,
  putUseInHost,
  reopen,
  selectSlot,
  slotOf,
  wrapItem
} from '#core-tests/helpers/slot-card'

import type { Editor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { detachInstance, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  interactionTargetIds,
  resolvedInteractions,
  type Interaction
} from '@open-pencil/scene-graph/interactions'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

const linkTo = (targetId: string): Interaction[] => [
  {
    id: '7:1',
    trigger: { type: 'ON_CLICK' },
    actions: [{ type: 'LINK', navigation: 'SCROLL_TO', targetId, transition: null }]
  }
]

/** `Item` holds `Note` and `Go`, which goes to it; `Jump` beside `Item` goes to `Note` too. */
function linkItem({ graph }: Editor): void {
  const item = layerNamed(graph, 'Item')
  const holderId = item.parentId ?? firstPage(graph)
  const add = (parentId: string, name: string, targetId?: string) =>
    graph.createNode('RECTANGLE', parentId, {
      name,
      width: 5,
      height: 5,
      interactions: targetId ? linkTo(targetId) : []
    })
  const note = add(item.id, 'Note')
  add(item.id, 'Go', note.id)
  add(holderId, 'Jump', note.id)
  add(holderId, 'Dot')
}

/** Has `Go` in `rootId` go to `targetId` there. */
function claimGo(graph: SceneGraph, rootId: string, targetId: string): void {
  const go = layerNamed(graph, 'Go', rootId)
  graph.updateNode(go.id, { interactions: linkTo(targetId) })
  recordInstanceOverride(graph, go.id, ['interactions'])
}

/** The layer the one of that name under `rootId` goes to. */
function targetOf(graph: SceneGraph, name: string, rootId: string): SceneNode | undefined {
  const [id] = interactionTargetIds(resolvedInteractions(graph, layerNamed(graph, name, rootId)))
  return graph.getNode(id)
}

async function filled(kind: (typeof CARD_DOCUMENTS)[number]) {
  const editor = await cardEditor(kind)
  wrapItem(editor)
  linkItem(editor)
  const { graph } = editor
  editor.reparentNodes([layerNamed(graph, 'Wrap').id], slotOf(graph, 'Card').id)
  editor.flushComponentSync()
  return { editor, graph, slotId: () => slotOf(graph).id }
}

describe.each(CARD_DOCUMENTS)(
  'a prototype link around a component in a slot, %s document',
  (kind) => {
    test('goes to the same layers once the slot is edited', async () => {
      const { editor, graph, slotId } = await filled(kind)
      const expectLinks = () => {
        const note = layerNamed(graph, 'Note', slotId())
        expect(targetOf(graph, 'Go', slotId())).toBe(note)
        expect(targetOf(graph, 'Jump', slotId())).toBe(note)
      }
      expectLinks()
      await expectOneStep(editor, () => {
        editor.select([layerNamed(graph, 'Default', slotId()).id])
        editor.deleteSelected()
      })
      expect(layerNamed(graph, 'Item', slotId()).type).toBe('INSTANCE')
      expectLinks()
      editor.undoAction()
      expect(layerNamed(graph, 'Item', slotId()).type).toBe('COMPONENT')
      expectLinks()
      editor.redoAction()
      editor.flushComponentSync()
      expectLinks()
      const opened = await reopen(graph)
      const openedSlot = slotOf(opened).id
      expect(targetOf(opened, 'Go', openedSlot)).toBe(layerNamed(opened, 'Note', openedSlot))
    })

    test('an instance changes stays changed once the slot is edited', async () => {
      const { editor, graph, slotId } = await filled(kind)
      claimGo(graph, slotId(), layerNamed(graph, 'Dot', slotOf(graph, 'Card').id).id)
      const main = layerNamed(graph, 'Item', slotOf(graph, 'Card').id)
      const expectDot = () =>
        expect(targetOf(graph, 'Go', slotId())).toBe(layerNamed(graph, 'Dot', slotId()))
      expectDot()
      const openedBefore = await reopen(graph)
      const openedSlot = slotOf(openedBefore).id
      expect(targetOf(openedBefore, 'Go', openedSlot)).toBe(
        layerNamed(openedBefore, 'Dot', openedSlot)
      )
      editor.select([layerNamed(graph, 'Default', slotId()).id])
      editor.deleteSelected()
      expectDot()
      graph.syncInstances(main.id)
      expectDot()
      editor.undoAction()
      expectDot()
      editor.redoAction()
      expectDot()
      const opened = await reopen(graph)
      const dotAnEditedSlotSaves = layerNamed(opened, 'Dot', slotOf(opened, 'Card').id)
      expect(targetOf(opened, 'Go', slotOf(opened).id)).toBe(dotAnEditedSlotSaves)
    })

    test('an instance changes on the component itself stays when it is copied out', async () => {
      const { editor, graph, slotId } = await filled(kind)
      const item = layerNamed(graph, 'Item', slotId())
      const dot = layerNamed(graph, 'Dot', slotOf(graph, 'Card').id)
      graph.updateNode(item.id, { interactions: linkTo(dot.id) })
      recordInstanceOverride(graph, item.id, ['interactions'])
      editor.select([item.id])
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot)
      editor.clearSelection()
      await editor.pasteSnapshot(snapshot, { x: 900, y: 900 })
      const [pasted] = editor.state.selectedIds
      const clone = expectDefined(editor.duplicateNode(item, firstPage(graph), { x: 0, y: 900 }))
      for (const id of [pasted, clone.id]) {
        const shown = () => interactionTargetIds(graph.getNode(id)?.interactions ?? [])
        expect(shown()).toEqual([layerNamed(graph, 'Dot', slotId()).id])
        graph.syncInstances(expectDefined(clone.componentId))
        expect(shown()).toEqual([layerNamed(graph, 'Dot', slotId()).id])
      }
    })

    test('of a copied component goes to its own layer, and to one pasted with it', async () => {
      const { editor, graph, slotId } = await filled(kind)
      claimGo(graph, slotId(), layerNamed(graph, 'Dot', slotOf(graph, 'Card').id).id)
      const names = ['Item', 'Jump', 'Dot']
      editor.select(names.map((name) => layerNamed(graph, name, slotId()).id))
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot)
      editor.clearSelection()
      await editor.pasteSnapshot(snapshot, { x: 900, y: 900 })
      const pastedIds = [...editor.state.selectedIds]
      const named = (name: string) =>
        expectDefined(pastedIds.map((id) => graph.getNode(id)).find((node) => node?.name === name))
      const target = (node: SceneNode) => interactionTargetIds(resolvedInteractions(graph, node))
      const expectPasted = () => {
        const itemId = named('Item').id
        expect(target(layerNamed(graph, 'Go', itemId))).toEqual([named('Dot').id])
        expect(target(named('Jump'))).toEqual([layerNamed(graph, 'Note', itemId).id])
      }
      expectPasted()
      graph.syncInstances(expectDefined(named('Item').componentId))
      expectPasted()
      editor.undoAction()
      editor.redoAction()
      expectPasted()
      await reopen(graph)
    })

    test.each(['Mark', 'Item'])(
      'a detached instance had changed to go to %s inside it stays with the component',
      async (targetName) => {
        const source = await cardEditor(kind, 1)
        fillMainSlot(source)
        linkItem(source)
        const main = layerNamed(source.graph, 'Item')
        source.graph.createNode('RECTANGLE', main.id, { name: 'Mark', width: 5, height: 5 })
        source.graph.syncInstances(layerNamed(source.graph, 'Card').id)
        const target = layerNamed(source.graph, targetName, slotOf(source.graph, 'Card').id)
        claimGo(source.graph, layerNamed(source.graph, 'Outer 1').id, target.id)
        const editor = openEditor(await reopen(source.graph))
        const { graph } = editor
        editor.select([layerNamed(graph, 'Use').id])
        editor.detachInstance()

        const shown = layerNamed(graph, 'Item', slotOf(graph).id)
        const clone = expectDefined(editor.duplicateNode(shown, firstPage(graph), { x: 0, y: 900 }))
        const expectOwn = (itemId: string) => {
          const [targetId] = interactionTargetIds(layerNamed(graph, 'Go', itemId).interactions)
          expect(graph.isWithin(targetId, itemId)).toBe(true)
          expect(graph.getNode(targetId)?.name).toBe(targetName)
        }
        const expectBoth = () => {
          for (const itemId of [clone.id, layerNamed(graph, 'Item', slotOf(graph).id).id]) {
            expectOwn(itemId)
          }
        }
        expectBoth()
        await expectOneStep(editor, () => {
          editor.select([layerNamed(graph, 'Default', slotOf(graph).id).id])
          editor.deleteSelected()
        })
        expect(layerNamed(graph, 'Item', slotOf(graph).id).type).toBe('INSTANCE')
        expectBoth()
        graph.syncInstances(expectDefined(clone.componentId))
        expectBoth()
        editor.undoAction()
        expectBoth()
      }
    )

    test('another instance changes to go into a slot follows the first edit of the slot', async () => {
      const { editor, graph, slotId } = await filled(kind)
      const page = firstPage(graph)
      const button = graph.createNode('COMPONENT', page, { name: 'Button', y: 900 })
      graph.createNode('RECTANGLE', button.id, { name: 'Go' })
      const use = expectDefined(graph.createInstance(button.id, page, { name: 'Button use' }))
      claimGo(graph, use.id, layerNamed(graph, 'Note', slotId()).id)
      const expectNote = () => {
        expect(targetOf(graph, 'Go', use.id)).toBe(layerNamed(graph, 'Note', slotId()))
        graph.syncInstances(button.id)
        expect(targetOf(graph, 'Go', use.id)).toBe(layerNamed(graph, 'Note', slotId()))
      }
      expectNote()
      await expectOneStep(editor, () => {
        editor.select([layerNamed(graph, 'Default', slotId()).id])
        editor.deleteSelected()
      })
      expectNote()
      editor.undoAction()
      expectNote()
      editor.redoAction()
      expectNote()
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened).id)).toEqual(layersIn(graph, slotId()))
    })

    test('pasted into a slot in a frame goes to the instance pasted for the component', async () => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      wrapItem(editor)
      linkItem(editor)
      const snapshot = await copied(editor, 'Wrap')
      selectSlot(editor)
      await expectOneStep(editor, () => editor.pasteSnapshot(snapshot))
      const slotId = slotOf(graph).id
      expect(targetOf(graph, 'Jump', slotId)).toBe(layerNamed(graph, 'Note', slotId))
      expect(targetOf(graph, 'Go', slotId)).toBe(layerNamed(graph, 'Note', slotId))
      await reopen(graph)
    })

    test('copied out of a slot goes to the layer it meant when pasting back edits the slot', async () => {
      const { editor, graph, slotId } = await filled(kind)
      editor.select([layerNamed(graph, 'Jump', slotId()).id])
      const snapshot = expectDefined((await editor.prepareCopy()).snapshot)
      selectSlot(editor)
      await editor.pasteSnapshot(snapshot)
      const [pasted] = editor.state.selectedIds
      const interactions = graph.getNode(pasted)?.interactions ?? []
      expect(interactionTargetIds(interactions)).toEqual([layerNamed(graph, 'Note', slotId()).id])
    })

    test('of an instance in another slot goes to its own layer once it is detached', async () => {
      const { editor, graph } = await filled(kind)
      const note = layerNamed(graph, 'Note', slotOf(graph, 'Card').id)
      graph.updateNode(layerNamed(graph, 'Card').id, { interactions: linkTo(note.id) })
      graph.syncInstances(layerNamed(graph, 'Card').id)
      putUseInHost(editor)
      const use = layerNamed(graph, 'Use')
      const expectOwn = () => {
        expect(interactionTargetIds(use.interactions)).toEqual([
          layerNamed(graph, 'Note', use.id).id
        ])
        expect(targetOf(graph, 'Jump', use.id)).toBe(layerNamed(graph, 'Note', use.id))
        expect(targetOf(graph, 'Go', use.id)).toBe(layerNamed(graph, 'Note', use.id))
      }
      detachInstance(graph, use.id)
      expect(use.type).toBe('FRAME')
      expectOwn()
      graph.syncInstances(layerNamed(graph, 'Item').id)
      expectOwn()
      await reopen(graph)
    })
  }
)

test('the clone a script makes of a component and its instance in a slot keeps its links', async () => {
  const editor = await cardEditor()
  const { graph } = editor
  const slot = slotOf(graph)
  const wrap = wrapItem(editor)
  linkItem(editor)
  const item = layerNamed(graph, 'Item')
  const use = expectDefined(graph.createInstance(item.id, wrap.id, { name: 'Item use' }))
  claimGo(graph, use.id, layerNamed(graph, 'Dot', wrap.id).id)
  graph.reparentNode(wrap.id, slot.id)
  const clone = new FigmaAPI(graph).getNodeById(wrap.id)?.clone()
  const cloneId = expectDefined(clone?.id)
  const cloneUse = layerNamed(graph, 'Item use', cloneId)
  expect(cloneUse.componentId).toBe(item.id)
  graph.syncInstances(item.id)
  expect(targetOf(graph, 'Go', cloneUse.id)).toBe(layerNamed(graph, 'Dot', cloneId))
  expect(targetOf(graph, 'Jump', cloneId)).toBe(layerNamed(graph, 'Note', cloneId))
})

describe.each(CARD_DOCUMENTS)('a variant shown in a slot, %s document', (kind) => {
  async function claimedSet(depth: number) {
    const editor = await cardEditor(kind, depth)
    const { graph } = editor
    putSetInMainSlot(editor)
    const on = layerNamed(graph, 'State=On')
    const off = layerNamed(graph, 'State=Off')
    graph.updateNode(on.id, { interactions: linkTo(off.id) })
    graph.updateNode(off.id, { interactions: linkTo(on.id) })
    graph.syncInstances(layerNamed(graph, 'Card').id)
    editor.flushComponentSync()
    const claim = graph.createNode('RECTANGLE', firstPage(graph), { name: 'Claim' })
    editor.reparentNodes([claim.id], slotOf(graph).id)
    const shown = layerNamed(graph, 'State=On', slotOf(graph).id)
    expect(shown).toMatchObject({ type: 'INSTANCE', componentId: on.id })
    return { editor, graph, on, off, shownId: shown.id }
  }

  test.each([0, 1])('takes the links of the variant it switches to, %d deep', async (depth) => {
    const { editor, graph, on, off, shownId } = await claimedSet(depth)
    const links = () => interactionTargetIds(graph.getNode(shownId)?.interactions ?? [])
    graph.swapInstanceComponent(shownId, off.id, { keepName: true })
    expect(links()).toEqual([on.id])
    graph.syncInstances(layerNamed(graph, 'Card').id)
    editor.flushComponentSync()
    expect(links()).toEqual([on.id])
    const opened = await reopen(graph)
    const shown = layerNamed(opened, 'State=On', slotOf(opened).id)
    expect(shown.componentId).toBe(layerNamed(opened, 'State=Off').id)
    expect(interactionTargetIds(shown.interactions)).toEqual([layerNamed(opened, 'State=On').id])
    graph.swapInstanceComponent(shownId, on.id, { keepName: true })
    expect(links()).toEqual([off.id])
  })
})
