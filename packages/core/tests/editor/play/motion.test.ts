import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { createEditor, liveFrames } from '@open-pencil/core'
import { DEFAULT_MOTION_TIMELINE } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { previewMoments } from '#core/editor/views/preview'

/** The clock preview reads, moved by hand, in seconds. */
let now = 100
let clock: ReturnType<typeof spyOn> | undefined
beforeEach(() => {
  now = 100
  clock = spyOn(performance, 'now').mockImplementation(() => now * 1000)
})
/** The editors a test opens, disposed after it whether it passes or not. */
const opened: ReturnType<typeof createEditor>[] = []
const open = () => {
  const editor = createEditor()
  opened.push(editor)
  return editor
}
afterEach(() => {
  clock?.mockRestore()
  for (const editor of opened.splice(0)) editor.dispose()
})

/** An editor on a page with a looping 2 s frame and a 1 s frame that waits to be started. */
function animated() {
  const editor = open()
  const pageId = editor.state.currentPageId
  const fade = {
    opacity: {
      operation: 'SET' as const,
      keyframes: [
        { time: 0, value: { type: 'FLOAT' as const, value: 0 }, easing: easingPreset('LINEAR') },
        { time: 1, value: { type: 'FLOAT' as const, value: 1 }, easing: easingPreset('LINEAR') }
      ]
    }
  }
  const looping = editor.graph.createNode('FRAME', pageId, {
    width: 100,
    height: 100,
    timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 2, loop: true, autoplay: true }
  })
  editor.graph.createNode('RECTANGLE', looping.id, { width: 10, height: 10, keyframeTracks: fade })
  const waiting = editor.graph.createNode('FRAME', pageId, {
    x: 200,
    width: 100,
    height: 100,
    timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 1, loop: false, autoplay: false }
  })
  editor.graph.createNode('RECTANGLE', waiting.id, { width: 10, height: 10, keyframeTracks: fade })
  return { editor, looping: looping.id, waiting: waiting.id }
}

describe("preview plays frames' timelines", () => {
  test('a frame in a section plays its own timeline, past the 2 s default', () => {
    const { editor, looping } = animated()
    const section = editor.graph.createNode('SECTION', editor.state.currentPageId)
    editor.graph.reparentNode(looping, section.id)
    editor.graph.updateNode(looping, { timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 5 } })
    editor.startPlay()
    now += 3
    expect(editor.playTimelineTime(looping)).toBeCloseTo(3)
  })

  test('frames in one section play on the canvas each on its own timeline', () => {
    const { editor, looping, waiting } = animated()
    const { graph, state } = editor
    graph.deleteNode(waiting)
    const section = graph.createNode('SECTION', state.currentPageId)
    const [layer] = graph.getChildren(looping)
    const other = graph.createNode('FRAME', section.id, {
      timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 5 }
    })
    const slow = graph.createNode('RECTANGLE', other.id, { keyframeTracks: layer.keyframeTracks })
    graph.reparentNode(looping, section.id)
    editor.startPlay()
    now += 2.5
    const { frames } = liveFrames(graph, state)
    expect(frames.map(({ frameId, layerIds }) => [frameId, layerIds])).toEqual([
      [other.id, [slow.id]],
      [looping, [layer.id]]
    ])
    // The 2 s frame is half a second into its second turn; the 5 s one is still in its first.
    const times = previewMoments(graph, frames, now).map(({ time }) => time)
    expect(times[0]).toBeCloseTo(2.5)
    expect(times[1]).toBeCloseTo(0.5)
  })

  test('a section played in place plays its frames, and says so', () => {
    const { editor, looping } = animated()
    const section = editor.graph.createNode('SECTION', editor.state.currentPageId)
    editor.graph.reparentNode(looping, section.id)
    editor.playFrame(section.id)
    expect(editor.framePlay(section.id).state).toBe('playing')
    expect(liveFrames(editor.graph, editor.state).frames.map(({ frameId }) => frameId)).toEqual([
      looping
    ])
  })

  test('a frame plays from when preview opens, starting over when it loops', () => {
    const { editor, looping } = animated()
    expect(editor.playTimelineTime(looping)).toBeNull()
    editor.startPlay()
    now += 1.5
    expect(editor.playTimelineTime(looping)).toBeCloseTo(1.5)
    now += 1
    expect(editor.playTimelineTime(looping)).toBeCloseTo(0.5)
    expect(editor.playMotionState()).toBe('playing')
  })

  test('pausing holds every timeline where it is, and playing goes on from there', () => {
    const { editor, looping } = animated()
    editor.startPlay()
    now += 0.5
    editor.togglePlayMotion()
    expect(editor.playMotionState()).toBe('paused')
    now += 10
    expect(editor.playTimelineTime(looping)).toBeCloseTo(0.5)
    editor.togglePlayMotion()
    now += 0.25
    expect(editor.playTimelineTime(looping)).toBeCloseTo(0.75)
  })

  test('a timeline that waits to be started stays at its start until preview is reset', () => {
    const { editor, looping, waiting } = animated()
    editor.startPlay()
    now += 0.5
    expect(editor.playTimelineTime(waiting)).toBe(0)
    editor.resetPlay()
    now += 0.25
    expect(editor.playTimelineTime(waiting)).toBeCloseTo(0.25)
    // Reset starts every timeline over.
    expect(editor.playTimelineTime(looping)).toBeCloseTo(0.25)
  })

  test('a page without motion offers nothing to pause', () => {
    const editor = open()
    editor.graph.createNode('FRAME', editor.state.currentPageId, { width: 10, height: 10 })
    editor.startPlay()
    expect(editor.playMotionState()).toBeNull()
  })
})

