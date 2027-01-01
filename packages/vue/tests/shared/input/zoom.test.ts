import { describe, expect, test } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import { openTestEditor } from '@open-pencil/test-support/editor'

import type { DragState, DragZoom } from '#vue/shared/input/types'
import { startZoomDrag } from '#vue/shared/input/zoom'

let editor: Editor

/** An editor with an 800×600 canvas at 100%, the origin at its top left. */
function canvas() {
  editor = openTestEditor()
  editor.setViewportSize(800, 600)
  editor.state.zoom = 1
  editor.state.panX = 0
  editor.state.panY = 0
}

/** A screen point and the canvas point under it. */
function at(sx: number, sy: number) {
  const { x, y } = editor.screenToCanvas(sx, sy)
  return { sx, sy, cx: x, cy: y }
}

function press(sx: number, sy: number, altKey = false): DragZoom {
  const drags: DragState[] = []
  startZoomDrag(at(sx, sy), altKey, editor, (d) => drags.push(d))
  const [drag] = drags
  if (drag?.type !== 'zoom') throw new Error('No zoom drag')
  return drag
}

/** The canvas point under a screen point. */
function under(sx: number, sy: number) {
  return editor.screenToCanvas(sx, sy)
}

describe('zoom tool', () => {
  test('Alt let go or pressed with the pointer still turns the zoom at release', () => {
    canvas()
    const drag = press(200, 150)
    drag.alt(true)
    drag.commit()
    expect(editor.state.zoom).toBe(0.5)
    const again = press(200, 150, true)
    again.alt(false)
    again.commit()
    expect(editor.state.zoom).toBe(1)
  })

  test('a click doubles the zoom, keeping the point under the pointer', () => {
    canvas()
    const point = under(200, 150)
    press(200, 150).commit()
    expect(editor.state.zoom).toBe(2)
    expect(under(200, 150)).toEqual(point)
  })

  test('an Alt-click halves the zoom about the point, from any level', () => {
    canvas()
    editor.state.zoom = 1.3
    const point = under(200, 150)
    press(200, 150, true).commit()
    expect(editor.state.zoom).toBeCloseTo(0.65)
    expect(under(200, 150).x).toBeCloseTo(point.x)
    expect(under(200, 150).y).toBeCloseTo(point.y)
  })

  test('a drag fills the whole canvas with its box, chrome and all, centred', () => {
    canvas()
    const drag = press(300, 200)
    drag.update(at(100, 100), false)
    expect(editor.state.marquee).toEqual({ x: 100, y: 100, width: 200, height: 100 })
    drag.commit()
    expect(editor.state.marquee).toBeNull()
    expect(editor.state.zoom).toBe(4)
    expect(under(400, 300)).toEqual({ x: 200, y: 150 })
  })

  test('an Alt-drag halves the zoom about the centre of its box', () => {
    canvas()
    const drag = press(100, 100)
    drag.update(at(300, 200), true)
    drag.commit()
    expect(editor.state.zoom).toBe(0.5)
    expect(under(400, 300)).toEqual({ x: 200, y: 150 })
  })

  test('a press that barely moves is a click, and draws no marquee', () => {
    canvas()
    const drag = press(200, 150)
    drag.update(at(201, 151), false)
    expect(editor.state.marquee).toBeNull()
    drag.commit()
    expect(editor.state.zoom).toBe(2)
  })

  test('stops at the maximum zoom', () => {
    canvas()
    editor.state.zoom = 200
    press(200, 150).commit()
    expect(editor.state.zoom).toBe(256)
  })

  test('a cancelled drag leaves the view and clears its marquee', () => {
    canvas()
    const drag = press(100, 100)
    drag.update(at(300, 200), false)
    drag.cancel()
    expect(editor.state.marquee).toBeNull()
    expect(editor.state.zoom).toBe(1)
  })
})

