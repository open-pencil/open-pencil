import { afterEach, beforeEach, expect, test } from 'bun:test'

import { createFlashActions, type FlashHost } from '@/app/editor/flash/create'

let frames: FrameRequestCallback[] = []

/** Runs the frames requested so far, as the browser does once per display refresh. */
function nextFrame() {
  const due = frames
  frames = []
  for (const frame of due) frame(0)
}

beforeEach(() => {
  frames = []
  Object.assign(globalThis, {
    requestAnimationFrame: (frame: FrameRequestCallback) => frames.push(frame)
  })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
})

function renderer() {
  const active = new Set<string>()
  return {
    get hasActiveFlashes() {
      return active.size > 0
    },
    flashNode: () => undefined,
    aiMarkActive: (ids: string[]) => {
      for (const id of ids) active.add(id)
    },
    aiMarkDone: () => undefined,
    aiFlashDone: () => undefined,
    aiClearActive: (ids?: readonly string[]) => {
      for (const id of ids ?? [...active]) active.delete(id)
    },
    aiClearAll: () => active.clear()
  }
}

function editor(canvases = [renderer()]) {
  const host = {
    overlayFrames: 0,
    renderer: canvases[0] ?? null,
    canvasRenderers: canvases,
    requestRepaint(options?: { overlaysOnly?: boolean }) {
      if (options?.overlaysOnly) host.overlayFrames++
    }
  } satisfies FlashHost & { overlayFrames: number }
  return host
}

test('a pulse asks for an overlay frame on every animation frame until it ends', () => {
  const host = editor()
  const flash = createFlashActions(host)

  flash.aiMarkActive(['hero'])
  const marked = host.overlayFrames
  expect(marked).toBeGreaterThan(0)
  nextFrame()
  nextFrame()
  expect(host.overlayFrames).toBe(marked + 2)

  flash.aiClearActive(['hero'])
  const cleared = host.overlayFrames
  // The frame without the pulse is drawn, the pump draws once more as it stops, and the frames
  // end there.
  expect(cleared).toBe(marked + 3)
  nextFrame()
  nextFrame()
  expect(host.overlayFrames).toBe(cleared + 1)
  expect(frames).toEqual([])
})

test('a pulse on a canvas no longer focused keeps animating and is cleared there', () => {
  const marked = renderer()
  const focused = renderer()
  const host = editor([marked, focused])
  const flash = createFlashActions(host)
  flash.aiMarkActive(['hero'])

  // Another pane takes focus while the edit runs.
  host.renderer = focused
  nextFrame()
  expect(frames).toHaveLength(1)

  flash.aiClearActive(['hero'])
  expect(marked.hasActiveFlashes).toBe(false)
  nextFrame()
  expect(frames).toEqual([])
})
