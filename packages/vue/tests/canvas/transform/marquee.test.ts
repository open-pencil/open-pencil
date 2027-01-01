import { describe, expect, test } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import { openTestEditor } from '@open-pencil/test-support/editor'

import { handleMarqueeMove } from '#vue/canvas/transform/marquee'
import { getHitHandleByMatrix } from '#vue/shared/input/geometry'

let editor: Editor

function marquee(from: [number, number], to: [number, number], containerId?: string) {
  editor.clearSelection()
  handleMarqueeMove(
    editor,
    { type: 'marquee', startX: from[0], startY: from[1], containerId, selectsSection: true },
    ...to
  )
  return [...editor.state.selectedIds]
}

describe('marquee selection', () => {
  test('on the page, encloses a rotated frame by its drawn bounds', () => {
    editor = openTestEditor()
    const page = editor.state.currentPageId
    // 200×100 turned a quarter about its center: drawn at x 50…150, y −50…150.
    const frame = editor.graph.createNode('FRAME', page, { width: 200, height: 100, rotation: 90 })
    editor.graph.createNode('RECTANGLE', frame.id, { width: 20, height: 20 })
    expect(marquee([-10, -10], [210, 110])).toEqual([])
    expect(marquee([40, -60], [160, 160])).toEqual([frame.id])
  })

  test('takes a tilted layer by what it draws, and shows it no resize handles', () => {
    editor = openTestEditor()
    // 200 wide and turned 60° about its centre: drawn from x 50 to 150.
    const card = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      width: 200,
      height: 100,
      transform3d: {
        type: 'FIXED_ORDER',
        translateZ: 0,
        rotateX: 0,
        rotateY: 60,
        rotateZ: 0,
        backfaceVisible: true,
        visible: true
      }
    })
    expect(marquee([-10, 10], [40, 90])).toEqual([])
    expect(marquee([-10, 10], [60, 90])).toEqual([card.id])
    const handleAt = (x: number) => getHitHandleByMatrix(x, 0, card, editor.graph)
    expect([handleAt(0), handleAt(50)]).toEqual([null, null])
    editor.graph.updateNode(card.id, { transform3d: null })
    expect(handleAt(0)?.handle).toBe('nw')
  })

  test('inside a rotated frame, selects the children the marquee touches on the canvas', () => {
    editor = openTestEditor()
    const page = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', page, { width: 200, height: 100, rotation: 90 })
    // Local (150…180, 40…60) is drawn near the bottom of the turned frame, around y 100…130.
    const child = editor.graph.createNode('RECTANGLE', frame.id, {
      x: 150,
      y: 40,
      width: 30,
      height: 20
    })
    expect(marquee([60, 90], [140, 140], frame.id)).toEqual([child.id])
    expect(marquee([60, -40], [140, 0], frame.id)).toEqual([])
  })
})
