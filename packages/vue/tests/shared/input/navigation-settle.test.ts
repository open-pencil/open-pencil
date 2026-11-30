import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import { effectScope, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { useNavigationSettle } from '#vue/shared/input/navigation-settle'

const PAST_SETTLE_MS = 1000

function makeEditor() {
  const graph = new SceneGraph()
  const state = shallowReactive(createDefaultEditorState(graph.getPages()[0].id))
  return createEditor({ graph, state })
}

function canvasOf(editor: Editor) {
  const scope = effectScope()
  const settle = expectDefined(
    scope.run(() => useNavigationSettle(editor)),
    'navigation settle'
  )
  return { ...settle, dispose: () => scope.stop() }
}

beforeEach(() => {
  jest.useFakeTimers()
})

afterEach(() => {
  jest.useRealTimers()
})

describe('navigation settle', () => {
  test('turns idle a moment after the last step', () => {
    const editor = makeEditor()
    const canvas = canvasOf(editor)
    canvas.navigate('zoom', 1)
    canvas.scheduleSettle()
    expect(editor.state.navigation.phase).toBe('settling')

    jest.advanceTimersByTime(PAST_SETTLE_MS)
    expect(editor.state.navigation.phase).toBe('idle')
    canvas.dispose()
  })

  test('turns idle when the canvas goes away while settling', () => {
    const editor = makeEditor()
    const canvas = canvasOf(editor)
    canvas.navigate('zoom', 1)
    canvas.scheduleSettle()
    canvas.dispose()

    expect(editor.state.navigation.phase).toBe('idle')
  })

  test('turns idle when the canvas goes away in the middle of a pinch', () => {
    const editor = makeEditor()
    const canvas = canvasOf(editor)
    canvas.navigate('zoom', 1)
    canvas.dispose()

    expect(editor.state.navigation.phase).toBe('idle')
  })

  test('keeps zooming when a pinch starts before an earlier gesture settled', () => {
    const editor = makeEditor()
    const wheel = canvasOf(editor)
    const pinch = canvasOf(editor)
    wheel.navigate('zoom', 1)
    wheel.scheduleSettle()
    pinch.navigate('zoom', 2)

    jest.advanceTimersByTime(PAST_SETTLE_MS)
    expect(editor.state.navigation.phase).toBe('zoom')

    wheel.dispose()
    expect(editor.state.navigation.phase).toBe('zoom')
    pinch.dispose()
    expect(editor.state.navigation.phase).toBe('idle')
  })
})
