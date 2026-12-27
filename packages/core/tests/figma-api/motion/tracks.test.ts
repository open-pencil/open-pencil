import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { instanceLayerSource } from '@open-pencil/scene-graph/instances'

import { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'

/** A 400 × 300 frame holding an 80 × 80 box, as the 2026-12-01 live probe built them. */
function scene() {
  const api = new FigmaAPI(new SceneGraph())
  const frame = api.createFrame()
  frame.resize(400, 300)
  const box = api.createRectangle()
  box.resize(80, 80)
  frame.appendChild(box)
  return { api, frame, box }
}

const ease = (x1: number, y1: number, x2: number, y2: number) => ({
  type: 'CUSTOM_CUBIC_BEZIER' as const,
  easingFunctionCubicBezier: { x1, y1, x2, y2 }
})

// Values as live Figma's plugin API read them back for the same calls (typings 1.143.0).
test('a manual track reads back with its keyframes, base value, and easings', () => {
  const { box } = scene()
  box.applyManualKeyframeTrack(
    { type: 'PROPERTY', name: 'OPACITY' },
    {
      baseValue: { type: 'FLOAT', value: 1 },
      keyframes: [
        { timelinePosition: 0, value: { type: 'FLOAT', value: 0 }, easing: ease(0.2, 0, 0, 1) },
        { timelinePosition: 0.8, value: { type: 'FLOAT', value: 1 } }
      ]
    }
  )
  box.applyManualKeyframeTrack(
    { type: 'PROPERTY', name: 'TRANSLATION_X' },
    {
      keyframes: [
        { timelinePosition: 0, value: { type: 'FLOAT', value: 0 }, easing: { type: 'EASE_OUT' } },
        {
          timelinePosition: 0.5,
          value: { type: 'FLOAT', value: 120 },
          easing: { type: 'CUSTOM_SPRING', easingFunctionSpring: { bounce: 0.3 } }
        },
        { timelinePosition: 1.2, value: { type: 'FLOAT', value: 200 }, easing: { type: 'HOLD' } }
      ]
    }
  )
  const tracks = box.manualKeyframeTracks
  expect(tracks.OPACITY).toMatchObject({
    baseValue: { type: 'FLOAT', value: 1 },
    keyframes: [
      { timelinePosition: 0, value: { type: 'FLOAT', value: 0 }, easing: ease(0.2, 0, 0, 1) },
      { timelinePosition: 0.8, value: { type: 'FLOAT', value: 1 }, easing: ease(0.5, 0, 0.5, 1) }
    ]
  })
  const translation = tracks.TRANSLATION_X?.keyframes ?? []
  expect(translation.map((keyframe) => keyframe.easing.type)).toEqual([
    'EASE_OUT',
    'CUSTOM_SPRING',
    'HOLD'
  ])
  expect(translation[0].easing).toEqual({
    type: 'EASE_OUT',
    easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 0.58, y2: 1 }
  })
  const spring = translation[1].easing
  expect('easingFunctionSpring' in spring && spring.easingFunctionSpring?.bounce).toBeCloseTo(
    0.3,
    6
  )
  expect(tracks.TRANSLATION_X?.baseValue).toEqual({ type: 'FLOAT', value: 0 })
})

test('paint and effect tracks read under their paint and effect', () => {
  const { box } = scene()
  box.fills = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }]
  box.effects = [
    {
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 0.25 },
      offset: { x: 0, y: 4 },
      radius: 8,
      spread: 0,
      visible: true,
      blendMode: 'NORMAL'
    }
  ]
  box.applyManualKeyframeTrack(
    { type: 'INDEXED_ITEM', collection: 'fills', index: 0 },
    {
      keyframes: [
        { timelinePosition: 0, value: { type: 'COLOR', value: { r: 1, g: 0, b: 0, a: 1 } } },
        { timelinePosition: 1, value: { type: 'COLOR', value: { r: 0, g: 0, b: 1, a: 1 } } }
      ]
    }
  )
  box.applyManualKeyframeTrack(
    { type: 'INDEXED_ITEM', collection: 'effects', index: 0, field: 'RADIUS' },
    {
      keyframes: [
        { timelinePosition: 0, value: { type: 'FLOAT', value: 0 } },
        { timelinePosition: 1, value: { type: 'FLOAT', value: 24 } }
      ]
    }
  )
  const tracks = box.manualKeyframeTracks
  const fill = tracks.fills?.[0]
  expect(
    fill && 'keyframes' in fill ? fill.keyframes.map((keyframe) => keyframe.value) : []
  ).toEqual([
    { type: 'COLOR', value: { r: 1, g: 0, b: 0, a: 1 } },
    { type: 'COLOR', value: { r: 0, g: 0, b: 1, a: 1 } }
  ])
  expect(tracks.effects?.[0]?.RADIUS?.baseValue).toEqual({ type: 'FLOAT', value: 8 })
  box.removeManualKeyframeTrack({
    type: 'INDEXED_ITEM',
    collection: 'effects',
    index: 0,
    field: 'RADIUS'
  })
  expect(box.manualKeyframeTracks.effects).toBeUndefined()
})

