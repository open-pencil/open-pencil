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
