import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import {
  createSceneGeometry,
  hitTestQuickAddHandles,
  quickAddHandles
} from '@open-pencil/core/geometry'

describe('quick-add handles', () => {
  test('stay a fixed distance from the selected shape at any zoom', () => {
    const editor = createEditor()
    const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      x: 100,
      y: 200,
      width: 100,
      height: 60
    })
    const handles = quickAddHandles(editor.graph, node, { panX: 0, panY: 0, zoom: 2 })
    expect(handles).toContainEqual({ side: 'RIGHT', point: { x: 420, y: 460 } })
    expect(handles).toContainEqual({ side: 'TOP', point: { x: 300, y: 380 } })
    editor.dispose()
  })

  test('follow the size a timeline draws the shape at', () => {
    const editor = createEditor()
    const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      width: 100,
      height: 60
    })
    const transform = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }
    const motion = new Map([[node.id, { fields: { width: 200 }, transform }]])
    const geometry = createSceneGeometry(editor.graph, null, motion)
    const drawn = geometry.node(node)
    expect(drawn.width).toBeGreaterThan(100)
    const handles = quickAddHandles(editor.graph, node, { panX: 0, panY: 0, zoom: 1 }, geometry)
    const at = (side: string) => handles.find((handle) => handle.side === side)?.point
    const edge = geometry.toWorld(node, { x: drawn.width, y: drawn.height / 2 })
    expect(at('RIGHT')?.x).toBeCloseTo(edge.x + 20)
    editor.dispose()
  })

  test('turn into an arrow near the pointer and take a press only on it', () => {
    const editor = createEditor()
    const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      width: 100,
      height: 60
    })
    const handles = quickAddHandles(editor.graph, node, { panX: 0, panY: 0, zoom: 1 })
    expect(hitTestQuickAddHandles(handles, { x: 130, y: 30 })).toEqual({
      side: 'RIGHT',
      active: true
    })
    expect(hitTestQuickAddHandles(handles, { x: 150, y: 30 })).toEqual({
      side: 'RIGHT',
      active: false
    })
    expect(hitTestQuickAddHandles(handles, { x: 170, y: 30 })).toBeNull()
    editor.dispose()
  })
})
