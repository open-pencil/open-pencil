import { afterEach, describe, expect, test } from 'bun:test'

import {
  addComponentSet,
  CARD_DOCUMENTS,
  cardEditor,
  disposeCardEditors,
  expectOneStep,
  fillMainSlot,
  layerNamed,
  outline,
  putSetInMainSlot,
  reopen,
  slotOf
} from '#core-tests/helpers/slot-card'

import type { Editor } from '@open-pencil/core'
import { emptyBehaviour } from '@open-pencil/scene-graph/behaviours'

afterEach(disposeCardEditors)

type AddsVariant = (editor: Editor, ids: { set: string; variant: string }) => unknown

const COMMANDS: Array<[string, AddsVariant]> = [
  ['Add variant on the set', (editor, { set }) => editor.addVariant(set)],
  ['Add variant on a variant', (editor, { variant }) => editor.addVariant(variant)],
  ['duplicateVariant', (editor, { variant }) => editor.duplicateVariant(variant)],
  ['addBehaviourStates', (editor, { set }) => editor.addBehaviourStates(set)],
  ['addBehaviourVariant', (editor, { set }) => editor.addBehaviourVariant(set, 'value', 'On')]
]

describe.each(CARD_DOCUMENTS)('a set an instance shows takes no variants, %s document', (kind) => {
  async function shownSet() {
    const editor = await cardEditor(kind)
    putSetInMainSlot(editor)
    const { graph } = editor
    const slotId = slotOf(graph).id
    const ids = {
      set: layerNamed(graph, 'Set', slotId).id,
      variant: layerNamed(graph, 'State=On', slotId).id
    }
    return { editor, graph, ids }
  }

  test.each(COMMANDS)('%s does nothing', async (_, command) => {
    const { editor, graph, ids } = await shownSet()
    editor.setBehaviour(ids.set, emptyBehaviour('switch'))
    const before = outline(graph)
    const step = editor.undo.undoLabel
    const definitions = structuredClone(graph.getNode(ids.set)?.componentPropertyDefinitions)
    expect(command(editor, ids) ?? null).toBeNull()
    expect(outline(graph)).toEqual(before)
    expect(graph.getNode(ids.set)?.componentPropertyDefinitions).toEqual(definitions)
    expect(editor.undo.undoLabel).toBe(step)
    editor.undoAction()
    editor.redoAction()
    expect(outline(graph)).toEqual(before)
    expect(outline(await reopen(graph))).toEqual(before)
  })

  test('Add variant is off there and on for the set itself, which takes one', async () => {
    const { editor, graph, ids } = await shownSet()
    const main = layerNamed(graph, 'Set', slotOf(graph, 'Card').id)
    expect([ids.set, ids.variant].map(editor.canAddVariant)).toEqual([false, false])
    expect([main.id, main.childIds[0]].map(editor.canAddVariant)).toEqual([true, true])
    const variants = (edit: () => void) => {
      edit()
      editor.flushComponentSync()
      return [main.id, ids.set].map((id) => graph.getNode(id)?.childIds.length)
    }
    expect(variants(() => editor.addVariant(main.id))).toEqual([3, 3])
    expect(variants(() => editor.undoAction())).toEqual([2, 2])
    expect(variants(() => editor.redoAction())).toEqual([3, 3])
    expect(outline(await reopen(graph))).toEqual(outline(graph))
  })

  test('Duplicate of a shown variant makes an instance of it', async () => {
    const { editor, graph, ids } = await shownSet()
    editor.select([ids.variant])
    await expectOneStep(editor, () => editor.duplicateSelected())
    const slot = graph.flattenTree(slotOf(graph).id).map(({ node }) => node.type)
    expect(slot).toEqual(['RECTANGLE', 'FRAME', 'INSTANCE', 'INSTANCE', 'INSTANCE'])
    expect(outline(await reopen(graph))).toEqual(outline(graph))
  })
})

test('Add variant on a shown component makes no set around it', async () => {
  const editor = await cardEditor()
  fillMainSlot(editor)
  const { graph } = editor
  const copy = layerNamed(graph, 'Item', slotOf(graph).id)
  const before = outline(graph)
  expect(editor.canAddVariant(copy.id)).toBe(false)
  expect(editor.addVariant(copy.id)).toBeUndefined()
  expect(outline(graph)).toEqual(before)
  expect(outline(await reopen(graph))).toEqual(before)
})

test('Add variant is off for a layer that is no component', async () => {
  const editor = await cardEditor()
  const set = addComponentSet(editor)
  expect(editor.canAddVariant(set.id)).toBe(true)
  expect(editor.canAddVariant(layerNamed(editor.graph, 'Use').id)).toBe(false)
  expect(editor.canAddVariant('gone')).toBe(false)
})
