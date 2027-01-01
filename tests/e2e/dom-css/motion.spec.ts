import type { Page } from '@playwright/test'

import { createSceneGeometry, motionAtPlayhead } from '@open-pencil/core/geometry'
import { renderNodesToHTML } from '@open-pencil/core/io/formats/html'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import {
  layerMotionAt,
  staggerPieceAt,
  staggerPieces,
  staggerSteps,
  type Keyframe,
  type KeyframeTrack
} from '@open-pencil/scene-graph/motion'
import { NO_TURN } from '@open-pencil/scene-graph/transform3d'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { maxOf, minOf } from '@open-pencil/std/arrays'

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

test('exported CSS turns a layer in space and moves its viewer as the timeline draws them', async ({
  page
}) => {
  const graph = new SceneGraph()
  const track = (operation: KeyframeTrack['operation'], ...keyframes: Keyframe[]) => ({
    operation,
    keyframes
  })
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 400,
    height: 300,
    scene3d: { perspective: 600, perspectiveOrigin: null, preserve3d: false, visible: true },
    keyframeTracks: { 'motion/perspective': track('SET', at(0, 300), at(1.5, 900)) }
  })
  const card = graph.createNode('RECTANGLE', frame.id, {
    x: 120,
    y: 90,
    width: 160,
    height: 100,
    rotation: 10,
    transform3d: { ...NO_TURN, rotateX: 20, backfaceVisible: true, visible: true },
    transformOrigin: { x: { unit: 'PERCENT', value: 0 }, y: { unit: 'PERCENT', value: 50 } },
    keyframeTracks: {
      'motion/rotationY': track(
        'SET',
        at(0, 0),
        at(1.2, 150, easingPreset('OUT_CUBIC')),
        at(1.9, 20)
      ),
      'motion/translationZ': track('SET', at(0.3, 0), at(1.6, 80, easingPreset('INOUT_CUBIC'))),
      'motion/rotation': track('OFFSET', at(0, 0), at(1, -60))
    }
  })
  const { html } = await renderNodesToHTML(graph, [frame.id], { html: 'fragment' })
  await page.setContent(`<body style="margin: 0">${html}</body>`)
  for (let step = 0; step < 20; step++) {
    const time = step / 10
    const played = await page
      .locator('[data-open-pencil-node-id]')
      .nth(1)
      .evaluate((element, ms) => {
        for (const animation of document.getAnimations()) {
          animation.pause()
          animation.currentTime = ms
        }
        const { left, top, right, bottom } = element.getBoundingClientRect()
        return [left, top, right, bottom]
      }, time * 1000)
    const view = motionAtPlayhead(graph, { frameId: frame.id, time, sceneVersion: 0 })
    const corners = createSceneGeometry(graph, null, view).drawnCorners(card)
    const xs = corners.map(({ x }) => x)
    const ys = corners.map(({ y }) => y)
    const drawn = [minOf(xs), minOf(ys), maxOf(xs), maxOf(ys)]
    for (const [at, edge] of drawn.entries())
      expect.soft(Math.abs(played[at] - edge), `edge ${at} at ${time}s`).toBeLessThan(1)
  }
})

test("exported CSS plays a vector's fill and a path trim as the timeline draws them", async ({
  page
}) => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
  const solid = (r: number, g: number, b: number) => ({
    type: 'SOLID' as const,
    color: { r, g, b, a: 1 },
    opacity: 1,
    visible: true
  })
  const color = (r: number, g: number, b: number) => ({
    type: 'COLOR' as const,
    value: { r, g, b, a: 1 }
  })
  const star = graph.createNode('STAR', frame.id, {
    width: 80,
    height: 80,
    fills: [solid(1, 0, 0)],
    keyframeTracks: {
      'fills/0/color': {
        operation: 'SET',
        keyframes: [
          { time: 0, value: color(1, 0, 0), easing: easingPreset('LINEAR') },
          { time: 2, value: color(0, 0, 1), easing: easingPreset('LINEAR') }
        ]
      }
    }
  })
  const line = graph.createNode('VECTOR', frame.id, {
    x: 100,
    width: 80,
    height: 40,
    strokes: [{ ...solid(0, 0, 0), weight: 3, align: 'CENTER' as const }],
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0 },
        { x: 80, y: 40 }
      ],
      segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
      regions: []
    },
    keyframeTracks: {
      'motion/trimEnd': {
        operation: 'SET',
        keyframes: [at(0, 0), at(2, 1, easingPreset('LINEAR'))]
      }
    }
  })
  const { html } = await renderNodesToHTML(graph, [frame.id], { html: 'fragment' })
  await page.setContent(`<body style="margin: 0">${html}</body>`)
  const drawnAt = (id: string, selector: string, seconds: number) =>
    page.locator(`[data-open-pencil-node-id="${id}"]`).evaluate(
      (drawing, [ms, shape]) => {
        for (const animation of drawing.getAnimations()) {
          animation.pause()
          animation.currentTime = ms
        }
        const style = getComputedStyle(drawing.querySelector(shape) ?? drawing)
        return { fill: style.fill, dashes: style.strokeDasharray }
      },
      [seconds * 1000, selector] as const
    )
  // Halfway, the star is halfway from red to blue, and half the line is drawn.
  expect((await drawnAt(star.id, 'polygon', 1)).fill).toBe('rgb(128, 0, 128)')
  expect((await drawnAt(line.id, 'path', 1)).dashes).toBe('0px, 0px, 0.5px, 0.5px')
  expect((await drawnAt(line.id, 'path', 0.5)).dashes).toBe('0px, 0px, 0.25px, 0.75px')
})

