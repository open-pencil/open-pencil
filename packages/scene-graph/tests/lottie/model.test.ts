import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  createLottiePaint,
  hasLottiePaint,
  lottieDuration,
  lottieFrameAt,
  lottieOfPaint,
  withLottiePaints,
  type LottiePaint
} from '@open-pencil/scene-graph/lottie'
import { animatedLayersAt, animatesUnder } from '@open-pencil/scene-graph/motion'
import { layerImageHashes } from '@open-pencil/scene-graph/transfer'
import { expectDefined } from '@open-pencil/test-support/assert'

const ANIMATION: Omit<LottiePaint, 'image'> = {
  source: 'a'.repeat(40),
  name: 'spinner.json',
  width: 100,
  height: 50,
  frameRate: 30,
  inPoint: 0,
  outPoint: 60
}

/** A frame holding a rectangle that plays `animation`. */
function framedAnimation(animation: Omit<LottiePaint, 'image'> = ANIMATION) {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 100 })
  const { paint, lottie } = createLottiePaint(animation)
  const layer = graph.createNode('RECTANGLE', frame.id, { width: 100, height: 50, fills: [paint] })
  graph.updateNode(layer.id, { pluginData: withLottiePaints(layer, [paint], [lottie]) })
  return { graph, frame, layer: graph.getNode(layer.id) ?? layer, paint, lottie }
}

describe('Lottie paints', () => {
  test('a paint plays the animation whose first frame it shows', () => {
    const { layer, paint, lottie } = framedAnimation()
    expect(hasLottiePaint(layer)).toBe(true)
    expect(lottieOfPaint(layer, paint)).toEqual(lottie)
    expect(lottieOfPaint(layer, { ...paint, imageHash: 'b'.repeat(40) })).toBeNull()
  })

  test('removing the paint removes the animation', () => {
    const { layer } = framedAnimation()
    expect(hasLottiePaint({ pluginData: withLottiePaints(layer, []) })).toBe(false)
  })

  test('the file an animation plays travels with its layer like its images', () => {
    const { layer, paint } = framedAnimation()
    expect(layerImageHashes(layer)).toEqual([expectDefined(paint.imageHash), ANIMATION.source])
  })

  test('a layer playing an animation plays on its frame’s timeline, given the moment', () => {
    const { graph, frame, layer } = framedAnimation()
    expect(animatesUnder(graph, frame.id)).toBe(true)
    expect(animatedLayersAt(graph, frame.id, 1.5).get(layer.id)?.time).toBe(1.5)
  })
})

describe('Lottie timing', () => {
  const paint = { ...ANIMATION, image: 'i' }

  test('an animation plays its frames at its rate and starts over at its end', () => {
    expect(lottieDuration(paint)).toBe(2)
    expect(lottieFrameAt(paint, 0)).toBe(0)
    expect(lottieFrameAt(paint, 1)).toBe(30)
    expect(lottieFrameAt(paint, 2.5)).toBe(15)
  })

  test('one that plays once holds the last frame players show', () => {
    expect(lottieFrameAt({ ...paint, loop: false }, 10)).toBe(59)
  })

  test('it waits for its start and plays at its speed', () => {
    const later = { ...paint, start: 1, speed: 2 }
    expect(lottieFrameAt(later, 0.5)).toBe(0)
    expect(lottieFrameAt(later, 1.25)).toBe(15)
  })

  test('frames count from the animation’s in point', () => {
    expect(lottieFrameAt({ ...paint, inPoint: 10, outPoint: 70 }, 1)).toBe(40)
  })
})