test('a layer in a section plays in its frame’s timeline, not the section’s', () => {
  const { api, frame, box } = scene()
  const section = api.createSection()
  section.appendChild(frame)
  box.setTimelineDuration(frame.id, 5)
  expect(box.timelines).toEqual([{ id: frame.id, duration: 5 }])
  expect(frame.timelines).toEqual([{ id: frame.id, duration: 5 }])
})

test('a section inside a frame plays in that frame’s timeline', () => {
  const { api, frame, box } = scene()
  const section = api.createSection()
  const outer = api.createFrame()
  outer.appendChild(section)
  section.appendChild(frame)
  expect(box.timelines).toEqual([{ id: outer.id, duration: 2 }])
  // Sections in sections on the page still only group frames.
  const page = api.createSection()
  page.appendChild(section)
  expect(box.timelines).toEqual([{ id: frame.id, duration: 2 }])
})

test('a layer plays in its top-level frame’s timeline, 2 s long until set', () => {
  const { api, frame, box } = scene()
  expect(box.timelines).toEqual([{ id: frame.id, duration: 2 }])
  expect(frame.timelines).toEqual([{ id: frame.id, duration: 2 }])
  box.setTimelineDuration(frame.id, 3)
  expect(box.timelines).toEqual([{ id: frame.id, duration: 3 }])
  expect(graphOf(api).getNode(frame.id)?.timeline?.duration).toBe(3)
  expect(() => box.setTimelineDuration(frame.id, 0)).toThrow()
  expect(() => box.setTimelineDuration(box.id, 1)).toThrow()
})

test('animations reads every track with its timeline’s duration and operation', () => {
  const { box } = scene()
  box.applyManualKeyframeTrack(
    { type: 'PROPERTY', name: 'WIDTH' },
    {
      keyframes: [
        { timelinePosition: 0, value: { type: 'FLOAT', value: 80 } },
        { timelinePosition: 1, value: { type: 'FLOAT', value: 160 } }
      ]
    }
  )
  expect(box.animations.WIDTH).toMatchObject({
    baseValue: { type: 'FLOAT', value: 80 },
    timelineDuration: 2,
    tracks: [{ keyframeOperation: 'SET' }]
  })
})

test('a keyframe of another kind than its field is refused', () => {
  const { box } = scene()
  expect(() =>
    box.applyManualKeyframeTrack(
      { type: 'PROPERTY', name: 'OPACITY' },
      { keyframes: [{ timelinePosition: 0, value: { type: 'VECTOR', value: { x: 0, y: 0 } } }] }
    )
  ).toThrow('Expected FLOAT keyframe values, received VECTOR')
  expect(box.manualKeyframeTracks).toEqual({})
})

test('a layer inside an instance takes its motion from its component, as Figma refuses an edit', () => {
  const { api } = scene()
  const component = api.createComponent()
  const child = api.createRectangle()
  component.appendChild(child)
  const instance = component.createInstance()
  const copy = instance.children[0]
  const track = {
    keyframes: [
      { timelinePosition: 0, value: { type: 'FLOAT' as const, value: 0 } },
      { timelinePosition: 1, value: { type: 'FLOAT' as const, value: 1 } }
    ]
  }
  expect(() => copy.applyManualKeyframeTrack({ type: 'PROPERTY', name: 'OPACITY' }, track)).toThrow(
    'This property cannot be overridden in an instance: keyframe-track'
  )
  expect(copy.manualKeyframeTracks).toEqual({})
})

test('a layer of a library definition refuses a track before its slot content is claimed', () => {
  const { api } = scene()
  const card = api.createComponent()
  card.createSlot().appendChild(api.createRectangle())
  const library = api.createComponent()
  library.appendChild(card.createInstance())
  const graph = graphOf(api)
  graph.updateNode(library.id, {
    librarySource: {
      identity: { libraryId: 'design-system', assetKey: 'card', revisionId: 'r1' },
      sourceNodeId: 'source',
      readOnly: true
    }
  })
  const slot = library.findOne((node) => node.type === 'SLOT' && node.parent?.type === 'INSTANCE')
  const content = slot && 'children' in slot ? slot.children[0] : undefined
  if (!content) throw new Error('Missing slot content')
  // Unclaimed content is a copy of the component's, which it follows.
  const copy = graph.getNode(content.id)
  const followed = copy && instanceLayerSource(graph, copy)
  expect(followed).toBeTruthy()
  const track = {
    keyframes: [{ timelinePosition: 0, value: { type: 'FLOAT' as const, value: 0 } }]
  }
  expect(() =>
    content.applyManualKeyframeTrack({ type: 'PROPERTY', name: 'OPACITY' }, track)
  ).toThrow('belongs to library design-system')
  const after = graph.getNode(content.id)
  expect(after && instanceLayerSource(graph, after)).toBe(followed)
})
