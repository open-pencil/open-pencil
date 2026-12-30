import { describe, expect, test } from 'bun:test'

import {
  allLayers,
  expectDrawnAlike,
  float,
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
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

import { exportLottieDocument } from '#core/io/formats/lottie'

describe('Lottie players draw what the canvas draws', () => {
  const TIMES = [0, 0.25, 0.5, 0.8, 1]

  test('moving, turning, scaling and fading shapes with gradients and strokes', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 160, height: 120, cornerRadius: 16, clipsContent: true })
    graph.createNode('RECTANGLE', frame.id, {
      x: 10,
      y: 20,
      width: 40,
      height: 30,
      cornerRadius: 6,
      fills: [solid(0.9, 0.2, 0.3)],
      strokes: [{ ...solid(0, 0, 0.6), weight: 3, align: 'INSIDE' }],
      keyframeTracks: {
        'motion/translationX': track(float(0), float(90), easingPreset('EASE_IN')),
        'motion/rotation': track(float(0), float(-90), easingPreset('OUT_CUBIC')),
        opacity: track(float(1), float(0.4))
      }
    })
    graph.createNode('ELLIPSE', frame.id, {
      x: 60,
      y: 60,
      width: 50,
      height: 40,
      fills: [
        {
          type: 'GRADIENT_LINEAR',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          gradientStops: [
            { position: 0, color: { r: 0.1, g: 0.6, b: 0.9, a: 1 } },
            { position: 1, color: { r: 0.9, g: 0.9, b: 0.1, a: 1 } }
          ],
          gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
      ],
      strokes: [{ ...solid(0.2, 0.2, 0.2), weight: 2, align: 'CENTER' }],
      keyframeTracks: {
        'motion/scale': track(
          { type: 'VECTOR', value: { x: 1, y: 1 } },
          { type: 'VECTOR', value: { x: 1.6, y: 0.8 } },
          easingPreset('INOUT_CUBIC')
        ),
        'fills/0/opacity': track(float(1), float(0.3))
      }
    })
    graph.createNode('RECTANGLE', frame.id, {
      x: 120,
      y: 10,
      width: 20,
      height: 20,
      fills: [solid(0.1, 0.7, 0.3)],
      keyframeTracks: {
        width: track(float(20), float(36), easingPreset('SPRING_PRESET_ONE')),
        cornerRadius: track(float(0), float(10))
      }
    })
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })

  test('a trimmed path and a nested frame that fades with its children', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const vector = graph.createNode('VECTOR', frame.id, {
      x: 10,
      y: 10,
      width: 60,
      height: 40,
      strokes: [{ ...solid(0.1, 0.1, 0.8), weight: 4, align: 'CENTER' }],
      strokeCap: 'ROUND',
      vectorNetwork: {
        vertices: [
          { x: 0, y: 40 },
          { x: 30, y: 0 },
          { x: 60, y: 40 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: []
      },
      keyframeTracks: { 'motion/trimEnd': track(float(0), float(1), easingPreset('EASE_IN')) }
    })
    expect(vector.type).toBe('VECTOR')
    const card = graph.createNode('FRAME', frame.id, {
      x: 70,
      y: 30,
      width: 40,
      height: 40,
      fills: [solid(0.95, 0.8, 0.2)],
      keyframeTracks: { opacity: track(float(0), float(1)) }
    })
    graph.createNode('ELLIPSE', card.id, {
      x: 20,
      y: 20,
      width: 30,
      height: 30,
      fills: [solid(0.3, 0.1, 0.5)]
    })
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })
})

