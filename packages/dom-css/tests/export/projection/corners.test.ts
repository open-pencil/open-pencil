import { describe, expect, test } from 'bun:test'

import {
  sceneNodeToDesignDocument,
  type DesignElement,
  type DesignNode
} from '@open-pencil/dom-css/export'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

function element(node: DesignNode | undefined): DesignElement {
  if (node?.type !== 'element') throw new Error('Expected an element')
  return node
}

function exported(props: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const card = graph.createNode('FRAME', page.id, { width: 400, height: 300, ...props })
  return element(sceneNodeToDesignDocument(graph, card.id).children[0]).inlineStyle ?? {}
}

describe('smoothed corners', () => {
  test('a corner without smoothing keeps its plain radius and no corner shape', () => {
    const style = exported({ cornerRadius: 24 })
    expect(style['border-radius']).toBe('24px')
    expect(style['corner-shape']).toBeUndefined()
  })

  test('Figma’s iOS smoothing widens the radius and draws a superellipse', () => {
    const style = exported({ cornerRadius: 40, cornerSmoothing: 0.6 })
    expect(style['border-radius']).toBe('47.12px')
    expect(style['corner-shape']).toBe('superellipse(1.29)')
  })

  test('slight smoothing stays a plain rounded corner, which draws it as closely', () => {
    const style = exported({ cornerRadius: 40, cornerSmoothing: 0.2 })
    expect(style['border-radius']).toBe('40px')
    expect(style['corner-shape']).toBeUndefined()
  })

  test('smoothing the edges leave no room for draws round, as Figma lowers it', () => {
    // A 60px radius on a 120px side leaves no edge for the smoothing to run along.
    const style = exported({ width: 120, height: 120, cornerRadius: 60, cornerSmoothing: 1 })
    expect(style['border-radius']).toBe('60px')
    expect(style['corner-shape']).toBeUndefined()
  })

  test('independent corners each take their own radius and shape', () => {
    const style = exported({
      independentCorners: true,
      topLeftRadius: 40,
      topRightRadius: 0,
      bottomRightRadius: 40,
      bottomLeftRadius: 8,
      cornerSmoothing: 1
    })
    expect(style).toMatchObject({
      'border-top-left-radius': '83.84px',
      'border-bottom-right-radius': '83.84px',
      'border-bottom-left-radius': '16.77px',
      'corner-shape': 'superellipse(2.203) round superellipse(2.203) superellipse(2.203)'
    })
    expect(style['border-top-right-radius']).toBeUndefined()
  })
})
