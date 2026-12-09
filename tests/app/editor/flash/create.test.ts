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

function canvas() {
  const active = new Set<string>()
  const host = {
    overlayFrames: 0,
    requestOverlayFrame() {
      host.overlayFrames++
    },
    renderer: {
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
  } satisfies FlashHost & { overlayFrames: number }
  return host
}

test('a pulse asks the canvas for a frame on every animation frame until it ends', () => {
  const host = canvas()
  const flash = createFlashActions(host)

  flash.aiMarkActive(['hero'])
  const marked = host.overlayFrames
  expect(marked).toBeGreaterThan(0)
  nextFrame()
  nextFrame()
  expect(host.overlayFrames).toBe(marked + 2)

  flash.aiClearActive(['hero'])
  const cleared = host.overlayFrames
  // The frame without the pulse is drawn, and the frames stop.
  expect(cleared).toBe(marked + 3)
  nextFrame()
  nextFrame()
  expect(host.overlayFrames).toBe(cleared)
  expect(frames).toEqual([])
})
