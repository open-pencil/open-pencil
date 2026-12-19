import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { quickAddHandles } from '@open-pencil/core/geometry'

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
    expect(handles).toContainEqual({ side: 'RIGHT', point: { x: 440, y: 460 } })
    expect(handles).toContainEqual({ side: 'TOP', point: { x: 300, y: 360 } })
    editor.dispose()
  })
})
