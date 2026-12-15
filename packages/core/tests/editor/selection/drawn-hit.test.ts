import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import type { Keyframe, KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

import { drawnPoints } from '#core/editor/selection/drawn-hit'
import { motionAtPlayhead } from '#core/geometry/motion'

const at = (time: number, value: number): Keyframe => ({
  time,
  value: { type: 'FLOAT', value },
  easing: easingPreset('LINEAR')
})
/** A track that moves a layer right by `by` over the first second. */
const slide = (by: number): Record<string, KeyframeTrack> => ({
  'motion/translationX': { operation: 'OFFSET', keyframes: [at(0, 0), at(1, by)] }
})
const fill = [
  { type: 'SOLID' as const, color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
]

/**
 * A 400 × 200 frame at the page's origin holding the layers `build` adds, as its timeline draws
 * them at 1 s, and what a click selects there once the frame is selected, so its layers are open.
 */
function scene(build: (graph: SceneGraph, frameId: string) => void) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const frame = graph.createNode('FRAME', page.id, { width: 400, height: 200 })
  build(graph, frame.id)
  const view = motionAtPlayhead(graph, { frameId: frame.id, time: 1, sceneVersion: 0 })
  const drawn = drawnPoints(graph, view)
  const hit = (x: number, y: number, pad = 0) =>
    graph.hitTestSelectable(x, y, page.id, new Set([frame.id]), { drawn, pad })?.name ?? null
  /** What a ⌘-click reaches: the deepest layer drawn under the point. */
  hit.deep = (x: number, y: number) => graph.hitTestDeep(x, y, page.id, 0, drawn)?.name ?? null
  return hit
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
    // The click's tolerance is in canvas units at the drawn edge, not scaled by the shrink.
    expect(hit(22, 25, 3.5)).toBe('Shrunk')
    expect(hit(26, 25, 3.5)).toBeNull()
  })

  test('take the layer drawn on top where an animated one moves under a still one', () => {
    const hit = scene((graph, frameId) => {
      graph.createNode('RECTANGLE', frameId, {
        name: 'Moving',
        width: 100,
        height: 50,
        fills: fill,
        keyframeTracks: slide(200)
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

  test('find a moved layer whatever now covers the place it rests', () => {
    const hit = scene((graph, frameId) => {
      graph.createNode('RECTANGLE', frameId, {
        name: 'Moving',
        width: 100,
        height: 50,
        fills: fill,
        keyframeTracks: slide(200)
      })
      graph.createNode('RECTANGLE', frameId, { name: 'Cover', width: 100, height: 50, fills: fill })
    })
    expect(hit(250, 25)).toBe('Moving')
    expect(hit(50, 25)).toBe('Cover')
  })

  test('reach what a layer moved away has uncovered', () => {
    const hit = scene((graph, frameId) => {
      graph.createNode('RECTANGLE', frameId, { name: 'Under', width: 100, height: 50, fills: fill })
      graph.createNode('RECTANGLE', frameId, {
        name: 'Moving',
        width: 100,
        height: 50,
        fills: fill,
        keyframeTracks: slide(200)
      })
    })
    expect(hit(50, 25)).toBe('Under')
  })

  test('hit a layer inside a moving one where its own motion draws it', () => {
    const hit = scene((graph, frameId) => {
      const group = graph.createNode('FRAME', frameId, {
        name: 'Parent',
        width: 100,
        height: 100,
        fills: fill,
        keyframeTracks: slide(100)
      })
      graph.createNode('RECTANGLE', group.id, {
        name: 'Child',
        x: 20,
        width: 20,
        height: 20,
        fills: fill,
        keyframeTracks: slide(100)
      })
    })
    expect(hit.deep(125, 10)).toBe('Parent')
    expect(hit.deep(230, 10)).toBe('Child')
  })

  test('hit a layer its timeline moves out of the group holding it', () => {
    const hit = scene((graph, frameId) => {
      const group = graph.createNode('GROUP', frameId, { name: 'Group', width: 100, height: 50 })
      graph.createNode('RECTANGLE', group.id, {
        name: 'Stays',
        width: 100,
        height: 50,
        fills: fill
      })
      graph.createNode('RECTANGLE', group.id, {
        name: 'Leaves',
        x: 20,
        width: 20,
        height: 20,
        fills: fill,
        keyframeTracks: slide(200)
      })
    })
    expect(hit.deep(230, 10)).toBe('Leaves')
  })

  test('hit a still child drawn outside the moving frame that does not clip it', () => {
    const hit = scene((graph, frameId) => {
      const holder = graph.createNode('FRAME', frameId, {
        name: 'Holder',
        width: 50,
        height: 50,
        clipsContent: false,
        keyframeTracks: slide(100)
      })
      graph.createNode('RECTANGLE', holder.id, {
        name: 'Outside',
        x: 80,
        width: 20,
        height: 20,
        fills: fill
      })
    })
    expect(hit.deep(190, 10)).toBe('Outside')
    expect(hit.deep(90, 10)).toBeNull()
  })
})
