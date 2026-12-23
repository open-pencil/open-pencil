import { describe, expect, test } from 'bun:test'

import {
  sceneNodeToDesignDocument,
  type DesignElement,
  type DesignNode
} from '@open-pencil/dom-css/export'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { Keyframe } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

const at = (time: number, value: number): Keyframe => ({
  time,
  value: { type: 'FLOAT', value },
  easing: easingPreset('LINEAR')
})
const solid = (r: number, g: number, b: number, alpha = 1) => ({
  type: 'SOLID' as const,
  color: { r, g, b, a: alpha },
  opacity: alpha,
  visible: true
})
const line = (r: number, g: number, b: number) => ({
  ...solid(r, g, b),
  weight: 2,
  align: 'CENTER' as const
})
const fading = {
  operation: 'SET' as const,
  keyframes: [at(0, 0.5), at(1, 0)]
}

function element(node: DesignNode | undefined): DesignElement {
  if (node?.type !== 'element') throw new Error('Expected an element')
  return node
}

/** A vector with `fields`, drawn as one path with `pathAttrs`, and its export. */
function exported(
  fields: Partial<SceneNode>,
  pathAttrs: Record<string, string>,
  space: SceneGraph['documentColorSpace'] = 'srgb'
) {
  const graph = new SceneGraph()
  graph.documentColorSpace = space
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
  const shape = graph.createNode('VECTOR', frame.id, { width: 20, height: 20, ...fields })
  const path: DesignElement = {
    type: 'element',
    tagName: 'path',
    attrs: { d: 'M0 0L20 20', ...pathAttrs },
    children: []
  }
  const drawn: DesignElement = { type: 'element', tagName: 'svg', attrs: {}, children: [path] }
  const document = sceneNodeToDesignDocument(graph, shape.id, { vectorElement: () => drawn })
  const svg = element(document.children[0])
  return { svg, path: element(svg.children[0]), keyframes: document.keyframes?.join('\n') ?? '' }
}

describe("a vector's paint and trims in CSS export", () => {
  test('a translucent paint keeps its paint opacity, as the static drawing does', () => {
    const { svg } = exported(
      { fills: [solid(0, 0, 1, 0.5)], keyframeTracks: { 'fills/0/opacity': fading } },
      { fill: '#0000ff', 'fill-opacity': '0.5' }
    )
    expect(svg.inlineStyle?.['fill-opacity']).toBe('0.5')
  })

  test("a Display P3 document's paint stays in its profile", () => {
    const { svg } = exported(
      { fills: [solid(1, 0, 0)], keyframeTracks: { 'fills/0/opacity': fading } },
      { fill: 'color(display-p3 1 0 0)' },
      'display-p3'
    )
    expect(svg.inlineStyle?.fill).toStartWith('color(display-p3 1 0 0')
  })

  test('a fill drawn apart from its stroke still moves its paint to the drawing', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
    const shape = graph.createNode('VECTOR', frame.id, {
      width: 20,
      height: 20,
      fills: [solid(0, 0, 1)],
      strokes: [line(1, 0, 0)],
      keyframeTracks: { 'fills/0/opacity': fading }
    })
    const path = (attrs: Record<string, string>): DesignElement => ({
      type: 'element',
      tagName: 'path',
      attrs: { d: 'M0 0L20 20', ...attrs },
      children: []
    })
    // As Core writes a filled path with fitted dashes: the fill on the whole path, the stroke on
    // the dashes alone.
    const drawn: DesignElement = {
      type: 'element',
      tagName: 'svg',
      attrs: {},
      children: [
        path({ fill: '#0000ff' }),
        path({ fill: 'none', stroke: '#ff0000', 'stroke-width': '2' })
      ]
    }
    const document = sceneNodeToDesignDocument(graph, shape.id, { vectorElement: () => drawn })
    const svg = element(document.children[0])
    const [fill, dashes] = svg.children.map(element)
    expect([svg.inlineStyle?.fill, svg.inlineStyle?.stroke]).toEqual(['#0000FF', '#FF0000'])
    expect(fill.attrs).not.toHaveProperty('fill')
    expect(fill.attrs.stroke).toBe('none')
    expect(dashes.attrs.fill).toBe('none')
    expect(dashes.attrs).not.toHaveProperty('stroke')
    expect(document.keyframes?.join('\n')).toContain('fill-opacity')
  })

  test('a saved stroke outline keeps its paint and draws in full', () => {
    const { path, keyframes } = exported(
      {
        strokes: [line(1, 0, 0)],
        keyframeTracks: { 'strokes/0/opacity': fading, 'motion/trimEnd': fading }
      },
      { fill: '#ff0000', stroke: 'none' }
    )
    expect(path.attrs.fill).toBe('#ff0000')
    expect(path.attrs.pathLength).toBeUndefined()
    expect(keyframes).not.toContain('stroke-dasharray')
  })

  test('a dashed stroke keeps its own dashes, trimmed through a mask', () => {
    const { svg, path, keyframes } = exported(
      { strokes: [line(1, 0, 0)], keyframeTracks: { 'motion/trimEnd': fading } },
      { fill: 'none', stroke: '#ff0000', 'stroke-dasharray': '4 2' }
    )
    expect(path.attrs['stroke-dasharray']).toBe('4 2')
    expect(path.attrs.pathLength).toBeUndefined()
    const mask = svg.children.find(
      (child): child is DesignElement => child.type === 'element' && child.tagName === 'mask'
    )
    expect(path.attrs.mask).toBe(`url(#${mask?.attrs.id})`)
    const shown = element(mask?.children[0])
    expect(shown.attrs).toMatchObject({ d: 'M0 0L20 20', stroke: 'white', pathLength: '1' })
    expect(shown.attrs['stroke-dasharray']).toBeUndefined()
    expect(keyframes).toContain('stroke-dasharray')
  })

  test('a trim whose end passes its start is sampled across the crossing', () => {
    const { path, keyframes } = exported(
      {
        strokes: [line(1, 0, 0)],
        keyframeTracks: {
          'motion/trimStart': { operation: 'SET', keyframes: [at(0, 0.5), at(1, 0.5)] },
          'motion/trimEnd': { operation: 'SET', keyframes: [at(0, 0.25), at(1, 0.75)] }
        }
      },
      { fill: 'none', stroke: '#ff0000' }
    )
    expect(path.attrs.pathLength).toBe('1')
    // Halfway the bounds meet and nothing draws: the stretch is not one ease between its ends.
    expect(keyframes.match(/stroke-dasharray/g)?.length ?? 0).toBeGreaterThan(2)
  })
})

test("an animated vector fill moves the drawing's paint, never a box background", () => {
  const { keyframes } = exported(
    { fills: [solid(0, 0, 1)], keyframeTracks: { 'fills/0/opacity': fading } },
    { fill: '#0000ff' }
  )
  expect(keyframes).toContain('fill-opacity')
  expect(keyframes).not.toContain('background')
})
