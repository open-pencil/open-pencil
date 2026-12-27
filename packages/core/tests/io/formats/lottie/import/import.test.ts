import { describe, expect, test } from 'bun:test'

import {
  expectDrawnAlike,
  float,
  importMismatch,
  lottieOf,
  mismatch,
  newFrame,
  SLIDE_ANIMATION,
  solid,
  track
} from '#core-tests/helpers/lottie'

import { SceneGraph } from '@open-pencil/scene-graph'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { importLottie } from '#core/io/formats/lottie/import'

import { PARENTING, SHAPES, TIMING } from './cases'

const TIMES = [0, 0.25, 0.5, 0.8, 0.98]

/** Each animation, imported, draws every moment as Skottie draws the file, and reports nothing. */
function drawnAsSkottie(cases: Record<string, Parameters<typeof importMismatch>[0]>) {
  for (const [name, animation] of Object.entries(cases))
    test(name, async () => {
      const { shares, warnings } = await importMismatch(animation, TIMES)
      expect(warnings).toEqual([])
      for (const share of shares) expect(share).toBeLessThan(0.001)
    })
}

describe('imported Lottie layers play as Skottie plays the file', () => {
  test('a square sliding across its box', async () => {
    const { shares } = await importMismatch(SLIDE_ANIMATION, [0, 0.25, 0.5, 0.9])
    for (const share of shares) expect(share).toBeLessThan(0.001)
  })
  describe('parenting', () => drawnAsSkottie(PARENTING))
  describe('timing', () => drawnAsSkottie(TIMING))
  describe('shapes', () => drawnAsSkottie(SHAPES))
})

describe('importing what OpenPencil exports', () => {
  test('shapes that move, turn, scale, and fade, with gradients and strokes', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 160, height: 120 })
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
    const { animation } = await lottieOf(graph, frame.id)
    const { shares, warnings } = await importMismatch(animation, [0, 0.25, 0.5, 0.8, 1])
    expect(warnings).toEqual([])
    for (const share of shares) expect(share).toBeLessThan(0.001)
  })

  test('a path that changes shape exports as keyframes Skottie morphs', async () => {
    const source = SHAPES['a path that changes shape, eased']
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const { nodeId } = importLottie(graph, pageId, source, { name: 'Morph', x: 0, y: 0 })
    // Read the exported animation's paths, its morph keyframed rather than held.
    const { animation } = await lottieOf(graph, nodeId)
    const paths = JSON.stringify(animation).match(/"ty":"sh","ks":\{"a":1/g) ?? []
    expect(paths.length).toBeGreaterThan(0)
    expectDrawnAlike(await mismatch(graph, nodeId, TIMES))
  })
})
