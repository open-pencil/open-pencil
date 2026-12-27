import { describe, expect, test } from 'bun:test'

import {
  float,
  keyframes,
  layerNamed,
  lottieOf,
  moved,
  newFrame,
  solid,
  track
} from '#core-tests/helpers/lottie'

import { SceneGraph } from '@open-pencil/scene-graph'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

describe('timing', () => {
  test('a keyframe pair becomes a keyframe pair that eases as the track does', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const curve = { easing: 'CUSTOM_CUBIC' as const, bezier: { x1: 0.3, y1: 0.1, x2: 0.2, y2: 1 } }
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: { 'motion/translationX': track(float(0), float(80), curve) }
    })
    const { animation, warnings } = await lottieOf(graph, frame.id)
    expect(warnings).toEqual([])
    // A timeline that plays once runs a frame longer, so players stop on its last moment.
    expect(animation).toMatchObject({ fr: 60, ip: 0, op: 61, w: 120, h: 80 })
    const [start, end, ...rest] = keyframes(layerNamed(animation, 'Square').ks.p)
    expect(rest).toEqual([])
    expect(start).toMatchObject({ t: 0, o: { x: 0.3, y: 0.1 }, i: { x: 0.2, y: 1 } })
    expect(end.t).toBe(60)
    expect(moved(start, end)).toEqual([80, 0])
  })

  test('fields eased differently in one stretch ease each dimension by its own curve', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: {
        'motion/translationX': track(float(0), float(80), easingPreset('EASE_IN')),
        'motion/translationY': track(float(0), float(40), easingPreset('OUT_CUBIC'))
      }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const [first] = keyframes(layerNamed(animation, 'Square').ks.p)
    expect(first.o).toEqual({ x: [0.42, 0], y: [0, 0] })
    expect(first.i).toEqual({ x: [1, 0.58], y: [1, 1] })
  })

  test('a spring is sampled, keeping only the samples its curve needs', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: {
        'motion/translationX': track(float(0), float(80), easingPreset('SPRING_PRESET_ONE'))
      }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const position = keyframes(layerNamed(animation, 'Square').ks.p)
    expect(position.length).toBeGreaterThan(4)
    expect(position.length).toBeLessThan(31)
    expect(moved(position[0], expectDefined(position.at(-1)))).toEqual([80, 0])
  })

  test('a hold keeps its value until the stretch ends', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: { opacity: track(float(1), float(0), easingPreset('HOLD')) }
    })
    const { animation } = await lottieOf(graph, frame.id)
    expect(keyframes(layerNamed(animation, 'Square').ks.o)).toEqual([
      { t: 0, s: [100], h: 1 },
      { t: 60, s: [0] }
    ])
  })

  test('a layer that turns past a whole turn keeps every turn', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: { 'motion/rotation': track(float(0), float(-720)) }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const turn = keyframes(layerNamed(animation, 'Square').ks.r)
    expect(turn.map((key) => key.s)).toEqual([[0], [720]])
  })
})
