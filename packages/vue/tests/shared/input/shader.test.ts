import { beforeAll, expect, test } from 'bun:test'

import { shaderHandleLayout, type Editor, type PlacedShaderHandle } from '@open-pencil/core'
import { loadShaderCatalog } from '@open-pencil/core/shaders'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import {
  createShaderPaint,
  readShaderPaints,
  withShaderPaints,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'
import { expectDefined } from '@open-pencil/test-support/assert'
import { openTestEditor } from '@open-pencil/test-support/editor'

import { tryStartShaderDrag } from '#vue/shared/input/shader'
import type { DragState } from '#vue/shared/input/types'

let editor: Editor

beforeAll(async () => {
  await loadShaderCatalog()
})
const AURORA: ShaderPreset = { components: [{ type: 'Aurora', props: { speed: 1 } }] }

test('a handle drag keeps what another edit wrote to the shader while it was dragged', () => {
  const graph = new SceneGraph()
  const { paint, shader } = createShaderPaint(AURORA)
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    width: 200,
    height: 100,
    fills: [paint]
  })
  graph.updateNode(node.id, { pluginData: withShaderPaints(node, [paint], [shader]) })
  editor = openTestEditor({ graph })
  editor.state.shaderEdit = { nodeId: node.id, list: 'fills', index: 0, component: 0 }
  const center = expectDefined(
    shaderHandleLayout(editor.graph, editor.state.shaderEdit, editor.state).find(
      (handle) => handle.kind === 'point' && handle.prop === 'center'
    )
  )
  let drag: DragState | null = null
  expect(
    tryStartShaderDrag(editor, center.screen.x, center.screen.y, (next) => {
      drag = next
    })
  ).toBe(true)
  const started = expectDefined(drag as DragState | null)
  if (started.type !== 'shader-handle') throw new Error('Expected a shader handle drag')

  // Another edit sets the speed while the handle is held.
  const held = expectDefined(editor.graph.getNode(node.id))
  const faster = { ...shader, preset: { components: [{ type: 'Aurora', props: { speed: 3 } }] } }
  editor.graph.updateNode(node.id, {
    pluginData: withShaderPaints(held, held.fills, [faster])
  })
  started.update(center.screen.x + 20, center.screen.y + 10)
  started.commit()

  const [stored] = readShaderPaints(expectDefined(editor.graph.getNode(node.id)))
  expect(stored.preset.components[0].props).toMatchObject({ speed: 3, center: { x: 0.6 } })
})

/** A 200 × 100 layer filled with `preset`, its first component's settings open. */
function shaderLayer(preset: ShaderPreset) {
  const graph = new SceneGraph()
  const { paint, shader } = createShaderPaint(preset)
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    width: 200,
    height: 100,
    fills: [paint]
  })
  graph.updateNode(node.id, { pluginData: withShaderPaints(node, [paint], [shader]) })
  editor = openTestEditor({ graph })
  const edit = { nodeId: node.id, list: 'fills' as const, index: 0, component: 0 }
  editor.state.shaderEdit = edit
  const handle = (test: (handle: PlacedShaderHandle) => boolean) =>
    expectDefined(shaderHandleLayout(editor.graph, edit, editor.state).find(test))
  /** Writes `props` to the component, as an edit outside the drag does. */
  const write = (props: Record<string, unknown>) => {
    const held = expectDefined(editor.graph.getNode(node.id))
    const [current] = readShaderPaints(held)
    const component = { ...current.preset.components[0], props }
    editor.graph.updateNode(node.id, {
      pluginData: withShaderPaints(held, held.fills, [
        { ...current, preset: { components: [component] } }
      ])
    })
  }
  const props = () =>
    readShaderPaints(expectDefined(editor.graph.getNode(node.id)))[0].preset.components[0].props ??
    {}
  return { handle, write, props }
}

/** Presses the shader handle at `at`. */
function press(at: Vector) {
  let drag: DragState | null = null
  tryStartShaderDrag(editor, at.x, at.y, (next) => {
    drag = next
  })
  const started = expectDefined(drag as DragState | null)
  if (started.type !== 'shader-handle') throw new Error('Expected a shader handle drag')
  return started
}

test('cancelling a handle drag puts back only what it dragged', () => {
  const { handle, write, props } = shaderLayer(AURORA)
  const center = handle((item) => item.kind === 'point' && item.prop === 'center')
  const drag = press(center.screen)
  drag.update(center.screen.x + 20, center.screen.y + 10)
  write({ ...props(), speed: 3 })
  drag.cancel()

  expect(props()).toEqual({ speed: 3 })
})

test('a size drag measures from where the shape’s centre is now', () => {
  const { handle, write, props } = shaderLayer({ components: [{ type: 'Circle' }] })
  const radius = handle((item) => item.kind === 'size')
  const drag = press(radius.screen)
  write({ ...props(), center: { x: 0.25, y: 0.5 } })
  const center = handle((item) => item.kind === 'point' && item.prop === 'center')
  drag.update(center.screen.x, center.screen.y)
  drag.commit()

  expect(props().radius).toBe(0)
})

test('a list item’s drag ends once an earlier item is taken out of the list', () => {
  const lights = [
    { position: { x: 0.3, y: 0.3 }, color: '#ffb347', intensity: 3 },
    { position: { x: 0.72, y: 0.7 }, color: '#7a5cff', intensity: 2 },
    { position: { x: 0.5, y: 0.9 }, color: '#ffffff', intensity: 1 }
  ]
  const { handle, write } = shaderLayer({ components: [{ type: 'Irradiance', props: { lights } }] })
  const second = handle((item) => item.kind === 'point' && item.item === 1)
  const drag = press(second.screen)
  write({ lights: lights.slice(1) })
  drag.update(second.screen.x + 30, second.screen.y)
  drag.commit()

  const [stored] = readShaderPaints(
    expectDefined(editor.graph.getNode(editor.state.shaderEdit?.nodeId ?? ''))
  )
  expect(stored.preset.components[0].props).toEqual({ lights: lights.slice(1) })
})
