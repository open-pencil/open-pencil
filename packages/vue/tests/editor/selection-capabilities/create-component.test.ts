import { afterEach, expect, test } from 'bun:test'

import { defineComponent, h, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'
import { createTestRenderer, hostNode } from '@open-pencil/test-support/vue/renderer'

import { provideEditor } from '#vue/editor/context'
import { useSelectionCapabilities } from '#vue/editor/selection-capabilities/use'

let unmount: (() => void) | null = null

afterEach(() => {
  unmount?.()
  unmount = null
})

function mountCapabilities(editor: Editor): ReturnType<typeof useSelectionCapabilities> {
  let capabilities: ReturnType<typeof useSelectionCapabilities> | undefined
  const Reader = defineComponent({
    setup() {
      capabilities = useSelectionCapabilities()
      return () => h('div')
    }
  })
  const app = createTestRenderer().createApp(
    defineComponent({
      setup() {
        provideEditor(editor)
        return () => h(Reader)
      }
    })
  )
  app.mount(hostNode())
  unmount = () => {
    app.unmount()
    editor.dispose()
  }
  if (!capabilities) throw new Error('No capabilities')
  return capabilities
}

test('Create component, Combine as variants, and Add variant are off for layers inside an instance', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const editor = createEditor({ graph, state: shallowReactive(createDefaultEditorState(page)) })
  const card = graph.createNode('COMPONENT', page, {
    componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
  })
  const body = graph.createNode('FRAME', card.id, {
    componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
  })
  for (const name of ['A', 'B']) graph.createNode('COMPONENT', body.id, { name })
  const instance = graph.createInstance(card.id, page)
  const slot = instance && graph.getChildren(instance.id).find((node) => slotPropertyId(node))
  if (!slot) throw new Error('No slot')

  const { canAddVariant, canCreateComponent, canCreateComponentSet } = mountCapabilities(editor)
  expect(canCreateComponent.value).toBe(false)
  editor.select(body.childIds)
  expect([canCreateComponent.value, canCreateComponentSet.value]).toEqual([true, true])
  editor.select(slot.childIds)
  expect([canCreateComponent.value, canCreateComponentSet.value]).toEqual([false, false])
  expect(canAddVariant.value).toBe(false)
  editor.select([slot.childIds[0]])
  expect(canAddVariant.value).toBe(false)
  editor.select([body.childIds[0]])
  expect(canAddVariant.value).toBe(true)
  editor.select([instance.id])
  expect([canCreateComponent.value, canAddVariant.value]).toEqual([true, false])
})
