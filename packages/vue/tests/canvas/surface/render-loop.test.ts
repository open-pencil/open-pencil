import { describe, expect, test } from 'bun:test'

import type { Editor, EditorEvents } from '@open-pencil/core'

import { createCanvasRenderLoop } from '#vue/canvas/surface/render-loop'

type EditorEventName = keyof EditorEvents

type TestEditor = Pick<Editor, 'state' | 'onEditorEvent'>

function createFrameScheduler() {
  let nextId = 1
  const callbacks = new Map<number, FrameRequestCallback>()
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame

  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    const id = nextId++
    callbacks.set(id, callback)
    return id
  }) as typeof requestAnimationFrame
  globalThis.cancelAnimationFrame = ((id: number) => {
    callbacks.delete(id)
  }) as typeof cancelAnimationFrame

  return {
    get pendingCount() {
      return callbacks.size
    },
    flush() {
      const pending = [...callbacks]
      callbacks.clear()
      for (const [id, callback] of pending) callback(id)
    },
    restore() {
      globalThis.requestAnimationFrame = originalRequestAnimationFrame
      globalThis.cancelAnimationFrame = originalCancelAnimationFrame
    }
  }
}

function createEditor() {
  const handlers = new Map<EditorEventName, Set<(...args: never[]) => void>>()
  const editor: TestEditor = {
    state: {
      renderVersion: 0,
      selectedIds: new Set<string>()
    } as Editor['state'],
    onEditorEvent(event, handler) {
      const listeners = handlers.get(event) ?? new Set()
      listeners.add(handler as (...args: never[]) => void)
      handlers.set(event, listeners)
      return () => listeners.delete(handler as (...args: never[]) => void)
    }
  }

  return {
    editor: editor as Editor,
    emit(
      event: EditorEventName,
      versions: Parameters<EditorEvents['repaint:requested']>[0] = {
        renderVersion: 1,
        sceneVersion: 0,
        layer: 'full'
      }
    ) {
      for (const handler of handlers.get(event) ?? []) handler(versions as never)
    }
  }
}

