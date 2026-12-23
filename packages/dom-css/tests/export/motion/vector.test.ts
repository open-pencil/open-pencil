import { describe, expect, test } from 'bun:test'

import {
  sceneNodeToDesignDocument,
  type DesignElement,
  type DesignNode,
  type DrawingPaintValues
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

function shape(tagName: string, attrs: Record<string, string>, ...children: DesignElement[]) {
  return { type: 'element' as const, tagName, attrs, children }
}

/**
 * A vector with `fields` and its export, drawn as `draw` draws it: given the paint values to write
 * for the layer's paint, or none for a still drawing.
 */
function exportedWith(
  fields: Partial<SceneNode>,
  draw: (paints: DrawingPaintValues) => DesignElement[],
  space: SceneGraph['documentColorSpace'] = 'srgb'
) {
  const graph = new SceneGraph()
  graph.documentColorSpace = space
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
  const layer = graph.createNode('VECTOR', frame.id, { width: 20, height: 20, ...fields })
  const document = sceneNodeToDesignDocument(graph, layer.id, {
    vectorElement: (_graph, _node, paints) => shape('svg', {}, ...draw(paints ?? {}))
  })
  const svg = element(document.children[0])
  return { svg, keyframes: document.keyframes?.join('\n') ?? '' }
}

/**
 * A vector with `fields`, drawn as one path with `pathAttrs`, its paint written as the export
 * asks, and its export.
 */
function exported(
  fields: Partial<SceneNode>,
  pathAttrs: Record<string, string>,
  space: SceneGraph['documentColorSpace'] = 'srgb'
) {
  const drawn = exportedWith(
    fields,
    (paints) => {
      const painted = Object.entries(paints).filter(([name]) => name.split('-')[0] in pathAttrs)
      return [shape('path', { d: 'M0 0L20 20', ...pathAttrs, ...Object.fromEntries(painted) })]
    },
    space
  )
  return { ...drawn, path: element(drawn.svg.children[0]) }
}

describe("a vector's paint and trims in CSS export", () => {
  test('a translucent paint keeps its paint opacity, as the static drawing does', () => {
    const { svg } = exported(
      { fills: [solid(0, 0, 1, 0.5)], keyframeTracks: { 'fills/0/opacity': fading } },
      { fill: '#0000ff', 'fill-opacity': '0.5' }
    )
    expect(svg.inlineStyle?.['--op-paint-fill-opacity']).toBe('0.5')
  })

  test("a Display P3 document's paint stays in its profile", () => {
    const { svg } = exported(
      { fills: [solid(1, 0, 0)], keyframeTracks: { 'fills/0/opacity': fading } },
      { fill: 'color(display-p3 1 0 0)' },
      'display-p3'
    )
    expect(svg.inlineStyle?.['--op-paint-fill']).toStartWith('color(display-p3 1 0 0')
  })

  test('a saved stroke outline is filled with the stroke as it animates, and draws in full', () => {
    const { svg, keyframes } = exportedWith(
      {
        strokes: [line(1, 0, 0)],
        keyframeTracks: { 'strokes/0/opacity': fading, 'motion/trimEnd': fading }
      },
      // As Core draws a saved outline: filled with the stroke's paint, not stroked.
      (paints) => [
        shape('path', {
          d: 'M0 0L20 20',
          fill: paints.stroke ?? '#ff0000',
          'fill-opacity': paints['stroke-opacity'] ?? '1',
          stroke: 'none'
        })
      ]
    )
    const outline = element(svg.children[0])
    expect(outline.inlineStyle?.fill).toBe('var(--op-paint-stroke)')
    expect(outline.attrs.pathLength).toBeUndefined()
    expect(keyframes).toContain('--op-paint-stroke-opacity:')
    expect(keyframes).not.toContain('stroke-dasharray')
  })

  test('heads and caps in the stroke paint follow the stroke, and the fill keeps its own', () => {
    const { svg } = exportedWith(
      {
        fills: [solid(0, 0, 1)],
        strokes: [line(1, 0, 0)],
        keyframeTracks: { 'strokes/0/opacity': fading }
      },
      // A filled path drawn apart from its dashes, under a head in the stroke's colour.
      (paints) => [
        shape('path', { d: 'M0 0L20 20', fill: paints.fill ?? '#0000ff' }),
        shape('path', { d: 'M0 0L20 20', fill: 'none', stroke: paints.stroke ?? '#ff0000' }),
        shape('path', { d: 'M18 18L20 20L18 20Z', fill: paints.stroke ?? '#ff0000' })
      ]
    )
    const [fill, dashes, head] = svg.children.map(element)
    expect(fill.inlineStyle?.fill).toBe('var(--op-paint-fill)')
    expect(dashes.attrs.fill).toBe('none')
    expect(dashes.inlineStyle?.stroke).toBe('var(--op-paint-stroke)')
    expect(head.inlineStyle?.fill).toBe('var(--op-paint-stroke)')
    expect(svg.inlineStyle?.['--op-paint-stroke']).toBe('#FF0000')
  })

  test('a translucent stroke drawn in a group takes its opacity there, once', () => {
    const { svg } = exportedWith(
      {
        strokes: [{ ...line(1, 0, 0), opacity: 0.5 }],
        keyframeTracks: { 'strokes/0/opacity': fading }
      },
      (paints) => [
        shape(
          'g',
          { opacity: paints['stroke-opacity'] ?? '0.5' },
          shape('path', { d: 'M0 0L20 20', fill: 'none', stroke: paints.stroke ?? '#ff0000' }),
          shape('circle', { cx: '0', cy: '0', r: '1', fill: paints.stroke ?? '#ff0000' })
        )
      ]
    )
    const group = element(svg.children[0])
    expect(group.inlineStyle?.opacity).toBe('var(--op-paint-stroke-opacity)')
    expect(group.children.map((child) => element(child).inlineStyle?.['stroke-opacity'])).toEqual([
      undefined,
      undefined
    ])
    expect(svg.inlineStyle?.['--op-paint-stroke-opacity']).toBe('0.5')
  })

  test('a drawing whose renderer keeps its own paint stays still, as it is drawn', () => {
    const { svg, keyframes } = exportedWith(
      { fills: [solid(0, 0, 1)], keyframeTracks: { 'fills/0/opacity': fading } },
      () => [shape('path', { d: 'M0 0L20 20', fill: '#0000ff' })]
    )
    expect(element(svg.children[0]).attrs.fill).toBe('#0000ff')
    expect(keyframes).not.toContain('--op-paint')
  })

  test('a script plays the paint properties by their own names', () => {
    const { svg } = exported(
      { fills: [solid(0, 0, 1)], keyframeTracks: { 'fills/0/opacity': fading } },
      { fill: '#0000ff' }
    )
    expect(Object.keys(svg.motion?.values ?? {})).toEqual(['--op-paint-fill-opacity'])
  })

  test('the paint properties are registered once, to ease between keyframes', () => {
    const { keyframes } = exported(
      { fills: [solid(0, 0, 1)], keyframeTracks: { 'fills/0/opacity': fading } },
      { fill: '#0000ff' }
    )
    expect(keyframes.match(/@property --op-paint-fill-opacity /g)).toHaveLength(1)
    expect(keyframes).toContain("syntax: '<number>'")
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
  expect(keyframes).toContain('--op-paint-fill-opacity:')
  expect(keyframes).not.toContain('background')
})