describe("preview's frames", () => {
  /**
   * Whether the editor asks for `count` repaints before `deadline` ms of real time pass, counting
   * from just before `action`: the frame loop runs, however slowly the machine draws its frames.
   */
  async function repaints(
    editor: ReturnType<typeof createEditor>,
    count: number,
    /** What makes them, run once the count has started, so its own repaints count too. */
    action: () => void = () => undefined,
    deadline = 2000
  ) {
    clock?.mockRestore()
    const { promise, resolve } = Promise.withResolvers<boolean>()
    let seen = 0
    const off = editor.onEditorEvent('repaint:requested', () => {
      seen++
      if (seen >= count) resolve(true)
    })
    const timer = setTimeout(() => resolve(false), deadline)
    action()
    const reached = await promise
    clearTimeout(timer)
    off()
    return reached
  }

  /** How many repaints the editor asks for over `ms` of real time. */
  async function repaintsOver(editor: ReturnType<typeof createEditor>, ms: number) {
    let count = 0
    const off = editor.onEditorEvent('repaint:requested', () => count++)
    clock?.mockRestore()
    await Bun.sleep(ms)
    off()
    return count
  }

  test('start drawing once preview turns to a page with motion', async () => {
    const { editor } = animated()
    const animatedPage = editor.state.currentPageId
    const still = editor.graph.addPage('Still')
    await editor.switchPage(still.id)
    editor.startPlay()
    expect(await repaintsOver(editor, 80)).toBe(0)
    await editor.switchPage(animatedPage)
    expect(await repaints(editor, 3)).toBe(true)
    editor.stopPlay()
  })

  test('stop drawing once every timeline that plays once has ended', async () => {
    clock?.mockRestore()
    const editor = open()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 100,
      height: 100,
      timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 0.1, loop: false, autoplay: true }
    })
    editor.graph.createNode('RECTANGLE', frame.id, {
      width: 10,
      height: 10,
      keyframeTracks: {
        opacity: {
          operation: 'SET',
          keyframes: [
            { time: 0, value: { type: 'FLOAT', value: 0 }, easing: easingPreset('LINEAR') },
            { time: 0.1, value: { type: 'FLOAT', value: 1 }, easing: easingPreset('LINEAR') }
          ]
        }
      }
    })
    editor.startPlay()
    await Bun.sleep(200)
    expect(await repaintsOver(editor, 100)).toBe(0)
    // Reset plays it again, and it stops again at its end.
    // Its own repaint, and the loop's first frame, which draws even when the timeline has ended.
    expect(await repaints(editor, 2, () => editor.resetPlay())).toBe(true)
  })

  test('draw again when a timeline that had ended is lengthened', async () => {
    clock?.mockRestore()
    const editor = open()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      width: 100,
      height: 100,
      timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 0.1, loop: false, autoplay: true }
    })
    editor.graph.createNode('RECTANGLE', frame.id, {
      width: 10,
      height: 10,
      keyframeTracks: {
        opacity: {
          operation: 'SET',
          keyframes: [
            { time: 0, value: { type: 'FLOAT', value: 0 }, easing: easingPreset('LINEAR') },
            { time: 5, value: { type: 'FLOAT', value: 1 }, easing: easingPreset('LINEAR') }
          ]
        }
      }
    })
    editor.startPlay()
    await Bun.sleep(200)
    expect(await repaintsOver(editor, 60)).toBe(0)
    editor.updateNode(frame.id, {
      timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 10, loop: false, autoplay: true }
    })
    expect(await repaints(editor, 3)).toBe(true)
  })

  test('stop drawing when preview ends or the editor is disposed', async () => {
    const { editor } = animated()
    editor.startPlay()
    editor.stopPlay()
    expect(await repaintsOver(editor, 80)).toBe(0)
    editor.startPlay()
    editor.dispose()
    expect(await repaintsOver(editor, 80)).toBe(0)
  })
})
