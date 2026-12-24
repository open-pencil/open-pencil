import { afterEach, describe, expect, test } from 'bun:test'

import {
  addComponentSet,
  CARD_DOCUMENTS,
  cardEditor,
  disposeCardEditors,
  copied,
  expectOneStep,
  fillMainSlot,
  firstPage,
  labelItem,
  layerNamed,
  layersIn,
  outline,
  pageLayers,
  reopen,
  selectSlot,
  slotOf,
  wrapItem
} from '#core-tests/helpers/slot-card'

import type { Editor } from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

describe.each(CARD_DOCUMENTS)(
  'moving a main component into the slot of an instance, %s document',
  (kind) => {
    const moves: Array<[string, (editor: Editor, id: string, slotId: string) => void]> = [
      ['reparentNodes', (editor, id, slotId) => void editor.reparentNodes([id], slotId)],
      ['reorderChildWithUndo', (editor, id, slotId) => editor.reorderChildWithUndo(id, slotId, 0)],
      [
        'reorderInAutoLayout',
        (editor, id, slotId) => {
          editor.graph.updateNode(slotId, { layoutMode: 'VERTICAL' })
          editor.reorderInAutoLayout(id, slotId, 0)
        }
      ]
    ]

    test.each(moves)('%s leaves a component, a set, and a frame holding one', async (_, move) => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      const wrap = wrapItem(editor)
      const set = addComponentSet(editor)
      const variantId = set.childIds[0]
      const before = outline(graph)
      for (const id of [layerNamed(graph, 'Item').id, wrap.id, set.id, variantId]) {
        move(editor, id, slotOf(graph).id)
      }
      expect(outline(graph)).toEqual(before)
      expect(layersIn(await reopen(graph), firstPage(graph))).toEqual(before)
    })

    test('a slot of an instance in another component refuses it too', async () => {
      const editor = await cardEditor(kind, 2)
      const { graph } = editor
      const before = outline(graph)
      editor.reparentNodes([layerNamed(graph, 'Item').id], slotOf(graph).id)
      expect(outline(graph)).toEqual(before)
      await reopen(graph)
    })

    test('an ordinary layer and an instance still go in', async () => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      const page = firstPage(graph)
      const box = graph.createNode('RECTANGLE', page, { name: 'Box' })
      const instance = expectDefined(
        graph.createInstance(layerNamed(graph, 'Item').id, page, { name: 'Item use' })
      )
      editor.reparentNodes([box.id], slotOf(graph).id)
      editor.reorderChildWithUndo(instance.id, slotOf(graph).id, 0)
      const shown = ['INSTANCE Item use', 'RECTANGLE Default', 'RECTANGLE Box']
      expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
    })
  }
)

describe.each(CARD_DOCUMENTS)('Create component inside an instance, %s document', (kind) => {
  test('does nothing and is off, for a drawn layer, a frame, and default content', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    const drawn = editor.createShape('RECTANGLE', 0, 0, 10, 10, slotOf(graph).id, 'Drawn')
    const frame = editor.createShape('FRAME', 0, 0, 10, 10, slotOf(graph).id, 'Drawn frame')
    const before = outline(graph)
    for (const id of [drawn, frame, layerNamed(graph, 'Default', slotOf(graph).id).id]) {
      editor.select([id])
      expect(editor.canCreateComponentFromSelection()).toBe(false)
      editor.createComponentFromSelection()
      expect(outline(graph)).toEqual(before)
    }
    const opened = await reopen(graph)
    expect(outline(opened)).toEqual(before)
  })

  test('still works on the instance itself and in a main component', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    editor.select([layerNamed(graph, 'Default', slotOf(graph, 'Card').id).id])
    expect(editor.canCreateComponentFromSelection()).toBe(true)
    editor.select([layerNamed(graph, 'Use').id])
    expect(editor.canCreateComponentFromSelection()).toBe(true)
    editor.createComponentFromSelection()
    expect(pageLayers(graph)).toContain('COMPONENT Use')
  })
})

test('Create component is off without a selection', async () => {
  const editor = await cardEditor()
  editor.clearSelection()
  expect(editor.canCreateComponentFromSelection()).toBe(false)
})