describe('scrubby zoom', () => {
  function pressScrubby(
    sx: number,
    sy: number,
    options?: {
      altKey?: boolean
      zoomSpeed?: () => number
      navigation?: { move: () => void; end: () => void }
      isActive?: () => boolean
    }
  ): DragZoom {
    const drags: DragState[] = []
    startZoomDrag(at(sx, sy), options?.altKey ?? false, editor, (d) => drags.push(d), {
      scrubby: true,
      zoomSpeed: options?.zoomSpeed,
      navigation: options?.navigation,
      isActive: options?.isActive
    })
    const [drag] = drags
    if (drag?.type !== 'zoom') throw new Error('No zoom drag')
    return drag
  }

  test('a click still doubles or halves the zoom about the press point', () => {
    canvas()
    const point = under(200, 150)
    pressScrubby(200, 150).commit()
    expect(editor.state.zoom).toBe(2)
    expect(under(200, 150)).toEqual(point)

    pressScrubby(200, 150, { altKey: true }).commit()
    expect(editor.state.zoom).toBe(1)
    expect(under(200, 150)).toEqual(point)
  })

  test('dragging right zooms in and left zooms out around the press point without a marquee', () => {
    canvas()
    const anchor = under(200, 150)
    const events: string[] = []
    const drag = pressScrubby(200, 150, {
      navigation: {
        move: () => events.push('move'),
        end: () => events.push('end')
      }
    })
    drag.update(at(280, 150), false)
    drag.commit()
    expect(editor.state.marquee).toBeNull()
    expect(editor.state.zoom).toBeCloseTo(2)
    expect(under(200, 150).x).toBeCloseTo(anchor.x)
    expect(under(200, 150).y).toBeCloseTo(anchor.y)
    expect(events).toEqual(['move', 'end'])
  })

  test('scales scrubbing with zoomSpeed and reverses immediately after hitting max zoom', () => {
    canvas()
    editor.state.zoom = 200
    const drag = pressScrubby(200, 150, { zoomSpeed: () => 2 })
    // Push well past the 256× max zoom cap.
    drag.update(at(500, 150), false)
    drag.commit()
    expect(editor.state.zoom).toBe(256)

    // Starting at max zoom, dragging further right then reversing left zooms out immediately,
    // even when both pointer updates arrive before a single requestAnimationFrame flush.
    const origRaf = globalThis.requestAnimationFrame
    const origCancelRaf = globalThis.cancelAnimationFrame
    const queue: FrameRequestCallback[] = []
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      queue.push(cb)
      return queue.length
    }) as typeof requestAnimationFrame
    globalThis.cancelAnimationFrame = (() => undefined) as typeof cancelAnimationFrame
    try {
      const clamped = pressScrubby(200, 150)
      clamped.update(at(400, 150), false)
      clamped.update(at(320, 150), false)
      for (const cb of queue.splice(0)) cb(16)
      clamped.commit()
      expect(editor.state.zoom).toBeCloseTo(128)
    } finally {
      globalThis.requestAnimationFrame = origRaf
      globalThis.cancelAnimationFrame = origCancelRaf
    }
  })

  test('cancelling a scrubby drag restores the original viewport only while active', () => {
    canvas()
    editor.state.zoom = 1.5
    editor.state.panX = 40
    editor.state.panY = -20
    const events: string[] = []
    const drag = pressScrubby(200, 150, {
      navigation: {
        move: () => events.push('move'),
        end: () => events.push('end')
      }
    })
    drag.update(at(320, 150), false)
    drag.cancel()
    expect(editor.state.zoom).toBeCloseTo(1.5)
    expect(editor.state.panX).toBeCloseTo(40)
    expect(editor.state.panY).toBeCloseTo(-20)
    expect(events.at(-1)).toBe('end')

    // If the pane is already deactivated before cleanup runs, cancel ends navigation without
    // clobbering the newly active pane's viewport.
    let active = true
    const inactiveEvents: string[] = []
    const paneDrag = pressScrubby(200, 150, {
      isActive: () => active,
      navigation: {
        move: () => inactiveEvents.push('move'),
        end: () => inactiveEvents.push('end')
      }
    })
    paneDrag.update(at(280, 150), false)
    active = false
    editor.state.zoom = 4
    editor.state.panX = 99
    paneDrag.cancel()
    expect(editor.state.zoom).toBe(4)
    expect(editor.state.panX).toBe(99)
    expect(inactiveEvents.at(-1)).toBe('end')
  })

  test('switching pages mid-scrub prevents cancel or commit from overwriting the new page viewport', async () => {
    canvas()
    const pageA = editor.state.currentPageId
    const pageB = editor.addPage('Page 2')
    await editor.switchPage(pageA)
    editor.state.zoom = 1.5
    editor.state.panX = 40
    editor.state.panY = -20
    const events: string[] = []
    const drag = pressScrubby(200, 150, {
      navigation: {
        move: () => events.push('move'),
        end: () => events.push('end')
      }
    })
    drag.update(at(320, 150), false)
    await editor.switchPage(pageB)
    editor.state.zoom = 4
    editor.state.panX = 99
    editor.state.panY = 88
    drag.update(at(400, 150), false)
    drag.cancel()
    expect(editor.state.zoom).toBe(4)
    expect(editor.state.panX).toBe(99)
    expect(editor.state.panY).toBe(88)
    expect(events.at(-1)).toBe('end')

    // Committing after a page switch (including a below-threshold press) must also be a no-op.
    await editor.switchPage(pageA)
    const clickDrag = pressScrubby(200, 150)
    await editor.switchPage(pageB)
    editor.state.zoom = 3
    editor.state.panX = 77
    editor.state.panY = 66
    clickDrag.commit()
    expect(editor.state.zoom).toBe(3)
    expect(editor.state.panX).toBe(77)
    expect(editor.state.panY).toBe(66)
  })
})
