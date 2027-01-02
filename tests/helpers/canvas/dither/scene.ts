import { range } from 'es-toolkit'

import type { Effect, SceneGraph } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { solid } from '@open-pencil/test-support/paints'

import { linearGradient } from '../paints'

const GROUND = { x: 100, y: 100, width: 400, height: 300, level: 30 / 255 }
const BAR = { x: 200, y: 160, width: 200, height: 20 }
const FADE = { x: 150, y: 280, width: 300, height: 40 }
const PROBE_STEP = 2

function glow(radius: number, alpha: number): Effect {
  return {
    type: 'DROP_SHADOW',
    radius,
    spread: 0,
    offset: { x: 0, y: 0 },
    color: { r: 1, g: 0.75, b: 0.56, a: alpha },
    visible: true,
    blendMode: 'NORMAL',
    showShadowBehindNode: true
  }
}

function steps(from: number, to: number): number[] {
  return range(from, to, PROBE_STEP)
}

/**
 * A white bar with three faint glows and a white gradient fading from 10% to nothing, both over
 * a dark ground, where 8-bit rounding leaves flat bands. Returns rows across the glow above the
 * bar, which is the same all along each row, columns down the gradient, which is the same all
 * down each column, and a row of bare ground.
 */
export function createFaintGlowScene(graph: SceneGraph, pageId: string) {
  graph.createNode('FRAME', pageId, {
    name: 'Ground',
    ...GROUND,
    fills: [solid(GROUND.level, GROUND.level, GROUND.level)]
  })
  graph.createNode('RECTANGLE', pageId, {
    name: 'Bar',
    ...BAR,
    fills: [solid(1, 1, 1)],
    effects: [glow(16, 0.16), glow(8, 0.1), glow(4, 0.08)]
  })
  graph.createNode('RECTANGLE', pageId, {
    name: 'Fade',
    ...FADE,
    fills: [
      linearGradient([
        { r: 1, g: 1, b: 1, a: 0.1 },
        { r: 1, g: 1, b: 1, a: 0 }
      ])
    ]
  })
  const barMiddle = steps(BAR.x + 30, BAR.x + BAR.width - 30)
  const fadeMiddle = steps(FADE.y + 5, FADE.y + FADE.height - 5)
  return {
    glowRows: steps(BAR.y - 16, BAR.y - 2).map((y) => barMiddle.map((x): Vector => ({ x, y }))),
    fadeColumns: steps(FADE.x + 10, FADE.x + FADE.width - 10).map((x) =>
      fadeMiddle.map((y): Vector => ({ x, y }))
    ),
    ground: steps(GROUND.x + 10, GROUND.x + GROUND.width - 10).map((x): Vector => ({
      x,
      y: GROUND.y + 10
    }))
  }
}