describe('Lottie players draw effects as the canvas does', () => {
  test('a drop shadow that moves and a layer blur that grows', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 160, height: 120 })
    const effect = { visible: true, blendMode: 'NORMAL' as const, spread: 0 }
    graph.createNode('RECTANGLE', frame.id, {
      x: 20,
      y: 30,
      width: 50,
      height: 40,
      cornerRadius: 8,
      fills: [solid(0.2, 0.4, 0.9)],
      effects: [
        {
          ...effect,
          type: 'DROP_SHADOW',
          radius: 10,
          offset: { x: 4, y: 8 },
          color: { r: 0, g: 0, b: 0, a: 0.5 }
        }
      ],
      keyframeTracks: {
        'effects/0/offsetY': track(float(8), float(16), easingPreset('OUT_CUBIC')),
        'effects/0/radius': track(float(10), float(20))
      }
    })
    graph.createNode('ELLIPSE', frame.id, {
      x: 90,
      y: 30,
      width: 50,
      height: 50,
      fills: [solid(0.9, 0.3, 0.5)],
      effects: [
        {
          ...effect,
          type: 'LAYER_BLUR',
          radius: 4,
          offset: { x: 0, y: 0 },
          color: { r: 0, g: 0, b: 0, a: 1 }
        }
      ],
      keyframeTracks: { 'effects/0/radius': track(float(4), float(16), easingPreset('EASE_IN')) }
    })
    const { animation, warnings } = await lottieOf(graph, frame.id)
    expect(warnings).toEqual([])
    // Top first: the blurred circle over the shadowed box.
    expect(
      allLayers(animation)
        .flatMap((layer) => layer.ef ?? [])
        .map((ef) => ef.nm)
    ).toEqual(['Gaussian Blur', 'Drop Shadow'])
    expectDrawnAlike(await mismatch(graph, frame.id, [0, 0.5, 1]))
  })
})

describe('Lottie players draw text and images as the canvas does', () => {
  const TIMES = [0, 0.5, 1]

  test('text, as outlines, moving and changing colour', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 200, height: 80, clipsContent: true })
    const text = graph.createNode('TEXT', frame.id, {
      name: 'Title',
      x: 10,
      y: 20,
      text: 'Lottie',
      fontFamily: 'Inter',
      fontSize: 32,
      textAutoResize: 'WIDTH_AND_HEIGHT',
      fills: [solid(0.1, 0.1, 0.1)],
      keyframeTracks: {
        'motion/translationX': track(float(0), float(60), easingPreset('INOUT_CUBIC')),
        'fills/0/color': track(
          { type: 'COLOR', value: { r: 0.1, g: 0.1, b: 0.1, a: 1 } },
          { type: 'COLOR', value: { r: 0.8, g: 0.2, b: 0.5, a: 1 } }
        )
      }
    })
    // The glyphs are outlines: each letter at least one contour.
    const { animation } = expectDefined(await exportLottieDocument(graph, frame.id))
    const title = layerNamed(animation, 'Title')
    const contours = JSON.stringify(title).match(/"ty":"sh"/g) ?? []
    expect(contours.length).toBeGreaterThanOrEqual(6)
    expect(text.type).toBe('TEXT')
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })

  test('image fills, filling and fitting their layers', async () => {
    const graph = new SceneGraph()
    const bytes = await shadedPNG(40, 20)
    const hash = computeImageHash(bytes)
    graph.images.set(hash, bytes)
    const frame = newFrame(graph)
    const image = (mode: 'FILL' | 'FIT'): Fill => ({
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: hash,
      imageScaleMode: mode
    })
    graph.createNode('RECTANGLE', frame.id, {
      x: 10,
      y: 10,
      width: 40,
      height: 40,
      cornerRadius: 8,
      fills: [solid(0.9, 0.9, 0.9), image('FILL')],
      keyframeTracks: { 'motion/rotation': track(float(0), float(-45)) }
    })
    graph.createNode('ELLIPSE', frame.id, {
      x: 60,
      y: 20,
      width: 50,
      height: 40,
      fills: [image('FIT')],
      keyframeTracks: { opacity: track(float(1), float(0.5)) }
    })
    // The player softens a turned image's edge twice, once for the picture and once for the
    // outline it shows through, so one line of edge pixels is lighter than the canvas draws it.
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES), { dotLottie: 0.01 })
  })
})

