import { afterEach, describe, expect, test } from 'bun:test'

import {
  CARD_DOCUMENTS,
  type CardDocument,
  cardEditor,
  disposeCardEditors,
  expectOneStep,
  fillMainSlot,
  layerNamed,
  layersIn,
  putPanelInItem,
  putSubInPanel,
  slotOf
} from '#core-tests/helpers/slot-card'

import type { Editor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

const inUse = (graph: SceneGraph, name: string) =>
  layerNamed(graph, name, layerNamed(graph, 'Use').id)

/** `Use` shows `Item`, whose `Panel use` has a slot of its own holding `Base`. */
async function nestedSlots(kind: CardDocument) {
  const editor = await cardEditor(kind)
  putPanelInItem(editor)
  fillMainSlot(editor)
  const { graph } = editor
  const ids = {
    outer: slotOf(graph).id,
    inner: inUse(graph, 'Panel slot').id,
    base: inUse(graph, 'Base').id,
    plain: inUse(graph, 'Default').id
  }
  return { editor, graph, ids }
}

type Ids = Awaited<ReturnType<typeof nestedSlots>>['ids']

const SHOWN = ['FRAME Wrap', 'INSTANCE Item', 'INSTANCE Panel use', 'FRAME Panel slot']

const moves: Array<[string, (editor: Editor, id: string, parentId: string) => void]> = [
  [
    'reparentNodes',
    (editor, id, parentId) => {
      editor.undo.runBatch('Move', () => {
        editor.recordEdit({ label: 'Move' }, () => editor.reparentNodes([id], parentId))
      })
    }
  ],
  ['reorderChildWithUndo', (editor, id, parentId) => editor.reorderChildWithUndo(id, parentId, 0)],
  [
    'reorderInAutoLayout',
    (editor, id, parentId) => {
      editor.graph.updateNode(parentId, { layoutMode: 'VERTICAL' })
      editor.reorderInAutoLayout(id, parentId, 0)
    }
  ]
]

// Claiming the outer slot turns the shown component into an instance, whose layers take new ids.
describe.each(CARD_DOCUMENTS)('editing a slot inside a component a slot shows, %s', (kind) => {
  test.each(moves)('%s takes its layer into the slot around it', async (_, move) => {
    const { editor, graph, ids } = await nestedSlots(kind)
    await expectOneStep(editor, () => move(editor, ids.base, ids.outer))
    const layers = layersIn(graph, ids.outer)
    expect(layers.toSorted()).toEqual([...SHOWN, 'RECTANGLE Base', 'RECTANGLE Default'].toSorted())
    expect(inUse(graph, 'Base').parentId).toBe(ids.outer)
  })

  test.each(moves)('%s takes a layer around it in', async (_, move) => {
    const { editor, graph, ids } = await nestedSlots(kind)
    await expectOneStep(editor, () => move(editor, ids.plain, ids.inner))
    expect(inUse(graph, 'Default').parentId).toBe(inUse(graph, 'Panel slot').id)
    expect(layersIn(graph, ids.outer).slice(0, 4)).toEqual(SHOWN)
  })

  const both: Array<[string, (editor: Editor, ids: Ids) => void, string[]]> = [
    ['delete', (editor) => editor.deleteSelected(), SHOWN],
    [
      'group',
      (editor) => editor.groupSelected(),
      ['GROUP Group 1', 'RECTANGLE Default', ...SHOWN, 'GROUP Group 1', 'RECTANGLE Base']
    ],
    [
      'duplicate',
      (editor) => editor.duplicateSelected(),
      ['RECTANGLE Default', 'RECTANGLE Default', ...SHOWN, 'RECTANGLE Base', 'RECTANGLE Base']
    ]
  ]

  test.each(both)('%s reaches the layers selected in both', async (_, edit, shown) => {
    const { editor, graph, ids } = await nestedSlots(kind)
    await expectOneStep(editor, () => {
      editor.select([ids.plain, ids.base])
      edit(editor, ids)
    })
    expect(layersIn(graph, ids.outer)).toEqual(shown)
    const groups = graph.flattenTree(ids.outer).filter(({ node }) => node.type === 'GROUP')
    expect(groups.map(({ node }) => node.childIds.length)).toEqual(groups.map(() => 1))
  })

  test('ungroup takes the groups in both apart and selects their layers', async () => {
    const { editor, graph, ids } = await nestedSlots(kind)
    for (const [parentId, name] of [
      [slotOf(graph, 'Card').id, 'Outer'],
      [layerNamed(graph, 'Panel slot', layerNamed(graph, 'Panel').id).id, 'Inner']
    ]) {
      const group = graph.createNode('GROUP', parentId, { name: `${name} group` })
      graph.createNode('RECTANGLE', group.id, { name: `${name} box`, width: 5, height: 5 })
    }
    graph.syncInstances(layerNamed(graph, 'Panel').id)
    graph.syncInstances(layerNamed(graph, 'Card').id)
    await expectOneStep(editor, () => {
      editor.select([inUse(graph, 'Outer group').id, inUse(graph, 'Inner group').id, ids.base])
      editor.ungroupSelected()
    })
    expect(layersIn(graph, ids.outer).filter((name) => name.startsWith('GROUP'))).toEqual([])
    const selected = new Set([...editor.state.selectedIds].map((id) => graph.getNode(id)?.name))
    expect(selected).toEqual(new Set(['Base', 'Inner box', 'Outer box']))
  })

  test('an isometric face turns the layers selected in both', async () => {
    const { editor, graph, ids } = await nestedSlots(kind)
    editor.setIsometricFace([ids.plain, ids.base], 'left')
    const skews = () => ['Default', 'Base'].map((name) => inUse(graph, name).skew !== 0)
    expect(skews()).toEqual([true, true])
    editor.undoAction()
    expect(skews()).toEqual([false, false])
  })

  test('the selection follows its layer when another edit claims the slot', async () => {
    const { editor, graph, ids } = await nestedSlots(kind)
    editor.select([ids.base])
    const selected = () => [...editor.state.selectedIds].map((id) => graph.getNode(id)?.name)
    editor.reorderChildWithUndo(ids.plain, ids.outer, 1)
    expect(selected()).toEqual(['Base'])
    editor.undoAction()
    expect(selected()).toEqual(['Base'])
    editor.redoAction()
    expect(selected()).toEqual(['Base'])
  })

  test.each([0, 1])(
    'a component in the inner slot becomes an instance of it after an edit of the outer one, depth %i',
    async (depth) => {
      const editor = await cardEditor(kind, depth)
      putPanelInItem(editor)
      const sub = putSubInPanel(editor)
      fillMainSlot(editor)
      const { graph } = editor
      const draw = (slotId: string) => {
        editor.undo.runBatch('Draw', () => {
          editor.createShape('RECTANGLE', 0, 0, 10, 10, slotId, 'Drawn')
        })
      }
      draw(slotOf(graph).id)
      editor.updateNodeWithUndo(inUse(graph, 'Dot').id, { opacity: 0.25 })
      await expectOneStep(editor, () => draw(inUse(graph, 'Panel slot').id))
      expect(inUse(graph, 'Sub')).toMatchObject({ type: 'INSTANCE', componentId: sub.id })
      graph.updateNode(sub.id, { cornerRadius: 3 })
      graph.syncInstances(sub.id)
      expect([inUse(graph, 'Sub').cornerRadius, inUse(graph, 'Dot').opacity]).toEqual([3, 0.25])
    }
  )

  test.each<[string, (edit: () => void) => void]>([
    ['goes on without it', () => undefined],
    ['makes it again', (edit) => edit()]
  ])(
    'undo and redo of an edit that catches one that failed and %s select its layer',
    async (...c) => {
      const [, goOn] = c
      const { editor, graph, ids } = await nestedSlots(kind)
      const script = expectDefined(new FigmaAPI(graph).getNodeById(ids.base), 'base')
      editor.select([ids.base])
      const claim = () => editor.addInstanceToSlot(ids.outer, layerNamed(graph, 'Panel').id)
      editor.recordEdit({ label: 'Outer', selection: 'keep' }, () => {
        graph.updateNode(layerNamed(graph, 'Card').id, { opacity: 0.5 })
        const failing = () =>
          editor.recordEdit({ label: 'Inner', selection: 'keep' }, () => {
            claim()
            throw new Error('failed')
          })
        expect(failing).toThrow('failed')
        goOn(claim)
      })
      editor.select([inUse(graph, 'Base').id])
      for (const replay of [editor.undoAction, editor.redoAction]) {
        replay()
        expect([...editor.state.selectedIds]).toEqual([inUse(graph, 'Base').id])
        expect(script.id).toBe(inUse(graph, 'Base').id)
      }
    }
  )
})
