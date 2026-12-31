import { describe, expect, test } from 'bun:test'

import {
  sceneNodeToDesignDocument,
  sceneNodesToTailwindJSX,
  type DesignElement,
  type DesignNode
} from '@open-pencil/dom-css/export'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { Keyframe, KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

function element(node: DesignNode | undefined): DesignElement {
  if (node?.type !== 'element') throw new Error('Expected an element')
  return node
}

const at = (time: number, value: number, easing = easingPreset('LINEAR')): Keyframe => ({
  time,
  value: { type: 'FLOAT', value },
  easing
})
const track = (operation: KeyframeTrack['operation'], ...keyframes: Keyframe[]) => ({
  operation,
  keyframes
})
const fill = [
  { type: 'SOLID' as const, color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }
]

/** A 2 s looping frame holding one rectangle with `fields`, and the rectangle's export. */
function exported(fields: Partial<SceneNode>, timeline?: SceneNode['timeline']) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, { width: 400, height: 200, timeline })
  const card = graph.createNode('RECTANGLE', frame.id, {
    name: 'Card',
    width: 100,
    height: 50,
    fills: fill,
    ...fields
  })
  const document = sceneNodeToDesignDocument(graph, card.id)
  return { graph, card, document, style: element(document.children[0]).inlineStyle ?? {} }
}

