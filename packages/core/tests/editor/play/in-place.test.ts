import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import {
  createEditor,
  createDefaultEditorState,
  liveFrames,
  liveTimelineTime
} from '@open-pencil/core'
import { DEFAULT_MOTION_TIMELINE } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { nextFrame } from '#core/editor/next-frame'
import { framePlay } from '#core/editor/play/in-place'

/** The clock timelines read, moved by hand, in seconds. */
let now = 100
let clock: ReturnType<typeof spyOn> | undefined
let editor: ReturnType<typeof createEditor>
beforeEach(() => {
  now = 100
  clock = spyOn(performance, 'now').mockImplementation(() => now * 1000)
  editor = createEditor()
})
afterEach(() => {
  editor.dispose()
  clock?.mockRestore()
})

/** A looping 2 s frame whose one layer fades, under `parentId`. */
function animatedFrame(parentId = editor.state.currentPageId) {
  const frame = editor.graph.createNode('FRAME', parentId, {
    width: 100,
    height: 100,
    timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 2, loop: true, autoplay: true }
  })
  const linear = easingPreset('LINEAR')
  const layer = editor.graph.createNode('TEXT', frame.id, {
    text: 'Hello',
    keyframeTracks: {
      opacity: {
        operation: 'SET',
        keyframes: [
          { time: 0, value: { type: 'FLOAT', value: 0 }, easing: linear },
          { time: 1, value: { type: 'FLOAT', value: 1 }, easing: linear }
        ]
      }
    }
  })
  return { id: frame.id, layerId: layer.id }
}

const playing = () => liveFrames(editor.graph, editor.state).inPlace

test('frames play in place on clocks of their own while the canvas stays in editing', () => {
  const first = animatedFrame().id
  const second = animatedFrame().id
  editor.playFrame(first)
  now += 0.5
  editor.playFrame(second)
  now += 0.25
  expect(editor.state.canvasView.id).toBe('edit')
  expect(editor.playTimelineTime(first)).toBeCloseTo(0.75)
  expect(editor.playTimelineTime(second)).toBeCloseTo(0.25)

  editor.toggleFrameMotion(first)
  now += 0.5
  expect(editor.framePlay(first).state).toBe('paused')
  expect(editor.playTimelineTime(first)).toBeCloseTo(0.75)
  expect(editor.playTimelineTime(second)).toBeCloseTo(0.75)

  editor.resetFrame(first)
  expect(editor.framePlay(first).state).toBe('playing')
  expect(editor.playTimelineTime(first)).toBe(0)
  editor.stopFrame(first)
  expect(editor.framePlay(first).state).toBeNull()
  expect(playing()).toEqual([second])
})

test('a frame with nothing to play does not play', () => {
  const still = editor.graph.createNode('FRAME', editor.state.currentPageId).id
  expect(editor.framePlay(still).playable).toBe(false)
  editor.playFrame(still)
  expect(playing()).toEqual([])
})

test('a frame in a section plays without the frames around it', () => {
  const section = editor.graph.createNode('SECTION', editor.state.currentPageId)
  const played = animatedFrame(section.id)
  editor.graph.updateNode(played.id, {
    timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 4 }
  })
  animatedFrame(section.id)
  editor.playFrame(played.id)
  // The frame plays its own timeline, which loops at 4 s here.
  now += 3
  const { frames } = liveFrames(editor.graph, editor.state)
  expect(frames.map(({ frameId, layerIds }) => [frameId, layerIds])).toEqual([
    [played.id, [played.layerId]]
  ])
  expect(editor.playTimelineTime(played.id)).toBeCloseTo(3)
})

test('a playing frame draws as designed while its text is edited, and plays on after', () => {
  const { id, layerId } = animatedFrame()
  editor.playFrame(id)
  editor.state.editingTextId = layerId
  expect(playing()).toEqual([])
  editor.state.editingTextId = null
  expect(playing()).toEqual([id])
})

test('previewing the page takes over the frames played in place, and leaving it stops them', () => {
  const { id } = animatedFrame()
  editor.playFrame(id)
  editor.startPlay()
  expect(playing()).toBeNull()
  editor.stopPlay()
  expect(playing()).toEqual([])
})

