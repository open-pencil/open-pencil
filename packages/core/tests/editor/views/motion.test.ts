import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { keyableValueAt } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { createEditor } from '#core/editor'

type Editor = ReturnType<typeof createEditor>
const opened: Editor[] = []
const clocks: { mockRestore(): void }[] = []
afterEach(() => {
  for (const editor of opened.splice(0)) editor.dispose()
  for (const clock of clocks.splice(0)) clock.mockRestore()
})

/** A frame whose 2 s timeline loops unless `loop` says otherwise. */
function setup(loop = true) {
  const editor = createEditor()
  opened.push(editor)
  const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
    timeline: { duration: 2, autoplay: true, loop, muted: false }
  })
  return { editor, frameId: frame.id }
}

/** Stops the clock at `seconds`, which later calls move on. */
function clockAt(seconds: number) {
  let now = seconds * 1000
  const clock = spyOn(performance, 'now').mockImplementation(() => now)
  clocks.push(clock)
  return (later: number) => (now = later * 1000)
}

/** Lets the frame the player asked for run. */
const nextFrame = () => Bun.sleep(40)

describe('the Motion playhead', () => {
  test("stands where it is put, within the frame's timeline, and stops a timeline playing", () => {
    const { editor, frameId } = setup()
    editor.setMotionPlayhead(frameId, 0.5)
    expect(editor.state.motionPlayhead).toEqual({ frameId, time: 0.5, playing: false })
    editor.setMotionPlayhead(frameId, 5)
    expect(editor.state.motionPlayhead?.time).toBe(2)
    editor.setMotionPlayhead(frameId, -1)
    expect(editor.state.motionPlayhead?.time).toBe(0)
  })

  test('plays on from where it stands and starts over at the end of a looping timeline', async () => {
    const { editor, frameId } = setup()
    const setClock = clockAt(10)
    editor.setMotionPlayhead(frameId, 0.5)
    editor.playMotion(frameId)
    expect(editor.state.motionPlayhead).toEqual({ frameId, time: 0.5, playing: true })
    setClock(12)
    await nextFrame()
    expect(editor.state.motionPlayhead?.time).toBeCloseTo(0.5)
    expect(editor.state.motionPlayhead?.playing).toBe(true)
    editor.pauseMotion()
    expect(editor.state.motionPlayhead?.playing).toBe(false)
  })

  test('stops at the end of a timeline that plays once', async () => {
    const { editor, frameId } = setup(false)
    const setClock = clockAt(0)
    editor.playMotion(frameId)
    setClock(3)
    await nextFrame()
    expect(editor.state.motionPlayhead).toEqual({ frameId, time: 2, playing: false })
  })

  test('goes away with the document it stood in', () => {
    const { editor, frameId } = setup()
    editor.setMotionPlayhead(frameId, 1)
    editor.replaceGraph(new SceneGraph())
    expect(editor.state.motionPlayhead).toBeNull()
  })
})

/** A card in the frame, its opacity keyed at 0 s and 0.6 s. */
function withCard() {
  const { editor, frameId } = setup()
  const linear = easingPreset('LINEAR')
  const card = editor.graph.createNode('RECTANGLE', frameId, {
    x: 40,
    keyframeTracks: {
      opacity: {
        operation: 'SET',
        keyframes: [
          { time: 0, value: { type: 'FLOAT', value: 0 }, easing: linear },
          { time: 0.6, value: { type: 'FLOAT', value: 1 }, easing: linear }
        ]
      }
    }
  })
  return { editor, frameId, cardId: card.id }
}

describe('keying at the playhead', () => {
  test("a field keyed for the first time moves from its old value at the layer's keyframe before", () => {
    // Figma keys a rotation typed at 1 s as the old angle at 0.6 s and the new one at 1 s.
    const { editor, frameId, cardId } = withCard()
    editor.setMotionPlayhead(frameId, 1)
    editor.keyLayerField(cardId, 'rotation', 45)
    const node = editor.graph.getNode(cardId)
    if (!node) throw new Error('card')
    expect(node.keyframeTracks['motion/rotation']?.keyframes.map((k) => k.time)).toEqual([0.6, 1])
    expect(keyableValueAt(node, 'rotation', 1)).toBeCloseTo(45)
    expect(keyableValueAt(node, 'rotation', 0.6)).toBeCloseTo(0)
    expect(node.rotation).toBe(0)
  })

  test('a position is keyed as a move from where the layer stands, in one undo step', () => {
    const { editor, frameId, cardId } = withCard()
    editor.setMotionPlayhead(frameId, 1)
    editor.keyLayerField(cardId, 'x', 200)
    const keyed = editor.graph.getNode(cardId)
    expect(keyed?.x).toBe(40)
    expect(keyed && keyableValueAt(keyed, 'x', 1)).toBe(200)
    editor.undo.undo()
    expect(editor.graph.getNode(cardId)?.keyframeTracks['motion/translationX']).toBeUndefined()
  })

  test("the keyframe button takes a field's keyframe at the playhead away, and keys it again", () => {
    const { editor, frameId, cardId } = withCard()
    editor.setMotionPlayhead(frameId, 0.6)
    editor.toggleLayerKeyframe(cardId, 'opacity')
    expect(
      editor.graph.getNode(cardId)?.keyframeTracks.opacity?.keyframes.map((k) => k.time)
    ).toEqual([0])
    editor.toggleLayerKeyframe(cardId, 'opacity')
    expect(
      editor.graph.getNode(cardId)?.keyframeTracks.opacity?.keyframes.map((k) => k.time)
    ).toEqual([0, 0.6])
  })
})

