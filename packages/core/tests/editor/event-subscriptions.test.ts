import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'

describe('editor event subscriptions', () => {
  test('stopping one subscription keeps another subscription of the same handler', () => {
    const editor = createEditor()
    try {
      const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId)
      const angles: Array<number | null> = []
      const handler = (preview: { angle: number } | null) => angles.push(preview?.angle ?? null)
      const stopFirst = editor.onEditorEvent('rotation:preview-changed', handler)
      const stopSecond = editor.onEditorEvent('rotation:preview-changed', handler)

      stopFirst()
      stopFirst()
      editor.setRotationPreview({ nodeId: node.id, angle: 40 })
      expect(angles).toEqual([40])

      stopSecond()
      editor.setRotationPreview(null)
      expect(angles).toEqual([40])
    } finally {
      editor.dispose()
    }
  })
})
