import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '#scene-graph/graph'
import {
  DEFAULT_MOTION_TIMELINE,
  keyframeTracksFromSpec,
  keyframeTracksToSpec,
  presetsFromSpec,
  presetsToSpec,
  timelineFromSpec,
  timelineToSpec
} from '#scene-graph/motion'

describe('motion specs', () => {
  test('a field takes the operation Figma gives it: moves and turns add, scales multiply', () => {
    const graph = new SceneGraph()
    const frames = [{ time: 0, value: 1 }]
    const tracks = keyframeTracksFromSpec(graph, {
      opacity: frames,
      translationX: frames,
      rotation: frames,
      scaleY: frames,
      'fills/0/opacity': frames
    })
    expect(
      Object.fromEntries(Object.entries(tracks).map(([key, t]) => [key, t.operation]))
    ).toEqual({
      opacity: 'SET',
      'motion/translationX': 'OFFSET',
      'motion/rotation': 'OFFSET',
      'motion/scaleY': 'SCALE',
      'fills/0/opacity': 'SET'
    })
  })

  test('keyframes read in time order and write back without the default curve', () => {
    const graph = new SceneGraph()
    const tracks = keyframeTracksFromSpec(graph, {
      opacity: [
        { time: 1, value: 1, easing: 'LINEAR' },
        { time: 0, value: 0 }
      ]
    })
    expect(tracks.opacity?.keyframes.map((keyframe) => keyframe.time)).toEqual([0, 1])
    expect(keyframeTracksToSpec(graph, tracks)).toEqual({
      opacity: [
        { time: 0, value: 0 },
        { time: 1, value: 1, easing: 'LINEAR' }
      ]
    })
  })

  test('a color is only a paint or effect color', () => {
    const graph = new SceneGraph()
    expect(() =>
      keyframeTracksFromSpec(graph, { opacity: [{ time: 0, value: '#FF0000' }] })
    ).toThrow('"opacity" takes numbers')
    const tracks = keyframeTracksFromSpec(graph, {
      'fills/0/color': [{ time: 0, value: '#FF000080' }]
    })
    expect(keyframeTracksToSpec(graph, tracks)).toEqual({
      'fills/0/color': [{ time: 0, value: '#FF000080' }]
    })
  })

  test('a pair is only a move or a scale', () => {
    const graph = new SceneGraph()
    expect(() =>
      keyframeTracksFromSpec(graph, { opacity: [{ time: 0, value: { x: 0, y: 1 } }] })
    ).toThrow('"opacity" takes numbers, not an { x, y } pair')
    expect(
      keyframeTracksFromSpec(graph, { scale: [{ time: 0, value: { x: 1, y: 2 } }] })['motion/scale']
        ?.operation
    ).toBe('SCALE')
  })

  test('a timeline writes only what differs from the defaults', () => {
    expect(timelineFromSpec({ loop: false })).toEqual({ ...DEFAULT_MOTION_TIMELINE, loop: false })
    expect(timelineToSpec({ ...DEFAULT_MOTION_TIMELINE, duration: 3 })).toEqual({ duration: 3 })
    expect(timelineToSpec(DEFAULT_MOTION_TIMELINE)).toBeUndefined()
  })

  test('preset settings are checked against the preset', () => {
    const graph = new SceneGraph()
    const [preset] = presetsFromSpec(graph, [
      { kind: 'position', offset: 0.2, settings: { direction: 'top', easing: 'IN_CUBIC' } }
    ])
    expect(preset?.settings.easing).toMatchObject({ easing: 'IN_CUBIC' })
    expect(presetsToSpec(preset ? [preset] : [])).toEqual([
      { kind: 'position', offset: 0.2, settings: { direction: 'top', easing: 'IN_CUBIC' } }
    ])
    expect(() =>
      presetsFromSpec(graph, [{ kind: 'position', settings: { direction: 'up' } }])
    ).toThrow('The position preset\'s "direction" takes')
    expect(() => presetsFromSpec(graph, [{ kind: 'opacity', settings: { spin: 1 } }])).toThrow(
      'The opacity preset has no setting "spin"'
    )
  })
})
