import { describe, expect, test } from 'bun:test'

import { effectScope, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'

import { useNavigationSettle } from '#vue/shared/input/navigation-settle'

function zoomingEditor() {
  const graph = new SceneGraph()
  const state = shallowReactive(createDefaultEditorState(graph.getPages()[0].id))
  const editor = createEditor({ graph, state })
  const scope = effectScope()
  const settle = scope.run(() => useNavigationSettle(editor))
  editor.setNavigationPhase('zoom')
  return { editor, scope, settle }
}

describe('navigation settle', () => {
  test('turns idle a moment after the last step', async () => {
    const { editor, scope, settle } = zoomingEditor()
    settle?.scheduleSettle()
    expect(editor.state.navigation.phase).toBe('settling')

    await Bun.sleep(200)
    expect(editor.state.navigation.phase).toBe('idle')
    scope.stop()
  })

  test('turns idle when the canvas goes away while settling', async () => {
    const { editor, scope, settle } = zoomingEditor()
    settle?.scheduleSettle()
    scope.stop()
    expect(editor.state.navigation.phase).toBe('idle')

    await Bun.sleep(200)
    expect(editor.state.navigation.phase).toBe('idle')
  })
})
