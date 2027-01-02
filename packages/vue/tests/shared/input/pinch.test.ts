import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import { effectScope, ref, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createCanvasRenderLoop } from '#vue/canvas/surface/render-loop'
import { setupGestureZoom } from '#vue/shared/input/gesture'
import { setupPanZoom } from '#vue/shared/input/pan/zoom'
import type { DragState } from '#vue/shared/input/types'

const PAST_SETTLE_MS = 1000

const cleanups: Array<() => void> = []
const frames: FrameRequestCallback[] = []
const originalRequestAnimationFrame = globalThis.requestAnimationFrame
const originalCancelAnimationFrame = globalThis.cancelAnimationFrame

function flushFrames() {
  for (const callback of frames.splice(0)) callback(0)
}

function makeEditor() {
  const graph = new SceneGraph()
  const state = shallowReactive(createDefaultEditorState(graph.getPages()[0].id))
  const editor = createEditor({ graph, state })
  cleanups.push(() => editor.dispose())
  return editor
}

/** A canvas at the page's origin inside a container that WebKit's gesture events reach. */
function makeCanvas() {
  const surface = new EventTarget()
  const canvas = Object.assign(new EventTarget(), {
    parentElement: surface,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 })
  })
  return { surface, canvas: ref(asDouble<HTMLCanvasElement>(canvas)) }
}

function inScope(run: () => void) {
  const scope = effectScope()
  scope.run(run)
  cleanups.push(() => scope.stop())
}

function gesture(target: EventTarget, type: string, scale: number) {
  target.dispatchEvent(
    Object.assign(new Event(type, { cancelable: true }), { scale, clientX: 400, clientY: 300 })
  )
}

function setupTouch(editor: Editor, { canvas } = makeCanvas()) {
  const drag = ref<DragState | null>(null)
  inScope(() =>
    setupPanZoom(canvas, editor, drag, {
      down: () => undefined,
      move: () => undefined,
      up: () => undefined,
      cancel: () => undefined
    })
  )
  return canvas.value as EventTarget
}

function touches(target: EventTarget, type: string, points: Array<[number, number]>) {
  const list = points.map(([clientX, clientY]) => ({ clientX, clientY }))
  target.dispatchEvent(
    Object.assign(new Event(type, { cancelable: true }), { touches: list, changedTouches: list })
  )
}

beforeEach(() => {
  jest.useFakeTimers()
  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) =>
    frames.push(callback)) as typeof requestAnimationFrame
  globalThis.cancelAnimationFrame = (() => undefined) as typeof cancelAnimationFrame
})

afterEach(() => {
  try {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  } finally {
    frames.length = 0
    globalThis.requestAnimationFrame = originalRequestAnimationFrame
    globalThis.cancelAnimationFrame = originalCancelAnimationFrame
    jest.useRealTimers()
  }
})

