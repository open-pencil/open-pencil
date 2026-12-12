import { describe, expect, test } from 'bun:test'

import {
  allLayers,
  float,
  keyframes,
  layerNamed,
  lottieOf,
  newFrame,
  solid,
  track
} from '#core-tests/helpers/lottie'

import { SceneGraph } from '@open-pencil/scene-graph'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { maxOf, minOf } from '@open-pencil/std/arrays'
import { expectDefined } from '@open-pencil/test-support/assert'

import { IORegistry, BUILTIN_IO_FORMATS } from '#core/io'

describe('structure', () => {
  test('a frame with children is a composition clipped to its outline', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { cornerRadius: 12, clipsContent: true })
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)]
    })
    const { animation } = await lottieOf(graph, frame.id)
    const [root] = animation.layers
    expect(root).toMatchObject({ ty: 0, hasMask: true })
    expect(root.ty === 0 && root.masksProperties?.[0].mode).toBe('a')
  })

  test('a looping timeline ends where it starts over, without its end frame', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, {
      timeline: { duration: 1, autoplay: true, loop: true, muted: false }
    })
    graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10, fills: [solid(0, 0, 0)] })
    const { animation } = await lottieOf(graph, frame.id)
    expect(animation.op).toBe(60)
    expect(allLayers(animation).every((layer) => layer.op === 60)).toBe(true)
  })

  test('what Lottie cannot draw is left out and reported', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Shadowed',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      blendMode: 'MULTIPLY',
      effects: [
        {
          type: 'INNER_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.5 },
          offset: { x: 0, y: 2 },
          radius: 4,
          spread: 0,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    })
    const { warnings } = await lottieOf(graph, frame.id)
    expect(warnings.map((warning) => warning.code).toSorted()).toEqual([
      'unsupported-effect',
      'unsupported-feature'
    ])
  })
})

test('the Lottie format exports a layer as Lottie JSON', async () => {
  const graph = new SceneGraph()
  const frame = newFrame(graph)
  graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10, fills: [solid(0, 0, 0)] })
  const io = new IORegistry(BUILTIN_IO_FORMATS)
  const result = await io.exportContent('lottie', {
    graph,
    target: { scope: 'node', nodeId: frame.id }
  })
  expect(result).toMatchObject({
    format: 'lottie',
    extension: 'json',
    mimeType: 'application/json'
  })
  expect(typeof result.data).toBe('string')
  expect(JSON.parse(String(result.data))).toMatchObject({ w: 120, h: 80, fr: 60, op: 61 })
})

describe('what used to come out wrong', () => {
  test('tracks that cancel out at their ends still move the layer between them', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: {
        'motion/translation': track(
          { type: 'VECTOR', value: { x: 0, y: 0 } },
          { type: 'VECTOR', value: { x: 40, y: 0 } },
          easingPreset('EASE_IN')
        ),
        'motion/translationX': track(float(0), float(-40))
      }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const position = keyframes(layerNamed(animation, 'Square').ks.p)
    expect(position.length).toBeGreaterThan(2)
    expect(position.some((key) => key.s[0] !== position[0].s[0])).toBe(true)
  })

  test('a layer inside a frame plays on the frame’s timeline', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, {
      timeline: { duration: 5, autoplay: true, loop: false, muted: false }
    })
    const square = graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: { 'motion/translationX': track(float(0), float(80), undefined, [0, 4]) }
    })
    const { animation } = await lottieOf(graph, square.id)
    expect(animation.op).toBe(301)
    expect(keyframes(animation.layers[0].ks.p).map((key) => key.t)).toContain(240)
  })

  test('a page is no layer to export', async () => {
    const graph = new SceneGraph()
    newFrame(graph)
    const io = new IORegistry(BUILTIN_IO_FORMATS)
    const nodeId = graph.getPages()[0].id
    expect(
      io.exportContent('lottie', { graph, target: { scope: 'node', nodeId } })
    ).rejects.toThrow('not a page')
  })

  test('a shadow swinging past straight down keeps turning, without a whole turn back', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Shadowed',
      width: 20,
      height: 20,
      fills: [solid(0.3, 0.3, 0.9)],
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.5 },
          offset: { x: -1, y: 8 },
          radius: 4,
          spread: 0,
          visible: true,
          blendMode: 'NORMAL'
        }
      ],
      keyframeTracks: { 'effects/0/offsetX': track(float(-1), float(1)) }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const direction = expectDefined(layerNamed(animation, 'Shadowed').ef?.[0].ef[2].v)
    const turns =
      direction.a === 1 ? direction.k.map((key) => Number(key.s[0])) : [Number(direction.k)]
    expect(maxOf(turns) - minOf(turns)).toBeLessThan(20)
  })

  test('a shadow that spreads only as it plays is reported', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      width: 20,
      height: 20,
      fills: [solid(0.3, 0.3, 0.9)],
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.5 },
          offset: { x: 0, y: 4 },
          radius: 4,
          spread: 0,
          visible: true,
          blendMode: 'NORMAL'
        }
      ],
      keyframeTracks: { 'effects/0/spread': track(float(0), float(8)) }
    })
    const { warnings } = await lottieOf(graph, frame.id)
    expect(warnings.map((warning) => warning.message)).toEqual([
      'DROP_SHADOW is drawn without its spread.'
    ])
  })

  test('a layer turned and scaled from nothing keeps its turn throughout', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      x: 40,
      y: 20,
      width: 20,
      height: 20,
      fills: [solid(0, 0, 0)],
      keyframeTracks: {
        'motion/rotation': track(float(45), float(45)),
        'motion/scaleX': track(float(0), float(1))
      }
    })
    const { animation } = await lottieOf(graph, frame.id)
    // One turn throughout: Lottie turns clockwise, as the timeline's turn reads on screen.
    const rotation = layerNamed(animation, 'Square').ks.r
    expect(rotation.a).toBe(0)
    expect(rotation.a === 0 && rotation.k).toBeCloseTo(-45, 6)
  })
})
