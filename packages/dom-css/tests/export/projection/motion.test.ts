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

  test('a layer without motion exports as before', () => {
    const { document, style } = exported({})
    expect(document.keyframes).toBeUndefined()
    expect(style.animation).toBeUndefined()
  })
})