const centre = (graph: SceneGraph, name: string) => {
  const box = getAxisAlignedWorldBounds(layerNamed(graph, name), graph)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const slotCentre = (graph: SceneGraph) => {
  const box = getAxisAlignedWorldBounds(slotOf(graph), graph)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

// Recorded in Figma desktop 126 by cutting or copying each layer and pasting with the slot
// selected: a main component, or a frame holding one, lands on the page right above the instance,
// centred over the slot, and nothing goes into the slot.
describe.each(CARD_DOCUMENTS)('pasting a main component into a slot, %s document', (kind) => {
  /** Puts a layer above the instance, so a paste right above it is not simply on top. */
  function addTopLayer({ graph }: Editor) {
    graph.createNode('RECTANGLE', firstPage(graph), { name: 'Top', x: 900 })
  }

  async function expectAboveInstance(editor: Editor, layer: string, name: string) {
    const { graph } = editor
    const page = ['COMPONENT Card', 'INSTANCE Use', layer, 'RECTANGLE Top']
    expect(pageLayers(graph)).toEqual(page)
    expect(layersIn(graph, slotOf(graph).id)).toEqual(['RECTANGLE Default'])
    expect(centre(graph, name)).toEqual(slotCentre(graph))
    expect([...editor.state.selectedIds]).toEqual([layerNamed(graph, name).id])
    const opened = await reopen(graph)
    expect(pageLayers(opened)).toEqual(page)
    expect(layersIn(opened, slotOf(opened).id)).toEqual(['RECTANGLE Default'])
  }

  test('a cut component lands on the page above the instance', async () => {
    const editor = await cardEditor(kind)
    addTopLayer(editor)
    const snapshot = await copied(editor, 'Item')
    editor.deleteSelected()
    await expectOneStep(editor, async () => {
      selectSlot(editor)
      await editor.pasteSnapshot(snapshot)
      await expectAboveInstance(editor, 'COMPONENT Item', 'Item')
    })
  })

  test('a cut frame holding a component does the same', async () => {
    const editor = await cardEditor(kind)
    wrapItem(editor)
    addTopLayer(editor)
    const snapshot = await copied(editor, 'Wrap')
    editor.deleteSelected()
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot)
    await expectAboveInstance(editor, 'FRAME Wrap', 'Wrap')
    expect(layersIn(editor.graph, layerNamed(editor.graph, 'Wrap').id)).toEqual(['COMPONENT Item'])
  })

  test('a cut component set does the same', async () => {
    const editor = await cardEditor(kind)
    addComponentSet(editor)
    editor.select([layerNamed(editor.graph, 'Item').id])
    editor.deleteSelected()
    addTopLayer(editor)
    const snapshot = await copied(editor, 'Set')
    editor.deleteSelected()
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot)
    await expectAboveInstance(editor, 'COMPONENT_SET Set', 'Set')
  })

  test('a component of another document does the same', async () => {
    const snapshot = structuredClone(await copied(await cardEditor(), 'Item'))
    const editor = await cardEditor(kind)
    editor.select([layerNamed(editor.graph, 'Item').id])
    editor.deleteSelected()
    addTopLayer(editor)
    await expectOneStep(editor, async () => {
      selectSlot(editor)
      await editor.pasteSnapshot(snapshot)
      await expectAboveInstance(editor, 'COMPONENT Item', 'Item')
    })
  })

  test('one from the Figma clipboard does the same', async () => {
    const other = await cardEditor()
    other.select([layerNamed(other.graph, 'Item').id])
    const { html } = await other.prepareCopy()
    const editor = await cardEditor(kind)
    editor.select([layerNamed(editor.graph, 'Item').id])
    editor.deleteSelected()
    addTopLayer(editor)
    await expectOneStep(editor, async () => {
      selectSlot(editor)
      await editor.pasteFromHTML(html)
      await expectAboveInstance(editor, 'COMPONENT Item', 'Item')
    })
  })

  test('two cut components keep their order and place', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    const page = firstPage(graph)
    const second = graph.createNode('COMPONENT', page, { name: 'Second', x: 700, width: 20 })
    addTopLayer(editor)
    editor.select([layerNamed(graph, 'Item').id, second.id])
    const { snapshot } = await editor.prepareCopy()
    editor.deleteSelected()
    selectSlot(editor)
    await editor.pasteSnapshot(expectDefined(snapshot))
    const pasted = ['INSTANCE Use', 'COMPONENT Item', 'COMPONENT Second', 'RECTANGLE Top']
    expect(pageLayers(graph).slice(1)).toEqual(pasted)
    expect(centre(graph, 'Second').x - centre(graph, 'Item').x).toBe(100)
    await reopen(graph)
  })

  test('Paste to replace takes the layer in the slot away and stays out of it', async () => {
    const editor = await cardEditor(kind)
    addTopLayer(editor)
    const snapshot = await copied(editor, 'Item')
    editor.deleteSelected()
    const { graph } = editor
    await expectOneStep(editor, async () => {
      editor.select([layerNamed(graph, 'Default', slotOf(graph).id).id])
      await editor.pasteSnapshot(snapshot, undefined, { replaceSelection: true })
    })
    expect(layersIn(graph, slotOf(graph).id)).toEqual([])
    expect(pageLayers(graph).at(2)).toBe('COMPONENT Item')
    const opened = await reopen(graph)
    expect(layersIn(opened, slotOf(opened).id)).toEqual([])
  })

  test('a copied component goes into the slot as an instance', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    const snapshot = await copied(editor, 'Item')
    const page = pageLayers(graph)
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot)
    expect(pageLayers(graph)).toEqual(page)
    expect(layersIn(graph, slotOf(graph).id)).toEqual(['RECTANGLE Default', 'INSTANCE Item'])
  })

  test('a cut plain layer goes into the slot', async () => {
    const editor = await cardEditor(kind)
    const { graph } = editor
    addTopLayer(editor)
    const snapshot = await copied(editor, 'Top')
    editor.deleteSelected()
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot)
    expect(layersIn(graph, slotOf(graph).id)).toEqual(['RECTANGLE Default', 'RECTANGLE Top'])
  })

  test('a slot of an instance in another component is climbed out of too', async () => {
    const editor = await cardEditor(kind, 1)
    const { graph } = editor
    const snapshot = await copied(editor, 'Item')
    editor.deleteSelected()
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot)
    expect(layersIn(graph, slotOf(graph).id)).toEqual(['RECTANGLE Default'])
    expect(pageLayers(graph).slice(-2)).toEqual(['INSTANCE Use', 'COMPONENT Item'])
    await reopen(graph)
  })
})