describe('motion in CSS export', () => {
  test('a track plays as keyframes over the frame timeline, each stretch eased as keyed', () => {
    const { card, document, style } = exported({
      keyframeTracks: {
        opacity: track('SET', at(0.4, 0), at(1, 1, easingPreset('OUT_CUBIC')))
      }
    })
    const name = `card-${card.id.replace(/[^a-zA-Z0-9]+/g, '-')}`
    expect(style.animation).toBe(`${name} 2s linear infinite both`)
    expect(document.keyframes).toEqual([
      `@keyframes ${name} { 0% { opacity: 0 } ` +
        '20% { opacity: 0; animation-timing-function: ease-out } ' +
        '50% { opacity: 1 } 100% { opacity: 1 } }'
    ])
  })

  test('moves, turns, and scales are the transform properties, the turn with the layer own', () => {
    const { document, style } = exported({
      rotation: 15,
      keyframeTracks: {
        'motion/translationX': track('OFFSET', at(0, 0), at(1, 100)),
        'motion/rotation': track('OFFSET', at(0, 0), at(1, -90)),
        'motion/scaleX': track('SCALE', at(0, 1), at(2, 2))
      }
    })
    // The layer's own turn moves to `rotate`, so a scale goes along its turned sides.
    expect(style.transform).toBeUndefined()
    expect(style.rotate).toBe('15deg')
    const rules = document.keyframes?.join(' ') ?? ''
    expect(rules).toContain('translate: 100px 0px')
    expect(rules).toContain('rotate: 105deg')
    expect(rules).toContain('scale: 2 1')
    expect(style.animation?.split(', ')).toHaveLength(3)
  })

  test('a mirrored layer turns the other way on its own, and as keyed around that', () => {
    const { document, style } = exported({
      rotation: 15,
      flipX: true,
      keyframeTracks: { 'motion/rotation': track('OFFSET', at(0, 0), at(1, -90)) }
    })
    expect(style.rotate).toBe('-15deg')
    expect(style.transform).toBe('scaleX(-1)')
    expect(document.keyframes?.join(' ')).toContain('rotate: 75deg')
  })

  test('tracks writing one property in common share keyframes, sampled where CSS cannot ease', () => {
    const { document, style } = exported({
      keyframeTracks: {
        'motion/translationX': track('OFFSET', at(0, 0), at(1, 100)),
        'motion/translationY': track('OFFSET', at(0, 0), at(0.5, 50), at(1, 0))
      }
    })
    expect(style.animation?.split(', ')).toHaveLength(1)
    const [rule] = document.keyframes ?? []
    expect(rule).toContain('25% { translate: 50px 50px')
    expect(rule).toContain('50% { translate: 100px 0px')
  })

  test('a timeline that plays once, or waits to be started, says so', () => {
    const once = exported(
      { keyframeTracks: { opacity: track('SET', at(0, 0), at(1, 1)) } },
      { duration: 1, autoplay: false, loop: false, muted: false }
    )
    expect(once.style.animation).toMatch(/ 1s linear 1 both paused$/)
  })

  test('Tailwind JSX names the keyframes in a <style> before the layers', () => {
    const { graph, card } = exported({
      keyframeTracks: { opacity: track('SET', at(0, 0), at(1, 1)) }
    })
    const code = sceneNodesToTailwindJSX(graph, [card.id])
    expect(code.startsWith('<style>{"@keyframes card-')).toBe(true)
    expect(code).toContain('animate-[card-')
  })

  test('a property the projection leaves out at its default is that default, not the rest', () => {
    const { document } = exported({
      opacity: 0.5,
      keyframeTracks: { opacity: track('SET', at(0, 0.5), at(1, 1)) }
    })
    expect(document.keyframes?.[0]).toContain('100% { opacity: 1 }')
  })

  test('scales moving together are sampled, as their product eases', () => {
    const { document } = exported({
      keyframeTracks: {
        'motion/scale': {
          operation: 'SCALE',
          keyframes: [
            {
              time: 0,
              value: { type: 'VECTOR', value: { x: 1, y: 1 } },
              easing: easingPreset('LINEAR')
            },
            {
              time: 1,
              value: { type: 'VECTOR', value: { x: 2, y: 2 } },
              easing: easingPreset('LINEAR')
            }
          ]
        },
        'motion/scaleX': track('SCALE', at(0, 1), at(1, 2))
      }
    })
    // Halfway through the stretch, 1.5 × 1.5 along x, not halfway from 1 to 4.
    expect(document.keyframes?.[0]).toContain('25% { scale: 2.25 1.5 }')
  })

  test('scale fields set alike still multiply, so they are sampled', () => {
    const { document } = exported({
      keyframeTracks: {
        'motion/scale': {
          operation: 'SET',
          keyframes: [
            {
              time: 0,
              value: { type: 'VECTOR', value: { x: 1, y: 1 } },
              easing: easingPreset('LINEAR')
            },
            {
              time: 1,
              value: { type: 'VECTOR', value: { x: 2, y: 2 } },
              easing: easingPreset('LINEAR')
            }
          ]
        },
        'motion/scaleX': track('SET', at(0, 1), at(1, 2))
      }
    })
    expect(document.keyframes?.[0]).toContain('25% { scale: 2.25 1.5 }')
  })

  test('a sampled stretch eases as its Easing variable does', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Motion')
    const linear = graph.createVariable(
      'Ease/Even',
      'EASING',
      collection.id,
      easingPreset('LINEAR')
    )
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
    const card = graph.createNode('RECTANGLE', frame.id, {
      width: 100,
      height: 50,
      keyframeTracks: {
        'motion/translationX': {
          operation: 'OFFSET',
          keyframes: [
            at(0, 0),
            { ...at(1, 100, easingPreset('IN_CUBIC')), easingVariableId: linear.id }
          ]
        },
        // A keyframe of the other axis halfway splits the stretch, so it is sampled.
        'motion/translationY': track('OFFSET', at(0, 0), at(0.5, 0), at(1, 0))
      }
    })
    const [rule] = sceneNodeToDesignDocument(graph, card.id).keyframes ?? []
    // Eased straight, its samples reduce to the line, a quarter of the way at a quarter.
    expect(rule).toContain('25% { translate: 50px 0px }')
  })

  test('one side animating out of padding written as one value is that side alone', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'VERTICAL',
      width: 200,
      height: 100,
      paddingTop: 10,
      paddingRight: 10,
      paddingBottom: 10,
      paddingLeft: 10,
      keyframeTracks: { paddingTop: track('SET', at(0, 10), at(1, 20)) }
    })
    const [rule] = sceneNodeToDesignDocument(graph, frame.id).keyframes ?? []
    expect(rule).toContain('50% { padding-top: 20px }')
    expect(rule).not.toContain('padding:')
  })

  test("an Easing variable's token falls back to the curve it gives, not the stored one", () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Motion')
    const variable = graph.createVariable('Ease', 'EASING', collection.id, easingPreset('LINEAR'))
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
    const card = graph.createNode('RECTANGLE', frame.id, {
      width: 100,
      height: 50,
      keyframeTracks: {
        opacity: {
          operation: 'SET',
          keyframes: [
            at(0, 0),
            { ...at(1, 1, easingPreset('IN_CUBIC')), easingVariableId: variable.id }
          ]
        }
      }
    })
    const [rule] = sceneNodeToDesignDocument(graph, card.id).keyframes ?? []
    expect(rule).toContain('animation-timing-function: var(--ease, linear)')
  })

  test("a vector's paint is drawn by its paths, so the box does not animate it", () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
    const shape = graph.createNode('VECTOR', frame.id, {
      width: 20,
      height: 20,
      fills: fill,
      keyframeTracks: {
        'fills/0/color': {
          operation: 'SET',
          keyframes: [
            {
              time: 0,
              value: { type: 'COLOR', value: { r: 0, g: 0, b: 1, a: 1 } },
              easing: easingPreset('LINEAR')
            },
            {
              time: 1,
              value: { type: 'COLOR', value: { r: 1, g: 0, b: 0, a: 1 } },
              easing: easingPreset('LINEAR')
            }
          ]
        }
      }
    })
    const drawn: DesignElement = { type: 'element', tagName: 'svg', attrs: {}, children: [] }
    const document = sceneNodeToDesignDocument(graph, shape.id, { vectorElement: () => drawn })
    expect(document.keyframes).toBeUndefined()
  })

  test('samples a line between their neighbours already draws are left out', () => {
    const { document } = exported({
      keyframeTracks: {
        'motion/translationY': track('OFFSET', at(0, 0), at(1, 100, easingPreset('GENTLE_SPRING'))),
        'motion/translationX': track('OFFSET', at(0, 0), at(0.5, 0), at(1, 0))
      }
    })
    const stops = (document.keyframes?.[0] ?? '').match(/\d+(\.\d+)?% \{/g) ?? []
    // Thirty samples over the second and the timeline's end, fewer where the spring runs straight.
    expect(stops.length).toBeGreaterThan(4)
    expect(stops.length).toBeLessThan(31)
  })

  test('a layer without motion exports as before', () => {
    const { document, style } = exported({})
    expect(document.keyframes).toBeUndefined()
    expect(style.animation).toBeUndefined()
  })
})
