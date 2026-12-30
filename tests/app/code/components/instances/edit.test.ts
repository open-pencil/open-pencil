import { afterEach, expect, test } from 'bun:test'

import { createCodeInstance, withCodeSlot } from '@open-pencil/scene-graph/code-components'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { clearCodeSlot } from '@/app/code/components/instances/edit'
import { createEditorStore } from '@/app/editor/session/create'

const stores: ReturnType<typeof createEditorStore>[] = []
afterEach(() => {
  for (const store of stores.splice(0)) {
    store.dispose()
  }
})

/** A code instance whose default slot holds a used component, alone and inside a frame. */
function cardWithUsedComponents() {
  const editor = createEditorStore()
  stores.push(editor)
  const { graph } = editor
  const page = editor.state.currentPageId
  const card = createCodeInstance(graph, page, {
    framework: 'react',
    filename: 'Card.tsx',
    source: 'export default ({ children }) => <div>{children}</div>',
    props: {}
  })
  const slotted = (type: 'FRAME' | 'COMPONENT', name: string, slot = 'default') => {
    const layer = graph.createNode(type, card.id, { name, width: 40, height: 20 })
    graph.updateNode(layer.id, { pluginData: withCodeSlot(layer, slot) })
    return layer.id
  }
  const pebble = slotted('COMPONENT', 'Pebble')
  const shelf = slotted('FRAME', 'Shelf')
  const cork = graph.createNode('COMPONENT', shelf, { name: 'Cork', width: 20, height: 20 }).id
  const footer = slotted('FRAME', 'Footer', 'footer')
  const uses = [pebble, cork].map((id) => {
    graph.createNode('RECTANGLE', id, { name: 'Dot', width: 10, height: 10 })
    const use = graph.createInstance(id, page)
    if (!use) {
      throw new Error('Missing instance')
    }
    return use.id
  })
  return { editor, graph, card: card.id, pebble, shelf, cork, footer, uses }
}

test('emptying a slot of a code component keeps the used components it held', () => {
  const { editor, graph, card, pebble, shelf, cork, footer, uses } = cardWithUsedComponents()
  const expectEmptied = () => {
    expect(graph.getNode(shelf)).toBeUndefined()
    expect(getNodeOrThrow(graph, card).childIds).toEqual([footer])
    expect([pebble, cork].map((id) => getNodeOrThrow(graph, id).deletedFrom.at(-1))).toEqual([
      card,
      shelf
    ])
    for (const use of uses) {
      expect(graph.getChildren(use).map((layer) => layer.name)).toEqual(['Dot'])
    }
  }
  clearCodeSlot(editor, card, 'default')
  expectEmptied()
  editor.undoAction()
  expect(getNodeOrThrow(graph, card).childIds).toEqual([pebble, shelf, footer])
  expect(getNodeOrThrow(graph, cork).parentId).toBe(shelf)
  editor.redoAction()
  expectEmptied()
})