describe('a move on the canvas with the timeline open', () => {
  test('keys the axis it moved along, linearly, and leaves where the layer stands', () => {
    // Figma: a card dragged 24 down at 1 s keys Y as 0 at its keyframe before, 0.6 s, and +24 at 1 s.
    const { editor, frameId, cardId } = withCard()
    editor.setMotionPlayhead(frameId, 1)
    expect(editor.keyLayerMove(new Map([[cardId, { x: 0, y: 24 }]]))).toBe(true)
    const node = editor.graph.getNode(cardId)
    const track = node?.keyframeTracks['motion/translationY']
    expect(track?.keyframes.map((k) => [k.time, k.value])).toEqual([
      [0.6, { type: 'FLOAT', value: 0 }],
      [1, { type: 'FLOAT', value: 24 }]
    ])
    expect(track?.keyframes.every((k) => k.easing.easing === 'LINEAR')).toBe(true)
    expect(node?.keyframeTracks['motion/translationX']).toBeUndefined()
    expect(node?.y).toBe(0)
  })

  test('keys nothing while no timeline is open, or for a layer off it', () => {
    const { editor, frameId, cardId } = withCard()
    expect(editor.keyLayerMove(new Map([[cardId, { x: 10, y: 0 }]]))).toBe(false)
    const outside = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {})
    editor.setMotionPlayhead(frameId, 1)
    expect(editor.keyLayerMove(new Map([[outside.id, { x: 10, y: 0 }]]))).toBe(false)
    expect(editor.graph.getNode(cardId)?.keyframeTracks['motion/translationX']).toBeUndefined()
  })
})

describe('a resize held on the timeline', () => {
  test('keys the size it ends as and leaves the layer its own, in one undo step', () => {
    const { editor, frameId, cardId } = withCard()
    editor.setMotionPlayhead(frameId, 1)
    expect(editor.holdLayerMotion(cardId, { x: 1, y: 0.5 })).toBe(true)
    // The resize as it would commit outside Motion.
    editor.keyHeldMotion(cardId, 'Resize', () =>
      editor.updateNodeWithUndo(cardId, { width: 160 }, 'Resize')
    )
    const node = editor.graph.getNode(cardId)
    expect(node?.width).toBe(100)
    expect(node?.keyframeTracks.width?.keyframes.map((k) => [k.time, k.value])).toEqual([
      [0.6, { type: 'FLOAT', value: 100 }],
      [1, { type: 'FLOAT', value: 160 }]
    ])
    expect(editor.state.motionPlayhead?.held).toEqual({})
    editor.undo.undo()
    expect(editor.graph.getNode(cardId)?.keyframeTracks.width).toBeUndefined()
    expect(editor.graph.getNode(cardId)?.width).toBe(100)
  })

  test('holds no container, whose resize reaches its children', () => {
    const { editor, frameId } = withCard()
    const group = editor.graph.createNode('FRAME', frameId, {})
    editor.graph.createNode('RECTANGLE', group.id, {})
    editor.setMotionPlayhead(frameId, 1)
    expect(editor.holdLayerMotion(group.id)).toBe(false)
  })
})

describe('a held layer while the timeline plays', () => {
  test('stays held as the playhead moves on, so its edit is still keyed', async () => {
    const { editor, frameId, cardId } = withCard()
    const setClock = clockAt(0)
    editor.setMotionPlayhead(frameId, 0.2)
    editor.holdLayerMotion(cardId)
    editor.playMotion(frameId)
    setClock(0.5)
    await nextFrame()
    expect(Object.keys(editor.state.motionPlayhead?.held ?? {})).toEqual([cardId])
    editor.pauseMotion()
  })
})

describe('disposing the editor', () => {
  test('stops a playing timeline, which would go on asking to draw', async () => {
    const { editor, frameId } = setup()
    const setClock = clockAt(0)
    editor.playMotion(frameId)
    editor.dispose()
    expect(editor.state.motionPlayhead).toBeNull()
    setClock(1)
    await nextFrame()
    expect(editor.state.motionPlayhead).toBeNull()
  })
})
