import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Keyframe } from '@open-pencil/scene-graph/motion'

import { solid } from '../paints'

/** The IDs of the animated frame `createAnimatedFrame` builds. */
export interface AnimatedFrame {
  frame: string
  card: string
  dot: string
}

const linear = { easing: 'LINEAR' as const }
const at = (time: number, value: number): Keyframe => ({
  time,
  value: { type: 'FLOAT', value },
  easing: linear
})

/**
 * A 480 × 320 frame with motion: a card that slides right and fades in, keyed linearly, and a dot
 * the Rotation preset turns in from 0.4 s for 0.8 s.
 */
export function createAnimatedFrame(graph: SceneGraph, pageId: string): AnimatedFrame {
  const frame = graph.createNode('FRAME', pageId, {
    name: 'Hero',
    width: 480,
    height: 320,
    fills: [solid(1, 1, 1)]
  })
  const card = graph.createNode('RECTANGLE', frame.id, {
    name: 'Card',
    x: 40,
    y: 40,
    width: 120,
    height: 80,
    fills: [solid(0.2, 0.4, 1)],
    keyframeTracks: {
      'motion/translationX': {
        operation: 'OFFSET',
        keyframes: [at(0, 0), at(0.6, 160), at(1.4, 260)]
      },
      opacity: { operation: 'SET', keyframes: [at(0, 0), at(0.8, 1)] }
    }
  })
  const dot = graph.createNode('ELLIPSE', frame.id, {
    name: 'Dot',
    x: 300,
    y: 200,
    width: 60,
    height: 60,
    fills: [solid(1, 0.4, 0.2)],
    motionPresets: [{ kind: 'rotation', settings: { duration: 0.8 }, offset: 0.4 }]
  })
  return { frame: frame.id, card: card.id, dot: dot.id }
}

/** A second frame beside the animated one, 480 to the right, with a card that slides in. */
export function createSecondFrame(graph: SceneGraph, pageId: string): string {
  const frame = graph.createNode('FRAME', pageId, {
    name: 'Second',
    x: 600,
    width: 480,
    height: 320,
    fills: [solid(1, 1, 1)]
  })
  graph.createNode('RECTANGLE', frame.id, {
    name: 'Slider',
    width: 80,
    height: 80,
    fills: [solid(0.3, 0.7, 0.4)],
    keyframeTracks: {
      'motion/translationX': { operation: 'OFFSET', keyframes: [at(0, 0), at(1, 200)] }
    }
  })
  return frame.id
}

const animatedWidth = (width: number) => ({
  width: { operation: 'SET' as const, keyframes: [at(0, 0), at(1, width)] }
})

/** The saved inset above the heading must survive a reveal inside the free-positioned chart. */
export function createIsolatedReveal(graph: SceneGraph, pageId: string) {
  const manual = graph.createNode('FRAME', pageId, {
    width: 160,
    height: 96,
    layoutMode: 'VERTICAL',
    fills: [solid(1, 1, 1)]
  })
  graph.createNode('RECTANGLE', manual.id, {
    x: 16,
    y: 12,
    width: 96,
    height: 12,
    fills: [solid(0.1, 0.2, 0.3)]
  })
  const chart = graph.createNode('FRAME', manual.id, {
    x: 16,
    y: 40,
    width: 128,
    height: 40,
    fills: [solid(0.9, 0.9, 0.9)]
  })
  const mask = graph.createNode('FRAME', chart.id, {
    width: 128,
    height: 40,
    clipsContent: true,
    keyframeTracks: animatedWidth(128)
  })
  graph.createNode('RECTANGLE', mask.id, {
    width: 128,
    height: 40,
    fills: [solid(0.2, 0.4, 1)]
  })
  return manual.id
}

/** Two animated widths must push the trailing orange block by their combined width. */
export function createSharedRow(graph: SceneGraph, pageId: string) {
  const frame = graph.createNode('FRAME', pageId, {
    width: 160,
    height: 96,
    fills: [solid(1, 1, 1)]
  })
  const row = graph.createNode('FRAME', frame.id, {
    x: 16,
    y: 28,
    width: 128,
    height: 40,
    layoutMode: 'HORIZONTAL'
  })
  for (const width of [32, 64]) {
    graph.createNode('RECTANGLE', row.id, {
      width,
      height: 40,
      fills: [solid(0.2, width / 100, 1)],
      keyframeTracks: animatedWidth(width)
    })
  }
  graph.createNode('RECTANGLE', row.id, {
    x: 96,
    width: 32,
    height: 40,
    fills: [solid(1, 0.4, 0.2)]
  })
  return frame.id
}
