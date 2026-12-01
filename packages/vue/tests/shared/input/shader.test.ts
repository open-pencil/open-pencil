import { afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditor, shaderHandleLayout, type Editor } from '@open-pencil/core'
import { loadShaderCatalog } from '@open-pencil/core/shaders'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  createShaderPaint,
  readShaderPaints,
  withShaderPaints,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'
import { expectDefined } from '@open-pencil/test-support/assert'

import { tryStartShaderDrag } from '#vue/shared/input/shader'
import type { DragState } from '#vue/shared/input/types'

let editor: Editor

beforeAll(async () => {
  await loadShaderCatalog()
})
afterEach(() => editor.dispose())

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
  editor = createEditor({ graph })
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
