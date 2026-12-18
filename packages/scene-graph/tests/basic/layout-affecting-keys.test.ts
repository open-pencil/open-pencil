import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { LAYOUT_AFFECTING_KEYS } from '@open-pencil/scene-graph/fields'

describe('LAYOUT_AFFECTING_KEYS membership', () => {
  test('contains all direct transform properties', () => {
    const keys = LAYOUT_AFFECTING_KEYS
    for (const k of ['x', 'y', 'width', 'height', 'rotation', 'flipX', 'flipY']) {
      expect(keys.has(k)).toBe(true)
    }
  })

  test('contains all auto-layout properties', () => {
    const keys = LAYOUT_AFFECTING_KEYS
    for (const k of [
      'layoutMode',
      'layoutDirection',
      'itemSpacing',
      'counterAxisSpacing',
      'paddingLeft',
      'paddingRight',
      'paddingTop',
      'paddingBottom',
      'primaryAxisAlign',
      'counterAxisAlign',
      'counterAxisAlignContent',
      'layoutWrap',
      'primaryAxisSizing',
      'counterAxisSizing',
      'layoutPositioning',
      'layoutGrow',
      'layoutAlignSelf',
      'strokesIncludedInLayout',
      'shrinksPastPadding'
    ]) {
      expect(keys.has(k)).toBe(true)
    }
  })

  test('contains grid and sizing constraint properties', () => {
    const keys = LAYOUT_AFFECTING_KEYS
    for (const k of [
      'gridTemplateColumns',
      'gridTemplateRows',
      'gridColumnGap',
      'gridRowGap',
      'gridPosition',
      'minWidth',
      'maxWidth',
      'minHeight',
      'maxHeight',
      'targetAspectRatio',
      'relativeWidth',
      'relativeHeight'
    ]) {
      expect(keys.has(k)).toBe(true)
    }
  })

  test('does NOT contain visual-only properties', () => {
    const keys = LAYOUT_AFFECTING_KEYS
    for (const k of ['fills', 'strokes', 'effects', 'opacity', 'visible', 'name', 'pluginData']) {
      expect(keys.has(k)).toBe(false)
    }
  })

  test('a new skew moves what the layer holds, whose place was already read', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 100, height: 100 })
    const child = graph.createNode('RECTANGLE', frame.id, { x: 10, width: 20, height: 20 })
    const before = graph.getAbsolutePosition(child.id)
    graph.updateNode(frame.id, { skew: 30 })
    expect(graph.getAbsolutePosition(child.id)).not.toEqual(before)
  })
})
