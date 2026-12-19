import { describe, expect, test } from 'bun:test'

import {
  sceneNodeToDesignDocument,
  splitSupported,
  type DesignElement,
  type DesignNode
} from '@open-pencil/dom-css/export'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { easingPreset } from '@open-pencil/scene-graph/variables'

function element(node: DesignNode | undefined): DesignElement {
  if (node?.type !== 'element') throw new Error('Expected an element')
  return node
}

function exportedLayer(props: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const card = graph.createNode('FRAME', page.id, { width: 400, height: 300, ...props })
  return element(sceneNodeToDesignDocument(graph, card.id).children[0])
}

/** A layer's style for every browser, and what only those with `corner-shape` take. */
const exported = (props: Partial<SceneNode>) => splitSupported(exportedLayer(props).inlineStyle)

describe('smoothed corners', () => {
  test('a corner without smoothing is its plain radius in every browser', () => {
    const { plain, supported } = exported({ cornerRadius: 24 })
    expect(plain['border-radius']).toBe('24px')
    expect(supported).toEqual({})
  })

  test('Figma’s iOS smoothing keeps the radius, and is a superellipse where one draws', () => {
    const { plain, supported } = exported({ cornerRadius: 40, cornerSmoothing: 0.6 })
    expect(plain['border-radius']).toBe('40px')
    expect(plain['corner-shape']).toBeUndefined()
    expect(supported).toEqual({
      'border-radius': '47.12px',
      'corner-shape': 'superellipse(1.29)'
    })
  })

  test('slight smoothing stays a plain rounded corner, which draws it as closely', () => {
    const { plain, supported } = exported({ cornerRadius: 40, cornerSmoothing: 0.2 })
    expect(plain['border-radius']).toBe('40px')
    expect(supported).toEqual({})
  })

  test('smoothing the edges leave no room for draws round, as Figma lowers it', () => {
    // A 60px radius on a 120px side leaves no edge for the smoothing to run along.
    const { plain, supported } = exported({
      width: 120,
      height: 120,
      cornerRadius: 60,
      cornerSmoothing: 1
    })
    expect(plain['border-radius']).toBe('60px')
    expect(supported).toEqual({})
  })

  test('independent corners each take their own radius and shape', () => {
    const { plain, supported } = exported({
      independentCorners: true,
      topLeftRadius: 40,
      topRightRadius: 0,
      bottomRightRadius: 40,
      bottomLeftRadius: 8,
      cornerSmoothing: 1
    })
    expect(plain).toMatchObject({
      'border-top-left-radius': '40px',
      'border-bottom-right-radius': '40px',
      'border-bottom-left-radius': '8px'
    })
    expect(supported).toEqual({
      'border-top-left-radius': '83.84px',
      'border-bottom-right-radius': '83.84px',
      'border-bottom-left-radius': '16.77px',
      'corner-shape': 'superellipse(2.203) round superellipse(2.203) superellipse(2.203)'
    })
  })

  test('a blended shadow’s own element takes the shape along with the radius', () => {
    const effects: SceneNode['effects'] = [
      {
        type: 'DROP_SHADOW',
        color: { r: 0, g: 0, b: 0, a: 1 },
        offset: { x: 0, y: 4 },
        radius: 8,
        spread: 0,
        visible: true,
        blendMode: 'MULTIPLY'
      }
    ]
    const carrier = (cornerSmoothing: number) =>
      splitSupported(
        element(exportedLayer({ cornerRadius: 40, cornerSmoothing, effects }).children[0])
          .inlineStyle
      )
    expect(carrier(0.6).plain['border-radius']).toBe('inherit')
    expect(carrier(0.6).supported).toEqual({ 'corner-shape': 'inherit' })
    expect(carrier(0).supported).toEqual({})
  })

  test('a corner whose radius moves stays round, in step with its keyframes', () => {
    const at = (time: number, value: number) => ({
      time,
      value: { type: 'FLOAT' as const, value },
      easing: easingPreset('LINEAR')
    })
    const smoothed = { cornerRadius: 40, cornerSmoothing: 0.6 }
    const moving = (field: string, from: number, to: number) =>
      exported({
        ...smoothed,
        keyframeTracks: { [field]: { operation: 'SET', keyframes: [at(0, from), at(1, to)] } }
      })
    expect(moving('cornerRadius', 40, 80).supported).toEqual({})
    expect(moving('opacity', 0, 1).supported['border-radius']).toBe('47.12px')
  })
})
