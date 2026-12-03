import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { motionOutline, presetSpan, type Keyframe } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

const keyframe = (time: number, value: number): Keyframe => ({
  time,
  value: { type: 'FLOAT', value },
  easing: easingPreset('LINEAR')
})

function frameWithMotion() {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const frame = graph.createNode('FRAME', page.id, { name: 'Hero' })
  const still = graph.createNode('RECTANGLE', frame.id, { name: 'Still' })
  const card = graph.createNode('RECTANGLE', frame.id, {
    name: 'Card',
    keyframeTracks: {
      opacity: { operation: 'SET', keyframes: [keyframe(0.2, 0), keyframe(0.8, 1)] },
      'motion/rotation': { operation: 'OFFSET', keyframes: [] }
    }
  })
  const group = graph.createNode('FRAME', frame.id, { name: 'Group' })
  const dot = graph.createNode('ELLIPSE', group.id, {
    name: 'Dot',
    motionPresets: [{ kind: 'rotation', settings: { duration: 0.8 }, offset: 0.4 }]
  })
  return { graph, frame, still, card, dot }
}

describe('motionOutline', () => {
  test('lists the layers that move under a frame, topmost first, nested ones included', () => {
    const { graph, frame, card, dot } = frameWithMotion()
    expect(motionOutline(graph, frame.id).map((layer) => layer.node.id)).toEqual([dot.id, card.id])
  })

  test('gives each layer its keyed fields and presets, and when it moves at all', () => {
    const { graph, frame } = frameWithMotion()
    const [dot, card] = motionOutline(graph, frame.id)
    // A track without keyframes keys nothing.
    expect(card.tracks.map((track) => track.address)).toEqual(['opacity'])
    expect(card).toMatchObject({ start: 0.2, end: 0.8 })
    expect(dot.presets.map((preset) => preset.index)).toEqual([0])
    expect(dot.presets[0].start).toBe(0.4)
    expect(dot.presets[0].end).toBeCloseTo(1.2)
    expect(dot.end).toBeCloseTo(1.2)
  })
})

describe('presetSpan', () => {
  test("plays a preset from its offset for its kind's default duration when it sets none", () => {
    expect(presetSpan({ kind: 'opacity', settings: {}, offset: 1 })).toEqual({ start: 1, end: 1.5 })
  })
})
