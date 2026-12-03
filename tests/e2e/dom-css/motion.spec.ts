import type { Page } from '@playwright/test'

import { renderNodesToHTML } from '@open-pencil/core/io/formats/html'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { layerMotionAt, type Keyframe } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { expect, test } from '../fixtures'

const at = (time: number, value: number, easing = easingPreset('LINEAR')): Keyframe => ({
  time,
  value: { type: 'FLOAT', value },
  easing
})

/** How far a value may stray, as a share of how far it moves: a spring's `linear()` is sampled. */
const TOLERANCE = 0.01

/**
 * A card that fades in with an overshoot, slides along both axes, the second on a spring, turns,
 * and scales in by a preset: keyframes at different moments, some sharing a CSS property.
 */
function animatedCard(graph: SceneGraph): SceneNode {
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
  return graph.createNode('RECTANGLE', frame.id, {
    name: 'Card',
    width: 100,
    height: 50,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: {
      opacity: {
        operation: 'SET',
        keyframes: [at(0.2, 0), at(0.9, 1, easingPreset('OUT_BACK_CUBIC'))]
      },
      'motion/translationX': {
        operation: 'OFFSET',
        keyframes: [at(0, 0), at(1.2, 160, easingPreset('INOUT_CUBIC'))]
      },
      'motion/translationY': {
        operation: 'OFFSET',
        keyframes: [
          at(0, 0),
          at(0.5, 40, easingPreset('GENTLE_SPRING')),
          at(1.6, 0, easingPreset('OUT_CUBIC'))
        ]
      },
      'motion/rotation': {
        operation: 'OFFSET',
        keyframes: [at(0.3, 0), at(1.5, -180, easingPreset('IN_CUBIC'))]
      }
    },
    motionPresets: [{ kind: 'scale', settings: { duration: 0.8 }, offset: 0.6 }]
  })
}

/** The card's opacity and transform as the browser plays its exported CSS at `seconds`. */
function playedAt(page: Page, seconds: number) {
  return page
    .locator('[data-open-pencil-node-id]')
    .first()
    .evaluate((card, ms) => {
      for (const animation of document.getAnimations()) {
        animation.pause()
        animation.currentTime = ms
      }
      const style = getComputedStyle(card)
      const numbers = (value: string) =>
        value === 'none' ? [] : value.split(' ').map(Number.parseFloat)
      const [x = 0, y = 0] = numbers(style.translate)
      const [scaleX = 1, scaleY = scaleX] = numbers(style.scale)
      return {
        opacity: Number.parseFloat(style.opacity),
        x,
        y,
        rotation: numbers(style.rotate)[0] ?? 0,
        scaleX,
        scaleY
      }
    }, seconds * 1000)
}

/** The same, as the timeline draws the card on the canvas. */
function drawnAt(card: SceneNode, seconds: number) {
  const values = layerMotionAt(card, seconds)
  const float = (address: string, rest: number) => {
    const value = values.get(address)
    return value?.type === 'FLOAT' ? value.value : rest
  }
  const pair = values.get('motion/scale')
  const scale = pair?.type === 'VECTOR' ? pair.value : { x: 1, y: 1 }
  return {
    // Opacity past full is drawn full, as the browser computes it.
    opacity: Math.min(1, Math.max(0, float('opacity', 1))),
    x: float('motion/translationX', 0),
    y: float('motion/translationY', 0),
    rotation: -float('motion/rotation', 0),
    scaleX: scale.x * float('motion/scaleX', 1),
    scaleY: scale.y * float('motion/scaleY', 1)
  }
}

test('exported CSS plays a layer motion as the timeline draws it', async ({ page }) => {
  const graph = new SceneGraph()
  const card = animatedCard(graph)
  const { html } = await renderNodesToHTML(graph, [card.id], { html: 'fragment' })
  await page.setContent(`<body style="margin: 0">${html}</body>`)
  const range = { opacity: 1, x: 160, y: 40, rotation: 180, scaleX: 1, scaleY: 1 }
  // Within one pass: at the end, a looping animation has already started over.
  for (let step = 0; step < 40; step++) {
    const seconds = step / 20
    const played = await playedAt(page, seconds)
    const drawn = drawnAt(card, seconds)
    for (const key of Object.keys(range) as (keyof typeof range)[]) {
      expect
        .soft(Math.abs(played[key] - drawn[key]) / range[key], `${key} at ${seconds}s`)
        .toBeLessThan(TOLERANCE)
    }
  }
})
