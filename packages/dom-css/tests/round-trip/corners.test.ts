import { describe, expect, test } from 'bun:test'

import { sceneNodeToDesignDocument, type DesignElement } from '@open-pencil/dom-css/export'
import { designDocumentToSceneGraph } from '@open-pencil/dom-css/scene-graph'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { firstLayer } from '@open-pencil/test-support/dom-css'

/** A frame's corners after the CSS export and back: what an HTML import of the export reads. */
function roundTrip(props: Partial<SceneNode>): SceneNode {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const card = graph.createNode('FRAME', page.id, { width: 400, height: 300, ...props })
  const exported = sceneNodeToDesignDocument(graph, card.id).children[0] as DesignElement
  const imported = firstLayer(
    designDocumentToSceneGraph({
      type: 'document',
      children: [{ ...exported, computedStyle: exported.inlineStyle, inlineStyle: undefined }]
    })
  )
  if (!imported) throw new Error('Nothing imported')
  return imported
}

describe('smoothed corners through CSS', () => {
  test('a smoothed corner comes back with its radius and smoothing', () => {
    const layer = roundTrip({ cornerRadius: 40, cornerSmoothing: 0.6 })
    expect(layer.cornerRadius).toBeCloseTo(40, 1)
    expect(layer.cornerSmoothing).toBeCloseTo(0.6, 2)
  })

  test('independent corners come back each with its radius and the one smoothing', () => {
    const layer = roundTrip({
      independentCorners: true,
      topLeftRadius: 40,
      topRightRadius: 0,
      bottomRightRadius: 24,
      bottomLeftRadius: 8,
      cornerSmoothing: 1
    })
    expect(layer.independentCorners).toBe(true)
    expect(layer.cornerSmoothing).toBe(1)
    expect(layer.topLeftRadius).toBeCloseTo(40, 1)
    expect(layer.topRightRadius).toBe(0)
    expect(layer.bottomRightRadius).toBeCloseTo(24, 1)
    expect(layer.bottomLeftRadius).toBeCloseTo(8, 1)
  })

  test('a squircle keyword reads as the smoothing whose superellipse it is', () => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: {
            width: '200px',
            height: '200px',
            'border-radius': '60px',
            'corner-shape': 'squircle'
          },
          children: []
        }
      ]
    })
    const layer = firstLayer(graph)
    expect(layer?.cornerSmoothing).toBe(0.87)
    expect(layer?.cornerRadius).toBeCloseTo(32.89, 1)
  })

  test('a bevel, which Figma cannot draw, stays a plain rounded corner', () => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: {
            width: '200px',
            height: '200px',
            'border-radius': '24px',
            'corner-shape': 'bevel'
          },
          children: []
        }
      ]
    })
    const layer = firstLayer(graph)
    expect(layer?.cornerSmoothing).toBe(0)
    expect(layer?.cornerRadius).toBe(24)
  })
})