describe('Lottie players draw what used to come out wrong', () => {
  const TIMES = [0, 0.5, 1]

  test('a stretched radial gradient, a Boolean subtraction, and a stroke that grows from nothing', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 200, height: 120 })
    graph.createNode('RECTANGLE', frame.id, {
      x: 10,
      y: 10,
      width: 120,
      height: 50,
      fills: [
        {
          type: 'GRADIENT_RADIAL',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          gradientStops: [
            { position: 0, color: { r: 0.95, g: 0.8, b: 0.2, a: 1 } },
            { position: 1, color: { r: 0.2, g: 0.3, b: 0.8, a: 1 } }
          ],
          gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
      ]
    })
    const cut = graph.createNode('BOOLEAN_OPERATION', frame.id, {
      booleanOperation: 'SUBTRACT',
      fills: [solid(0.2, 0.6, 0.3)]
    })
    graph.createNode('RECTANGLE', cut.id, {
      x: 140,
      y: 10,
      width: 50,
      height: 50,
      fills: [solid(0, 0, 0)]
    })
    graph.createNode('ELLIPSE', cut.id, {
      x: 150,
      y: 20,
      width: 30,
      height: 30,
      fills: [solid(0.9, 0.1, 0.1)]
    })
    graph.createNode('RECTANGLE', frame.id, {
      x: 20,
      y: 75,
      width: 60,
      height: 30,
      fills: [solid(0.9, 0.9, 0.95)],
      strokes: [{ ...solid(0.1, 0.1, 0.4), weight: 0, align: 'CENTER' }],
      keyframeTracks: { strokeWeight: track(float(0), float(6)) }
    })
    const { animation, warnings } = await lottieOf(graph, frame.id)
    expect(warnings).toEqual([])
    // The operands draw only through the subtraction they make.
    expect(allLayers(animation).some((layer) => layer.nm === 'Ellipse')).toBe(false)
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })

  test('a closed path whose corners round as it plays, its inside stroke beside a loose segment', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const straight = { tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
    graph.createNode('VECTOR', frame.id, {
      x: 10,
      y: 10,
      width: 100,
      height: 60,
      fills: [solid(0.95, 0.75, 0.3)],
      strokes: [{ ...solid(0.2, 0.1, 0.5), weight: 4, align: 'INSIDE' }],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 60 },
          { x: 30, y: 0 },
          { x: 60, y: 60 },
          { x: 75, y: 10 },
          { x: 100, y: 50 }
        ],
        segments: [
          { start: 0, end: 1, ...straight },
          { start: 1, end: 2, ...straight },
          { start: 2, end: 0, ...straight },
          { start: 3, end: 4, ...straight }
        ],
        regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
      },
      keyframeTracks: { cornerRadius: track(float(0), float(12)) }
    })
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })

  test('an unclipped group whose child travels in from far off', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { clipsContent: true })
    const group = graph.createNode('GROUP', frame.id, { x: -500, y: 20, width: 20, height: 20 })
    graph.createNode('RECTANGLE', group.id, {
      width: 20,
      height: 20,
      fills: [solid(0.8, 0.2, 0.4)],
      keyframeTracks: { 'motion/translationX': track(float(0), float(540)) }
    })
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })

  test('a clipping frame whose stroke grows from nothing keeps it outside the clip', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const card = graph.createNode('FRAME', frame.id, {
      x: 30,
      y: 20,
      width: 50,
      height: 40,
      clipsContent: true,
      fills: [solid(0.95, 0.9, 0.7)],
      strokes: [{ ...solid(0.2, 0.2, 0.6), weight: 0, align: 'CENTER' }],
      keyframeTracks: { strokeWeight: track(float(0), float(6)) }
    })
    graph.createNode('ELLIPSE', card.id, {
      x: 30,
      y: 20,
      width: 40,
      height: 40,
      fills: [solid(0.8, 0.2, 0.3)]
    })
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })

  test('text whose letters have fills of their own', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 200, height: 80, clipsContent: true })
    graph.createNode('TEXT', frame.id, {
      x: 10,
      y: 20,
      text: 'Lottie',
      fontFamily: 'Inter',
      fontSize: 32,
      textAutoResize: 'WIDTH_AND_HEIGHT',
      fills: [solid(0.1, 0.1, 0.1)],
      styleRuns: [{ start: 2, length: 2, style: { fills: [solid(0.9, 0.2, 0.3)] } }]
    })
    expectDefined(await exportLottieDocument(graph, frame.id))
    expectDrawnAlike(await mismatch(graph, frame.id, [0]))
  })
})
