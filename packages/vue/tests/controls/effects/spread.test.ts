import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import type { Fill, NodeType, SceneNode } from '@open-pencil/scene-graph'

import { selectionSpreadBlocker, spreadBlockerLabel } from '#vue/controls/effects/helpers'

const visibleFill: Fill = {
  type: 'SOLID',
  color: { r: 1, g: 1, b: 1, a: 1 },
  opacity: 1,
  visible: true
}

// Figma desktop, live: which layers its Spread field is enabled for, and why it is not.
describe('Spread field', () => {
  function withNodes(
    run: (create: (type: NodeType, props?: Partial<SceneNode>) => SceneNode) => void
  ) {
    const editor = createEditor()
    try {
      run((type, props = {}) => editor.graph.createNode(type, editor.state.currentPageId, props))
    } finally {
      editor.dispose()
    }
  }

  test('rectangles, ellipses, and filled frames that clip spread their shadows', () => {
    withNodes((create) => {
      expect(selectionSpreadBlocker([create('RECTANGLE')])).toBeNull()
      expect(selectionSpreadBlocker([create('ELLIPSE')])).toBeNull()
      expect(
        selectionSpreadBlocker([create('FRAME', { clipsContent: true, fills: [visibleFill] })])
      ).toBeNull()
    })
  })

  test('text, vectors, stars, polygons, lines, and booleans never do', () => {
    withNodes((create) => {
      for (const type of [
        'TEXT',
        'VECTOR',
        'STAR',
        'POLYGON',
        'LINE',
        'BOOLEAN_OPERATION'
      ] as const)
        expect(selectionSpreadBlocker([create(type)])).toBe('type')
    })
  })

  test('a frame needs a visible fill, then clip content', () => {
    withNodes((create) => {
      expect(selectionSpreadBlocker([create('FRAME', { clipsContent: true, fills: [] })])).toBe(
        'fill'
      )
      expect(
        selectionSpreadBlocker([
          create('FRAME', { clipsContent: true, fills: [{ ...visibleFill, visible: false }] })
        ])
      ).toBe('fill')
      expect(selectionSpreadBlocker([create('GROUP')])).toBe('fill')
      expect(
        selectionSpreadBlocker([create('FRAME', { clipsContent: false, fills: [visibleFill] })])
      ).toBe('clip')
    })
  })

  test('one selected layer that ignores spread disables the field for all', () => {
    withNodes((create) => {
      expect(selectionSpreadBlocker([create('RECTANGLE'), create('TEXT')])).toBe('type')
    })
  })

  test('each reason reads as Figma words it', () => {
    expect(spreadBlockerLabel(null)).toBeNull()
    expect(spreadBlockerLabel('type')).toBe(
      'Spread is only supported for rectangles, ellipses, frames, and components'
    )
    expect(spreadBlockerLabel('fill')).toBe(
      'Spread is only supported for frames or components with visible fill paints'
    )
    expect(spreadBlockerLabel('clip')).toBe(
      'Spread is only supported for frames or components when “Clip content” is on'
    )
  })
})
