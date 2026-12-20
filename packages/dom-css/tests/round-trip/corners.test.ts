import { describe, expect, test } from 'bun:test'

import {
  sceneNodeToDesignDocument,
  splitSupported,
  type DesignElement
} from '@open-pencil/dom-css/export'
import { designDocumentToSceneGraph } from '@open-pencil/dom-css/scene-graph'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { smoothedCorners } from '@open-pencil/scene-graph/paths'
import { firstLayer } from '@open-pencil/test-support/dom-css'

/**
 * A frame's corners after the CSS export and back: what an HTML import of the export reads in a
 * browser with `corner-shape`, or in one without it.
 */
function roundTrip(props: Partial<SceneNode>, supports = true): SceneNode {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const card = graph.createNode('FRAME', page.id, { width: 400, height: 300, ...props })
  const exported = sceneNodeToDesignDocument(graph, card.id).children[0] as DesignElement
  const { plain, supported } = splitSupported(exported.inlineStyle)
  const computedStyle = supports ? { ...plain, ...supported } : plain
  const imported = firstLayer(
    designDocumentToSceneGraph({
      type: 'document',
      children: [{ ...exported, computedStyle, inlineStyle: undefined }]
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

  test('a browser without corner-shape reads the layer’s own radius, round', () => {
    const layer = roundTrip({ cornerRadius: 40, cornerSmoothing: 1 }, false)
    expect(layer.cornerRadius).toBe(40)
    expect(layer.cornerSmoothing).toBe(0)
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

  test('corners Figma shrinks to fit come back at the radii Figma draws them with', () => {
    // On a 100px square a 200px corner leaves its neighbours little room, so Figma draws smaller.
    const props = {
      width: 100,
      height: 100,
      independentCorners: true,
      topLeftRadius: 200,
      topRightRadius: 10,
      bottomRightRadius: 10,
      bottomLeftRadius: 10,
      cornerSmoothing: 1
    }
    const fitted = smoothedCorners({ ...props, cornerRadius: 0 }, 100, 100)
    const layer = roundTrip(props)
    expect(layer.topLeftRadius).toBeCloseTo(fitted.topLeft.radius, 1)
    expect(layer.topRightRadius).toBeCloseTo(fitted.topRight.radius, 1)
    expect(layer.bottomRightRadius).toBeCloseTo(fitted.bottomRight.radius, 1)
    expect(layer.bottomLeftRadius).toBeCloseTo(fitted.bottomLeft.radius, 1)
  })

  test('each corner comes back by its own shape, whichever corner is round', () => {
    // The 90px top right corner takes the room the others would smooth into, so they stay round.
    const layer = roundTrip({
      width: 100,
      height: 100,
      independentCorners: true,
      topLeftRadius: 10,
      topRightRadius: 90,
      bottomRightRadius: 10,
      bottomLeftRadius: 10,
      cornerSmoothing: 1
    })
    expect(layer.cornerSmoothing).toBeGreaterThan(0)
    expect(layer.topLeftRadius).toBeCloseTo(10, 1)
    expect(layer.bottomLeftRadius).toBeCloseTo(10, 1)
  })

  function imported(style: Record<string, string>) {
    return firstLayer(
      designDocumentToSceneGraph({
        type: 'document',
        children: [
          {
            type: 'element',
            tagName: 'div',
            attrs: {},
            computedStyle: { width: '200px', height: '200px', ...style },
            children: []
          }
        ]
      })
    )
  }

  test('a square corner shape, an infinite superellipse, stays a plain rounded corner', () => {
    const layer = imported({ 'border-radius': '24px', 'corner-shape': 'square' })
    expect(layer?.cornerSmoothing).toBe(0)
    expect(layer?.cornerRadius).toBe(24)
  })

  test('a longhand beside the shorthand overrides only its own corner', () => {
    const layer = imported({
      'border-radius': '47.12px',
      'corner-shape': 'superellipse(1.29)',
      'corner-bottom-right-shape': 'superellipse(1.29)'
    })
    expect(layer?.cornerSmoothing).toBe(0.6)
    expect(layer?.cornerRadius).toBeCloseTo(40, 1)
  })
})
