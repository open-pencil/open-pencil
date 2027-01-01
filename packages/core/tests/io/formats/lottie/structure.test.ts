import { describe, expect, test } from 'bun:test'

import {
  allLayers,
  expectDrawnAlike,
  float,
  keyframes,
  layerNamed,
  lottieOf,
  mismatch,
  newFrame,
  shadedPNG,
  solid,
  track
} from '#core-tests/helpers/lottie'

import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { NO_TURN } from '@open-pencil/scene-graph/transform3d'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { maxOf, minOf } from '@open-pencil/std/arrays'
import { expectDefined } from '@open-pencil/test-support/assert'

import { IORegistry, BUILTIN_IO_FORMATS } from '#core/io'
import { exportLottieDocument } from '#core/io/formats/lottie'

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

  test('a layer turned in 3D, at rest or by its timeline, is reported as drawn flat', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const box = { width: 20, height: 20, fills: [solid(0, 0, 0)] }
    graph.createNode('RECTANGLE', frame.id, {
      ...box,
      name: 'At rest',
      transform3d: { ...NO_TURN, rotateY: 40, backfaceVisible: true, visible: true }
    })
    graph.createNode('RECTANGLE', frame.id, {
      ...box,
      name: 'Turning',
      keyframeTracks: { 'motion/rotationY': track(float(0), float(90)) }
    })
    const { warnings } = await lottieOf(graph, frame.id)
    expect(warnings.map((warning) => 'feature' in warning && warning.feature)).toEqual([
      '3D transform',
      '3D transform'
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

describe('what came out wrong in review, round two', () => {
  test('a timeline that ends between two frames runs to the frame after', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, {
      timeline: { duration: 1.01, autoplay: true, loop: false, muted: false }
    })
    graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10, fills: [solid(0, 0, 0)] })
    const { animation } = await lottieOf(graph, frame.id)
    expect(animation.op).toBe(62)
  })

  test('a frame of a fractional size is an animation of whole pixels', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 120.5, height: 80.25 })
    graph.createNode('RECTANGLE', frame.id, {
      x: 0.5,
      width: 10.3,
      height: 10,
      fills: [solid(0, 0, 0)],
      strokes: [{ ...solid(0, 0, 1), weight: 1.5, align: 'OUTSIDE' }]
    })
    // `lottieOf` holds the export to the Lottie schema, which wants whole-pixel sizes.
    const { animation } = await lottieOf(graph, frame.id)
    expect(animation).toMatchObject({ w: 121, h: 81 })
  })

  test('a hidden stroke stays hidden while a track changes its weight', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Box',
      width: 20,
      height: 20,
      fills: [solid(0.5, 0.5, 0.5)],
      strokes: [{ ...solid(0, 0, 0), visible: false, weight: 2, align: 'INSIDE' }],
      keyframeTracks: { strokeWeight: track(float(2), float(6)) }
    })
    expectDrawnAlike(await mismatch(graph, frame.id, [0, 0.5, 1]))
  })

  test('a path that gains a vertex as its corner rounds is reported, not eased', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const straight = { tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
    graph.createNode('VECTOR', frame.id, {
      name: 'Elbow',
      width: 40,
      height: 40,
      strokes: [{ ...solid(0, 0, 0), weight: 2, align: 'CENTER' }],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 40 },
          { x: 0, y: 0 },
          { x: 40, y: 0 }
        ],
        segments: [
          { start: 0, end: 1, ...straight },
          { start: 1, end: 2, ...straight }
        ],
        regions: []
      },
      keyframeTracks: { cornerRadius: track(float(0), float(12)) }
    })
    const { warnings } = await lottieOf(graph, frame.id)
    expect(warnings.map((warning) => 'feature' in warning && warning.feature)).toContain(
      'shape change'
    )
  })

  test('a spring that drops a vertex as it overshoots holds the shape before it changes', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const straight = { tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
    graph.createNode('VECTOR', frame.id, {
      name: 'Elbow',
      width: 40,
      height: 40,
      cornerRadius: 12,
      strokes: [{ ...solid(0, 0, 0), weight: 2, align: 'CENTER' }],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 40 },
          { x: 0, y: 0 },
          { x: 40, y: 0 }
        ],
        segments: [
          { start: 0, end: 1, ...straight },
          { start: 1, end: 2, ...straight }
        ],
        regions: []
      },
      keyframeTracks: {
        cornerRadius: track(float(12), float(1), easingPreset('SPRING_PRESET_ONE'))
      }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const elbow = layerNamed(animation, 'Elbow')
    const items =
      elbow.ty === 4 ? elbow.shapes.flatMap((shape) => (shape.ty === 'gr' ? shape.it : [])) : []
    const path = expectDefined(items.find((item) => item.ty === 'sh' && item.ks.a === 1))
    const keys = path.ty === 'sh' && path.ks.a === 1 ? path.ks.k : []
    expect(keys.length).toBeGreaterThan(2)
    // Every key that a contour of another vertex count follows holds until it.
    for (const [index, key] of keys.slice(0, -1).entries())
      if (key.s[0].v.length !== keys[index + 1].s[0].v.length) expect(key.h).toBe(1)
  })

  test('text whose letters show an image is drawn with it', async () => {
    const graph = new SceneGraph()
    const bytes = await shadedPNG(20, 20)
    const hash = computeImageHash(bytes)
    graph.images.set(hash, bytes)
    const frame = newFrame(graph, { width: 120, height: 60, clipsContent: true })
    const image: Fill = {
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: hash,
      imageScaleMode: 'FILL'
    }
    graph.createNode('TEXT', frame.id, {
      name: 'Title',
      x: 10,
      y: 10,
      text: 'AB',
      fontFamily: 'Inter',
      fontSize: 32,
      textAutoResize: 'WIDTH_AND_HEIGHT',
      fills: [solid(0.1, 0.1, 0.1)],
      styleRuns: [{ start: 1, length: 1, style: { fills: [image] } }]
    })
    const { animation } = expectDefined(await exportLottieDocument(graph, frame.id))
    expect(layerNamed(animation, 'Title').ty).toBe(0)
    expect(animation.assets.some((asset) => 'p' in asset)).toBe(true)
  })
})