test('a deleted frame stops playing', () => {
  const { id } = animatedFrame()
  editor.playFrame(id)
  editor.select([id])
  editor.deleteSelected()
  expect(playing()).toEqual([])
})

test('the Motion timeline holds the frames on it at its playhead, and only those', () => {
  const section = editor.graph.createNode('SECTION', editor.state.currentPageId)
  const held = animatedFrame(section.id).id
  const free = animatedFrame().id
  editor.playFrame(held)
  editor.playFrame(free)
  editor.setMotionPlayhead(section.id, 0.4)
  now += 0.25
  expect(editor.playTimelineTime(held)).toBeCloseTo(0.4)
  expect(editor.playTimelineTime(free)).toBeCloseTo(0.25)
  // Playing a frame again takes it back from the timeline.
  editor.stopFrame(held)
  editor.playFrame(held)
  expect(editor.state.motionPlayhead).toBeNull()
})

test('playing a section takes the frames in it back from the Motion timeline', () => {
  const section = editor.graph.createNode('SECTION', editor.state.currentPageId)
  const { id } = animatedFrame(section.id)
  editor.setMotionPlayhead(id, 0.4)
  editor.playFrame(section.id)
  now += 0.25
  expect(editor.state.motionPlayhead).toBeNull()
  expect(editor.playTimelineTime(id)).toBeCloseTo(0.25)
  // So does starting it over.
  editor.setMotionPlayhead(id, 0.4)
  expect(editor.playTimelineTime(id)).toBeCloseTo(0.4)
  editor.resetFrame(section.id)
  expect(editor.state.motionPlayhead).toBeNull()
})

test('a frame inside one that plays is played once, as part of it', () => {
  const outer = animatedFrame().id
  const inner = animatedFrame(outer).id
  editor.playFrame(inner)
  editor.playFrame(outer)
  expect(playing()).toEqual([outer])
  expect(editor.playTimelineTime(inner)).toBeNull()
  expect(editor.playTimelineTime(outer)).not.toBeNull()
})

test('each canvas of a document reads the clock of its own runs', () => {
  const { id } = animatedFrame()
  editor.playFrame(id)
  const other = createDefaultEditorState(editor.state.currentPageId)
  now += 0.5
  expect(liveTimelineTime(editor.graph, editor.state, id)).toBeCloseTo(0.5)
  expect(liveTimelineTime(editor.graph, other, id)).toBeNull()
})

test('editors sharing a graph each see when a frame can play', () => {
  const { graph, state: first } = editor
  const second = createDefaultEditorState(first.currentPageId)
  const frame = graph.createNode('FRAME', first.currentPageId)
  const version = first.sceneVersion
  expect(framePlay(graph, first, frame.id).playable).toBe(false)

  graph.updateNode(frame.id, { motionPresets: [{ kind: 'rotation', settings: {}, offset: 0 }] })
  second.sceneVersion = version
  expect(framePlay(graph, second, frame.id).playable).toBe(true)
})

test('a frame plays on once a path edited in it is left', async () => {
  const { id } = animatedFrame()
  const path = editor.graph.createNode('VECTOR', id, {
    width: 10,
    height: 10,
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 10 }
      ],
      segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
      regions: []
    }
  })
  editor.playFrame(id)
  for (const commit of [true, false]) {
    editor.enterNodeEditMode(path.id)
    expect(playing()).toEqual([])
    // The frame already asked for finds nothing playing, and asks for no more.
    await new Promise<void>((resolve) => {
      nextFrame(resolve)
    })
    let repaints = 0
    const stop = editor.onEditorEvent('repaint:requested', () => repaints++)
    editor.exitNodeEditMode(commit)
    stop()
    expect(playing()).toEqual([id])
    expect(repaints).toBeGreaterThan(0)
  }
})

test('a page preview lets go of what played in place before it', () => {
  const { id } = animatedFrame()
  editor.playFrame(id)
  const inPlace = liveFrames(editor.graph, editor.state)
  const { canvasView } = editor.state
  expect(liveFrames(editor.graph, editor.state)).toBe(inPlace)
  editor.state.canvasView = {
    id: 'play',
    revision: 0,
    motion: { startedAt: now, pausedAt: null, started: true }
  }
  expect(playing()).toBeNull()
  editor.state.canvasView = canvasView
  expect(liveFrames(editor.graph, editor.state)).not.toBe(inPlace)
})
