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