describe.each(CARD_DOCUMENTS)(
  'a component in the slot of the main component, %s document',
  (kind) => {
    test('may go there, and an instance shows it', async () => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      fillMainSlot(editor)
      const shown = ['RECTANGLE Default', 'FRAME Wrap', 'COMPONENT Item']
      expect(layersIn(graph, slotOf(graph, 'Card').id)).toEqual(shown)
      expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
    })

    test('is an instance of it once an instance edits its slot, and the file opens', async () => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      fillMainSlot(editor)
      // As the canvas does: the drawn layer and the slot it claims are one step.
      await expectOneStep(editor, () => {
        editor.undo.runBatch('Draw', () => {
          editor.createShape('RECTANGLE', 0, 0, 10, 10, slotOf(graph).id, 'Drawn')
        })
      })
      const shown = ['RECTANGLE Default', 'FRAME Wrap', 'INSTANCE Item', 'RECTANGLE Drawn']
      expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
      expect(layersIn(graph, slotOf(graph, 'Card').id)).toContain('COMPONENT Item')
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
    })

    test('its copy moves within the slot as any other layer', async () => {
      const editor = await cardEditor(kind)
      const { graph } = editor
      fillMainSlot(editor)
      editor.reorderChildWithUndo(
        layerNamed(graph, 'Item', slotOf(graph).id).id,
        slotOf(graph).id,
        0
      )
      const shown = ['INSTANCE Item', 'RECTANGLE Default', 'FRAME Wrap']
      expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
    })
  }
)

// Recorded in Figma desktop 126 with a rectangle and a main component selected together.
describe.each(CARD_DOCUMENTS)('a rectangle and a component into a slot, %s document', (kind) => {
  async function selected() {
    const editor = await cardEditor(kind)
    const { graph } = editor
    const box = graph.createNode('RECTANGLE', firstPage(graph), { name: 'Box' })
    editor.select([layerNamed(graph, 'Item').id, box.id])
    return { editor, graph, ids: [...editor.state.selectedIds] }
  }

  test('the layers panel moves the rectangle in and leaves the component', async () => {
    const { editor, graph, ids } = await selected()
    for (const id of ids) editor.reorderChildWithUndo(id, slotOf(graph).id, 0)
    expect(layersIn(graph, slotOf(graph).id)).toEqual(['RECTANGLE Box', 'RECTANGLE Default'])
    expect(pageLayers(graph)).toEqual(['COMPONENT Card', 'INSTANCE Use', 'COMPONENT Item'])
  })

  test('cut and paste puts both on the page above the instance', async () => {
    const { editor, graph } = await selected()
    const snapshot = expectDefined((await editor.prepareCopy()).snapshot)
    editor.deleteSelected()
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot)
    expect(layersIn(graph, slotOf(graph).id)).toEqual(['RECTANGLE Default'])
    expect(pageLayers(graph).slice(1)).toEqual(['INSTANCE Use', 'COMPONENT Item', 'RECTANGLE Box'])
  })

  test('copy and paste puts both in, the component as an instance', async () => {
    const { editor, graph } = await selected()
    const snapshot = expectDefined((await editor.prepareCopy()).snapshot)
    const page = pageLayers(graph)
    selectSlot(editor)
    await editor.pasteSnapshot(snapshot)
    const shown = ['RECTANGLE Default', 'INSTANCE Item', 'RECTANGLE Box']
    expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
    expect(pageLayers(graph)).toEqual(page)
    await reopen(graph)
  })
})

// Figma desktop 126 pastes a copied frame into a main component this way; its slot was not tried.
test.each(CARD_DOCUMENTS)(
  'a copied frame goes in with an instance of its component, %s',
  async (kind) => {
    const editor = await cardEditor(kind)
    labelItem(editor)
    wrapItem(editor)
    const { graph } = editor
    const item = layerNamed(graph, 'Item')
    graph.updateNode(item.id, { x: 7, y: 9 })
    const snapshot = await copied(editor, 'Wrap')
    const page = pageLayers(graph)
    await expectOneStep(editor, async () => {
      selectSlot(editor)
      await editor.pasteSnapshot(snapshot)
    })
    const shown = ['RECTANGLE Default', 'FRAME Wrap', 'INSTANCE Item', 'TEXT Label']
    expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
    expect(pageLayers(graph)).toEqual(page)
    const pasted = layerNamed(graph, 'Item', slotOf(graph).id)
    expect([pasted.componentId, pasted.x, pasted.y]).toEqual([item.id, 7, 9])
    const opened = await reopen(graph)
    expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
  }
)
