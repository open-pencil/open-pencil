import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import { effectScope, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { usePanDragNavigation } from '#vue/shared/input/pan/drag'

const PAST_SETTLE_MS = 1000

const cleanups: Array<() => void> = []

function panDrag() {
  const graph = new SceneGraph()
  const state = shallowReactive(createDefaultEditorState(graph.getPages()[0].id))
  const editor = createEditor({ graph, state })
  const scope = effectScope()
  const pan = expectDefined(
    scope.run(() => usePanDragNavigation(editor)),
    'pan drag navigation'
  )
  cleanups.push(
    () => scope.stop(),
    () => editor.dispose()
  )
  return { editor, pan, dispose: () => scope.stop() }
}

beforeEach(() => {
  jest.useFakeTimers()
})

afterEach(() => {
  try {
    for (const cleanup of cleanups.splice(0)) cleanup()
  } finally {
    jest.useRealTimers()
  }
})

describe('pan drag navigation', () => {
  test('pans while the drag moves, starting one navigation, and settles after release', () => {
    const { editor, pan } = panDrag()
    const generation = editor.state.navigation.generation
    pan.move()
    pan.move()
    expect(editor.state.navigation.phase).toBe('pan')
    expect(editor.state.navigation.generation).toBe(generation + 1)

    pan.end()
    expect(editor.state.navigation.phase).toBe('settling')
    jest.advanceTimersByTime(PAST_SETTLE_MS)
    expect(editor.state.navigation.phase).toBe('idle')
  })

  test('leaves navigation alone for a press released without moving', () => {
    const { editor, pan } = panDrag()
    pan.end()
    expect(editor.state.navigation.phase).toBe('idle')
  })

  test('turns idle when the canvas goes away mid-drag, and a later release does not settle', () => {
    const { editor, pan, dispose } = panDrag()
    pan.move()
    dispose()
    expect(editor.state.navigation.phase).toBe('idle')

    pan.end()
    expect(editor.state.navigation.phase).toBe('idle')
  })
})