describe('canvas render loop', () => {
  test('waits for editor events before scheduling renders', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      let renders = 0
      createCanvasRenderLoop(editor, () => {
        renders++
      })

      expect(scheduler.pendingCount).toBe(0)
      emit('repaint:requested')
      expect(scheduler.pendingCount).toBe(1)
      scheduler.flush()
      expect(renders).toBe(1)
      expect(scheduler.pendingCount).toBe(0)
    } finally {
      scheduler.restore()
    }
  })

  test('coalesces multiple editor events into one animation frame', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      let renders = 0
      createCanvasRenderLoop(editor, () => {
        renders++
      })

      emit('render:requested')
      emit('repaint:requested')
      emit('selection:changed')
      emit('viewport:changed')

      expect(scheduler.pendingCount).toBe(1)
      scheduler.flush()
      expect(renders).toBe(1)
    } finally {
      scheduler.restore()
    }
  })

  test('scene layers render on repaint but ignore selection events', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      let renders = 0
      createCanvasRenderLoop(
        editor,
        () => {
          renders++
        },
        { layer: 'scene' }
      )

      emit('selection:changed')
      expect(scheduler.pendingCount).toBe(0)

      emit('repaint:requested')
      expect(scheduler.pendingCount).toBe(1)
      scheduler.flush()
      expect(renders).toBe(1)
    } finally {
      scheduler.restore()
    }
  })

  test('overlay layers render on repaint and selection events', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      let renders = 0
      createCanvasRenderLoop(
        editor,
        () => {
          renders++
        },
        { layer: 'overlays' }
      )

      emit('repaint:requested')
      emit('selection:changed')
      expect(scheduler.pendingCount).toBe(1)
      scheduler.flush()
      expect(renders).toBe(1)
    } finally {
      scheduler.restore()
    }
  })

  test('an overlay animation frame draws the overlays and leaves the scene idle', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      let sceneRenders = 0
      let overlayRenders = 0
      createCanvasRenderLoop(
        editor,
        () => {
          sceneRenders++
        },
        { layer: 'scene' }
      )
      const overlays = createCanvasRenderLoop(
        editor,
        () => {
          overlayRenders++
        },
        { layer: 'overlays' }
      )

      emit('overlays:animated')
      scheduler.flush()
      // Nothing the canvas tracks changed since this frame; the next step is drawn all the same.
      overlays.markRendered()
      emit('overlays:animated')
      scheduler.flush()
      expect(overlayRenders).toBe(2)
      expect(sceneRenders).toBe(0)
    } finally {
      scheduler.restore()
    }
  })

  test('coalesces multiple canvas surfaces into one animation frame', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      let sceneRenders = 0
      let overlayRenders = 0
      createCanvasRenderLoop(
        editor,
        () => {
          sceneRenders++
        },
        { layer: 'scene' }
      )
      createCanvasRenderLoop(
        editor,
        () => {
          overlayRenders++
        },
        { layer: 'overlays' }
      )

      emit('viewport:changed')
      expect(scheduler.pendingCount).toBe(1)
      scheduler.flush()
      expect(sceneRenders).toBe(1)
      expect(overlayRenders).toBe(1)
    } finally {
      scheduler.restore()
    }
  })

  test('repaint events dirty every canvas view even when its local version is unchanged', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      const firstView = { ...editor.state, selectedIds: new Set<string>() }
      const secondView = { ...editor.state, selectedIds: new Set<string>() }
      let firstRenders = 0
      let secondRenders = 0
      const firstLoop = createCanvasRenderLoop(editor, () => firstRenders++, {
        layer: 'scene',
        getRenderState: () => firstView
      })
      const secondLoop = createCanvasRenderLoop(editor, () => secondRenders++, {
        layer: 'scene',
        getRenderState: () => secondView
      })

      emit('repaint:requested')
      scheduler.flush()
      firstLoop.markRendered()
      secondLoop.markRendered()
      expect([firstRenders, secondRenders]).toEqual([1, 1])

      emit('repaint:requested')
      scheduler.flush()
      expect([firstRenders, secondRenders]).toEqual([2, 2])
    } finally {
      scheduler.restore()
    }
  })

  test('reads versions and selection from the supplied canvas view state', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      const viewState = {
        ...editor.state,
        renderVersion: 4,
        sceneVersion: 2,
        selectedIds: new Set(['pane-node'])
      }
      let renders = 0
      const loop = createCanvasRenderLoop(
        editor,
        () => {
          renders++
        },
        { getRenderState: () => viewState }
      )

      emit('repaint:requested')
      scheduler.flush()
      loop.markRendered()
      expect(renders).toBe(1)

      emit('repaint:requested')
      scheduler.flush()
      expect(renders).toBe(2)

      viewState.renderVersion++
      emit('repaint:requested')
      scheduler.flush()
      expect(renders).toBe(3)
    } finally {
      scheduler.restore()
    }
  })

  test('renders after an injected suspension finishes without a version change', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      const viewState = { ...editor.state }
      let suspended = false
      let renders = 0
      const loop = createCanvasRenderLoop(
        editor,
        () => {
          renders++
        },
        {
          getRenderState: () => viewState,
          shouldSuspendRender: () => suspended
        }
      )

      emit('repaint:requested')
      scheduler.flush()
      loop.markRendered()
      suspended = true
      emit('repaint:requested')
      scheduler.flush()
      expect(renders).toBe(1)

      suspended = false
      scheduler.flush()
      expect(renders).toBe(2)
    } finally {
      scheduler.restore()
    }
  })

  test('cancels pending renders when paused', () => {
    const scheduler = createFrameScheduler()
    try {
      const { editor, emit } = createEditor()
      let renders = 0
      const loop = createCanvasRenderLoop(editor, () => {
        renders++
      })

      emit('render:requested')
      expect(scheduler.pendingCount).toBe(1)
      loop.pause()
      expect(scheduler.pendingCount).toBe(0)

      emit('render:requested')
      scheduler.flush()
      expect(renders).toBe(0)
    } finally {
      scheduler.restore()
    }
  })
})

test('preview ticks repaint the scene without clearing an unchanged overlay', () => {
  const scheduler = createFrameScheduler()
  try {
    const { editor, emit } = createEditor()
    const painted: string[] = []
    for (const layer of ['scene', 'overlays', 'full'] as const) {
      createCanvasRenderLoop(editor, () => painted.push(layer), { layer })
    }
    emit('repaint:requested', { renderVersion: 1, sceneVersion: 0, layer: 'scene' })
    scheduler.flush()
    expect(painted).toEqual(['scene', 'full'])
    painted.length = 0
    emit('repaint:requested', { renderVersion: 2, sceneVersion: 0, layer: 'full' })
    scheduler.flush()
    expect(painted).toEqual(['scene', 'overlays', 'full'])
  } finally {
    scheduler.restore()
  }
})

test('preview ticks refresh the profiler overlay only while its HUD is visible', () => {
  const scheduler = createFrameScheduler()
  try {
    const { editor, emit } = createEditor()
    let visible = true
    let draws = 0
    createCanvasRenderLoop(editor, () => draws++, {
      layer: 'overlays',
      isProfilerVisible: () => visible
    })
    emit('repaint:requested', { renderVersion: 1, sceneVersion: 0, layer: 'scene' })
    scheduler.flush()
    expect(draws).toBe(1)
    visible = false
    emit('repaint:requested', { renderVersion: 2, sceneVersion: 0, layer: 'scene' })
    scheduler.flush()
    expect(draws).toBe(1)
  } finally {
    scheduler.restore()
  }
})
