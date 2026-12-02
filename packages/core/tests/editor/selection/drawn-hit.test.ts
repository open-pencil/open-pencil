import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { Keyframe } from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

import { drawnHitAt } from '#core/editor/selection/drawn-hit'
import { motionAtPlayhead } from '#core/geometry/motion'

const at = (time: number, value: number): Keyframe => ({
  time,
  value: { type: 'FLOAT', value },
  easing: easingPreset('LINEAR')
})
const fill = [
  { type: 'SOLID' as const, color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
]

/** A frame at the page's origin holding the layers `build` adds, hit at 1 s of its timeline. */
function scene(build: (graph: SceneGraph, frameId: string) => void) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const frame = graph.createNode('FRAME', page.id, { width: 400, height: 200 })
  build(graph, frame.id)
  const view = motionAtPlayhead(graph, { frameId: frame.id, time: 1, sceneVersion: 0 })
  const resting = (point: Vector): SceneNode | null =>
    graph.hitTestSelectable(point.x, point.y, page.id, new Set(), { pad: 0, framesOpen: true })
  return (x: number, y: number) =>
    drawnHitAt(graph, frame.id, view, { x, y }, 0, resting)?.name ?? null
}

describe('clicks on an open Motion timeline', () => {
  test('hit a layer across the width its timeline gives it', () => {
    const hit = scene((graph, frameId) => {
      graph.createNode('RECTANGLE', frameId, {
        name: 'Grown',
        width: 100,
        height: 50,
        fills: fill,
        keyframeTracks: { width: { operation: 'SET', keyframes: [at(0, 100), at(1, 200)] } }
      })
    })
    expect(hit(150, 25)).toBe('Grown')
  })

  test('miss the part of a layer its timeline has shrunk away', () => {
    const hit = scene((graph, frameId) => {
      graph.createNode('RECTANGLE', frameId, {
        name: 'Shrunk',
        width: 100,
        height: 50,
        fills: fill,
        keyframeTracks: { width: { operation: 'SET', keyframes: [at(0, 100), at(1, 20)] } }
      })
    })
    expect(hit(75, 25)).not.toBe('Shrunk')
    expect(hit(10, 25)).toBe('Shrunk')
  })

  test('take the layer drawn on top where an animated one moves under a still one', () => {
    const hit = scene((graph, frameId) => {
      graph.createNode('RECTANGLE', frameId, {
        name: 'Moving',
        width: 100,
        height: 50,
        fills: fill,
        keyframeTracks: {
          'motion/translationX': { operation: 'OFFSET', keyframes: [at(0, 0), at(1, 200)] }
        }
      })
      graph.createNode('RECTANGLE', frameId, {
        name: 'Still',
        x: 200,
        width: 100,
        height: 50,
        fills: fill
      })
    })
    expect(hit(250, 25)).toBe('Still')
  })
})
