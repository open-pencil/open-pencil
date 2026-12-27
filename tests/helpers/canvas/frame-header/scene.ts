import type { SceneGraph } from '@open-pencil/scene-graph'
import { DEFAULT_MOTION_TIMELINE } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { solid } from '../paints'

const frame = (graph: SceneGraph, pageId: string, name: string, x: number, y = 120, width = 200) =>
  graph.createNode('FRAME', pageId, { name, x, y, width, height: 100 }).id

/** A frame with nothing to play. */
export function plainFrame(graph: SceneGraph, pageId: string, name: string, x: number, y: number) {
  return frame(graph, pageId, name, x, y)
}

/** A layer that fades in over `seconds`. */
function fadingLayer(graph: SceneGraph, frameId: string, seconds: number, x = 0) {
  const easing = easingPreset('LINEAR')
  graph.createNode('RECTANGLE', frameId, {
    name: 'Fading',
    x,
    width: 40,
    height: 40,
    fills: [solid(0.9, 0.2, 0.3)],
    keyframeTracks: {
      opacity: {
        operation: 'SET',
        keyframes: [
          { time: 0, value: { type: 'FLOAT', value: 0 }, easing },
          { time: seconds, value: { type: 'FLOAT', value: 1 }, easing }
        ]
      }
    }
  })
}

/** A frame whose layer fades on a loop. */
export function animatedFrame(graph: SceneGraph, pageId: string, x: number, y: number) {
  const id = frame(graph, pageId, 'Animated', x, y)
  graph.updateNode(id, {
    timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 2, loop: true, autoplay: true }
  })
  fadingLayer(graph, id, 2)
  return id
}

/** A half-transparent section around a frame, in which a layer fades in over the frame's 4 s. */
export function sectionAround(graph: SceneGraph, pageId: string, frameId: string) {
  const section = graph.createNode('SECTION', pageId, {
    name: 'Section',
    x: 100,
    y: 240,
    width: 260,
    height: 120,
    opacity: 0.5
  })
  graph.reparentNode(frameId, section.id)
  graph.updateNode(frameId, {
    timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 4, loop: false, autoplay: true }
  })
  fadingLayer(graph, frameId, 4, 120)
  return section.id
}

/** Titles wide and cut short, over frames and a component. */
export function titles(graph: SceneGraph, pageId: string) {
  return {
    wide: frame(graph, pageId, 'Checkout', 60, 60, 260),
    narrow: frame(graph, pageId, 'A name cut short', 380, 60, 120),
    component: graph.createNode('COMPONENT', pageId, {
      name: 'Button',
      x: 60,
      y: 220,
      width: 260,
      height: 80
    }).id,
    withButtons: frame(graph, pageId, 'A frame with a long name', 380, 220, 220)
  }
}