test('exported CSS trims a line and a dashed stroke as the timeline draws them', async ({
  page
}) => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 200 })
  const stroke = (dashPattern: number[] = []) => ({
    type: 'SOLID' as const,
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true,
    weight: 3,
    align: 'CENTER' as const,
    dashPattern
  })
  const trimEnd = {
    'motion/trimEnd': {
      operation: 'SET' as const,
      keyframes: [at(0, 0), at(2, 1, easingPreset('LINEAR'))]
    }
  }
  const line = graph.createNode('LINE', frame.id, {
    width: 120,
    height: 0,
    strokes: [stroke()],
    keyframeTracks: trimEnd
  })
  const dashed = graph.createNode('VECTOR', frame.id, {
    y: 60,
    width: 120,
    height: 0,
    strokes: [stroke([6, 4])],
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0 },
        { x: 120, y: 0 }
      ],
      segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
      regions: []
    },
    keyframeTracks: trimEnd
  })
  const { html } = await renderNodesToHTML(graph, [frame.id], { html: 'fragment' })
  await page.setContent(`<body style="margin: 0">${html}</body>`)
  /** Halfway: the dashes the trim draws, and the stroke's own dashes, on the layer's shape. */
  const halfway = (id: string, selector: string) =>
    page.locator(`[data-open-pencil-node-id="${id}"]`).evaluate((drawing, shape) => {
      for (const animation of drawing.getAnimations()) {
        animation.pause()
        animation.currentTime = 1000
      }
      const found = drawing.querySelector(shape)
      if (!found) throw new Error(`No ${shape}`)
      return getComputedStyle(found).strokeDasharray
    }, selector)
  // The line is drawn as one, half of it shown.
  expect(await halfway(line.id, 'line')).toBe('0px, 0px, 0.5px, 0.5px')
  // The dashed path keeps its dashes; its mask shows half of it.
  expect(
    (await halfway(dashed.id, 'path[mask]')).split(',').map((length) => Number.parseFloat(length))
  ).toEqual([6, 4])
  expect(await halfway(dashed.id, 'mask path')).toBe('0px, 0px, 0.5px, 0.5px')
})

test("exported CSS moves a text stagger's pieces as the timeline draws them", async ({ page }) => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 600, height: 200 })
  const preset = {
    kind: 'text_stagger' as const,
    offset: 0.2,
    settings: {
      textDelayGrouping: 'WORD',
      opacityEnabled: true,
      duration: 1,
      easing: easingPreset('LINEAR')
    }
  }
  const text = graph.createNode('TEXT', frame.id, {
    text: 'Motion in words',
    fontSize: 32,
    width: 400,
    height: 40,
    motionPresets: [preset]
  })
  const { html } = await renderNodesToHTML(graph, [frame.id], { html: 'fragment' })
  await page.setContent(`<body style="margin: 0">${html}</body>`)
  const { count } = staggerPieces(text.text, 'WORD')
  const { stepOf, steps } = staggerSteps(preset, count, text.id)
  const piecesAt = (seconds: number) =>
    page.locator(`[data-open-pencil-node-id="${text.id}"]`).evaluate((layer, ms) => {
      const pieces = [...layer.querySelectorAll<HTMLElement>('span[style*="inline-block"]')]
      return pieces.map((piece) => {
        for (const animation of piece.getAnimations()) {
          animation.pause()
          animation.currentTime = ms
        }
        const style = getComputedStyle(piece)
        const [, y = '0'] = style.translate === 'none' ? [] : style.translate.split(' ')
        return { text: piece.textContent, opacity: Number(style.opacity), y: Number.parseFloat(y) }
      })
    }, seconds * 1000)
  for (const seconds of [0.3, 0.6, 0.9]) {
    const pieces = await piecesAt(seconds)
    expect(pieces.map((piece) => piece.text?.trim())).toEqual(['Motion', 'in', 'words'])
    pieces.forEach((piece, index) => {
      const drawn = staggerPieceAt(preset, stepOf[index] ?? 0, steps, seconds)
      expect.soft(piece.opacity, `word ${index} at ${seconds}s`).toBeCloseTo(drawn.opacity, 2)
      expect.soft(piece.y, `word ${index} at ${seconds}s`).toBeCloseTo(drawn.y, 1)
    })
  }
})