describe('pinch navigation', () => {
  test('zooms a WebKit pinch in the navigation phase, as a Ctrl+wheel pinch, and settles', () => {
    const editor = makeEditor()
    const { surface, canvas } = makeCanvas()
    inScope(() => setupGestureZoom(canvas, editor))

    gesture(surface, 'gesturestart', 1)
    gesture(surface, 'gesturechange', 1.5)
    expect(editor.state.navigation.phase).toBe('zoom')

    flushFrames()
    expect(editor.state.zoom).toBeGreaterThan(1)
    expect(editor.state.navigation.phase).toBe('settling')

    gesture(surface, 'gesturechange', 2)
    expect(editor.state.navigation.phase).toBe('zoom')
    flushFrames()
    gesture(surface, 'gestureend', 2)
    jest.advanceTimersByTime(PAST_SETTLE_MS)
    expect(editor.state.navigation.phase).toBe('idle')
  })

  test('zooms a two-finger touch pinch in the navigation phase and settles', () => {
    const editor = makeEditor()
    const target = setupTouch(editor)

    touches(target, 'touchstart', [
      [300, 300],
      [500, 300]
    ])
    touches(target, 'touchmove', [
      [200, 300],
      [600, 300]
    ])
    expect(editor.state.zoom).toBeCloseTo(2)
    expect(editor.state.navigation.phase).toBe('settling')

    touches(target, 'touchend', [])
    jest.advanceTimersByTime(PAST_SETTLE_MS)
    expect(editor.state.navigation.phase).toBe('idle')
  })

  test('settles a WebKit pinch step the touch pinch took over before it drew', () => {
    const editor = makeEditor()
    const { surface, canvas } = makeCanvas()
    let touchPinching = false
    inScope(() =>
      setupGestureZoom(
        canvas,
        editor,
        () => 1,
        () => touchPinching
      )
    )

    gesture(surface, 'gesturestart', 1)
    gesture(surface, 'gesturechange', 1.5)
    touchPinching = true
    flushFrames()
    jest.advanceTimersByTime(PAST_SETTLE_MS)
    expect(editor.state.zoom).toBe(1)
    expect(editor.state.navigation.phase).toBe('idle')
  })

  test('settles a Hand pan that a second finger turns into a pinch that never moves', () => {
    const editor = makeEditor()
    editor.setTool('HAND')
    const target = setupTouch(editor)

    touches(target, 'touchstart', [[300, 300]])
    touches(target, 'touchmove', [[320, 300]])
    expect(editor.state.navigation.phase).toBe('pan')
    touches(target, 'touchstart', [
      [320, 300],
      [500, 300]
    ])
    touches(target, 'touchend', [])
    jest.advanceTimersByTime(PAST_SETTLE_MS)
    expect(editor.state.navigation.phase).toBe('idle')
  })
})

test.each(['pan', 'zoom', 'pinch'])('draws %s in the first frame after input', (kind) => {
  const editor = makeEditor()
  const view = makeCanvas()
  const target = setupTouch(editor, view)
  const drawn: number[] = []
  const loop = createCanvasRenderLoop(editor, () => {
    expect(editor.state.navigation.phase).toBe(kind === 'pan' ? 'pan' : 'zoom')
    drawn.push(kind === 'pan' ? editor.state.panX : editor.state.zoom)
    loop.markRendered()
  })
  cleanups.push(loop.pause)
  const before = kind === 'pan' ? editor.state.panX : editor.state.zoom
  if (kind === 'pinch') {
    const { surface } = view
    gesture(surface, 'gesturestart', 1)
    gesture(surface, 'gesturechange', 1.5)
    gesture(surface, 'gesturechange', 2)
  } else {
    for (const deltaY of [-1, -2]) {
      target.dispatchEvent(
        Object.assign(new Event('wheel', { cancelable: true }), {
          deltaX: kind === 'pan' ? 4 : 0,
          deltaY,
          ctrlKey: kind === 'zoom',
          clientX: 400,
          clientY: 300
        })
      )
    }
  }
  expect(drawn).toHaveLength(0)
  flushFrames()
  expect(drawn).toEqual([kind === 'pan' ? editor.state.panX : editor.state.zoom])
  expect(drawn[0]).not.toBe(before)
  expect(frames).toHaveLength(0)
})

test('applies a pinch before a repaint already queued for the same frame', () => {
  const editor = makeEditor()
  const { surface, canvas } = makeCanvas()
  inScope(() => setupGestureZoom(canvas, editor))
  const drawn: number[] = []
  const loop = createCanvasRenderLoop(editor, () => drawn.push(editor.state.zoom))
  cleanups.push(loop.pause)
  editor.requestRepaint()
  gesture(surface, 'gesturestart', 1)
  gesture(surface, 'gesturechange', 1.5)
  flushFrames()
  expect(editor.state.zoom).toBeGreaterThan(1)
  expect(drawn).toEqual([editor.state.zoom])
  expect(frames).toHaveLength(0)
})

test('discards a pinch queued by a disposed canvas', () => {
  const editor = makeEditor()
  const { surface, canvas } = makeCanvas()
  const scope = effectScope()
  scope.run(() => setupGestureZoom(canvas, editor))
  const before = editor.state.zoom
  gesture(surface, 'gesturestart', 1)
  gesture(surface, 'gesturechange', 1.5)
  scope.stop()
  flushFrames()
  expect(editor.state.zoom).toBe(before)
  expect(editor.state.navigation.phase).toBe('idle')
})
