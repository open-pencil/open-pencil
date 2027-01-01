import { afterEach, expect, test } from 'bun:test'

import { defineComponent, h, reactive } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createTestRenderer, hostNode } from '@open-pencil/test-support/vue/renderer'
import { useDepthControls, type DepthControls } from '@open-pencil/vue/controls/depth'
import { MIXED } from '@open-pencil/vue/controls/node-props'

import { provideEditor } from '#vue/editor/context'

let editor: Editor
let unmount: (() => void) | undefined

afterEach(() => {
  unmount?.()
  editor.dispose()
})

/** The 3D controls for two selected frames. */
function mountDepth() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  editor = createEditor({ graph, state: reactive(createDefaultEditorState(pageId)) })
  const ids = ['first', 'second'].map((name) => graph.createNode('FRAME', pageId, { name }).id)
  editor.select(ids)
  const mounted: { depth?: DepthControls } = {}
  const Control = defineComponent({
    setup() {
      mounted.depth = useDepthControls()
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
  app.mount(hostNode('root'))
  unmount = () => app.unmount()
  if (!mounted.depth) throw new Error('Expected the 3D controls')
  return { depth: mounted.depth, ids, node: (at: number) => editor.graph.getNode(ids[at]) }
}

test('a turn previews on every layer and commits as one step', () => {
  const { depth, ids, node } = mountDepth()
  depth.addTransform()
  depth.previewTurn('rotateY', 20)
  depth.previewTurn('rotateY', 40)
  expect(ids.map((_, at) => node(at)?.transform3d)).toMatchObject([
    { rotateY: 40, rotateX: 0 },
    { rotateY: 40, rotateX: 0 }
  ])
  depth.commit()
  editor.undo.undo()
  expect(node(0)?.transform3d).toMatchObject({ rotateY: 0 })
  editor.undo.undo()
  expect(node(0)?.transform3d).toBeNull()
})

test('layers that differ read as mixed, and keep their other values when one is set', () => {
  const { depth, ids, node } = mountDepth()
  depth.addTransform()
  editor.select([ids[0]])
  depth.previewTurn('rotateX', 30)
  depth.commit()
  editor.select(ids)
  expect(depth.turns.rotateX.value).toBe(MIXED)
  expect(depth.turns.rotateY.value).toBe(0)
  depth.previewTurn('rotateY', 10)
  depth.commit()
  expect(node(0)?.transform3d).toMatchObject({ rotateX: 30, rotateY: 10 })
  expect(node(1)?.transform3d).toMatchObject({ rotateX: 0, rotateY: 10 })
})

test('an origin takes the unit typed, and the centre is kept as none', () => {
  const { depth, node } = mountDepth()
  depth.previewOrigin('x', 12, 'px')
  depth.commit()
  expect(node(0)?.transformOrigin).toEqual({
    x: { unit: 'PIXELS', value: 12 },
    y: { unit: 'PERCENT', value: 50 }
  })
  expect(depth.origin.x.unit.value).toBe('px')
  depth.previewOrigin('x', 50, '%')
  depth.commit()
  expect(node(0)?.transformOrigin).toBeNull()
})

test('a transform only its file can say is reset before it is edited', () => {
  const { depth, ids, node } = mountDepth()
  editor.graph.updateNode(ids[0], {
    transform3d: {
      type: 'FREEFORM',
      functions: [{ type: 'ROTATE_Y', angle: 30 }],
      backfaceVisible: false,
      visible: true
    }
  })
  editor.select([ids[0]])
  expect(depth.isFreeform.value).toBe(true)
  depth.resetTransform()
  expect(node(0)?.transform3d).toMatchObject({ type: 'FIXED_ORDER', rotateY: 0 })
})

test("perspective starts at Figma's distance, hides with it kept, and leaves nothing behind", () => {
  const { depth, node } = mountDepth()
  depth.addPerspective()
  expect(node(0)?.scene3d).toMatchObject({ perspective: 360, visible: true })
  depth.previewPerspective(500)
  depth.commit()
  depth.setPerspectiveVisible(false)
  expect(node(0)?.scene3d).toMatchObject({ perspective: 500, visible: false })
  depth.removePerspective()
  expect(node(0)?.scene3d).toBeNull()
})

test('layers keep their depth without a perspective, until the row is removed', () => {
  const { depth, node } = mountDepth()
  depth.addPerspective()
  depth.setPreserve3d(true)
  depth.previewPerspective(-1)
  depth.commit()
  expect([depth.hasScene.value, depth.hasPerspective.value]).toEqual([true, false])
  expect(depth.preserve3d.value).toBe(true)
  depth.removePerspective()
  expect(node(0)?.scene3d).toBeNull()
})
