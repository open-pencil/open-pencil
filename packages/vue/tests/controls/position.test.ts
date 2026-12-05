import { afterEach, describe, expect, test } from 'bun:test'

import { defineComponent, h, reactive } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createTestRenderer, hostNode } from '@open-pencil/test-support/vue/renderer'
import { usePosition } from '@open-pencil/vue/controls/position'

import { provideEditor } from '#vue/editor/context'

let editor: Editor
let unmount: (() => void) | undefined

afterEach(() => {
  unmount?.()
  editor.dispose()
})

function mountPositionWithStretchedBar() {
  const graph = new SceneGraph()
  editor = createEditor({
    graph,
    state: reactive(createDefaultEditorState(graph.getPages()[0].id))
  })
  const column = editor.graph.createNode('FRAME', editor.state.currentPageId, {
    width: 100,
    height: 1,
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED'
  })
  const bar = editor.graph.createNode('RECTANGLE', column.id, {
    width: 100,
    height: 20,
    layoutAlignSelf: 'STRETCH'
  })
  editor.runLayoutForNode(column.id)
  editor.select([bar.id])

  let control: ReturnType<typeof usePosition> | undefined
  const Control = defineComponent({
    setup() {
      control = usePosition()
      return () => h('div')
    }
  })
  const app = createTestRenderer().createApp(
    defineComponent({
      setup() {
        provideEditor(editor)
        return () => h(Control)
      }
    })
  )
  app.mount(hostNode())
  unmount = () => app.unmount()
  if (!control) {
    throw new Error('Expected the position controls')
  }
  const sizes = () =>
    [column.id, bar.id].map((id) => {
      const node = editor.graph.getNode(id)
      return { width: node?.width, height: node?.height, rotation: node?.rotation }
    })
  return { control, bar: bar.id, sizes }
}

describe('the rotation field', () => {
  test('undo puts back the size the auto layout stretched the turned layer to', () => {
    const { control, bar, sizes } = mountPositionWithStretchedBar()
    const before = sizes()

    control.updateProp('rotation', 45)
    control.updateProp('rotation', 90)
    control.commitProp('rotation', 90, 0)
    const turned = sizes()
    expect(editor.graph.getNode(bar)?.height).toBe(100)

    editor.undoAction()
    expect(sizes()).toEqual(before)

    editor.redoAction()
    expect(sizes()).toEqual(turned)
  })
})
