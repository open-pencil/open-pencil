import { afterEach, describe, expect, test } from 'bun:test'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { fontManager } from '@open-pencil/core/text'
import type { SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import {
  createEditor,
  LayerThumbnails,
  type Editor,
  type LayerThumbnail,
  type LayerThumbnailListener
} from '#core/editor'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))

let editor: Editor
let thumbnails: LayerThumbnails

afterEach(() => {
  thumbnails.dispose()
  editor.dispose()
})

/** Delays and frames that run only when the test says, so drawing happens where it looks. */
function manualScheduler() {
  const delays = new Set<{ run: () => void; delayMs: number }>()
  const frames = new Set<() => void>()
  return {
    delays,
    delay(run: () => void, delayMs: number) {
      const task = { run, delayMs }
      delays.add(task)
      return () => delays.delete(task)
    },
    frame(run: () => void) {
      frames.add(run)
      return () => frames.delete(run)
    },
    /** Runs what is waiting: the delays that have passed, then the frames. */
    advance() {
      // What these schedule waits for the next advance.
      const dueDelays = Array.from(delays)
      delays.clear()
      for (const task of dueDelays) task.run()
      const dueFrames = Array.from(frames)
      frames.clear()
      for (const run of dueFrames) run()
    }
  }
}

function setUp() {
  editor = createEditor()
  const scheduler = manualScheduler()
  thumbnails = new LayerThumbnails(
    {
      get graph() {
        return editor.graph
      },
      renderer,
      isInteractiveEditing: () => editor.isInteractiveEditing(),
      onEditorEvent: editor.onEditorEvent
    },
    {
      budgetMs: Infinity,
      delay: scheduler.delay,
      frame: scheduler.frame
    }
  )
  const pageId = editor.state.currentPageId
  const frame = editor.graph.createNode('FRAME', pageId, { width: 200, height: 100 })
  const inner = editor.graph.createNode('RECTANGLE', frame.id, { width: 20, height: 20 })
  const other = editor.graph.createNode('FRAME', pageId, { x: 400, width: 50, height: 50 })
  return { scheduler, frame, inner, other }
}

/** Records each thumbnail a watch hears. */
function heard(node: SceneNode, size = 64) {
  const drawn: Array<LayerThumbnail | null> = []
  const listener: LayerThumbnailListener = (thumbnail) => drawn.push(thumbnail)
  const stop = thumbnails.watch({ nodeId: node.id, size }, listener)
  return { drawn, stop }
}

describe('layer thumbnails', () => {
  test('draw a watched layer once, its longest side the size asked for', () => {
    const { scheduler, frame } = setUp()
    const { drawn } = heard(frame)
    expect(drawn).toHaveLength(0)

    scheduler.advance()

    expect(drawn).toHaveLength(1)
    const { pixels, bounds } = expectDefined(drawn[0], 'thumbnail')
    expect([pixels.width, pixels.height]).toEqual([64, 32])
    expect(bounds).toEqual({ minX: 0, minY: 0, maxX: 200, maxY: 100 })
    scheduler.advance()
    expect(drawn).toHaveLength(1)
  })

  test('draw a layer again after an edit inside it, but not after one elsewhere', () => {
    const { scheduler, frame, inner, other } = setUp()
    const { drawn } = heard(frame)
    scheduler.advance()

    editor.graph.updateNode(other.id, { width: 80 })
    scheduler.advance()
    expect(drawn).toHaveLength(1)

    editor.graph.updateNode(inner.id, { x: 40 })
    editor.graph.updateNode(inner.id, { x: 60 })
    scheduler.advance()
    expect(drawn).toHaveLength(2)
  })

  test('wait for the edits to pause, drawing once for several', () => {
    const { scheduler, frame, inner } = setUp()
    const { drawn } = heard(frame)
    scheduler.advance()

    editor.graph.updateNode(inner.id, { x: 40 })
    editor.graph.updateNode(inner.id, { x: 60 })

    expect([...scheduler.delays].map((task) => task.delayMs)).toEqual([150])
    scheduler.advance()
    expect(drawn).toHaveLength(2)
  })

  test('wait out an interactive edit', () => {
    const { scheduler, frame, inner } = setUp()
    const { drawn } = heard(frame)
    scheduler.advance()

    const endEdit = editor.beginInteractiveEdit()
    editor.graph.updateNode(inner.id, { x: 40 })
    scheduler.advance()
    expect(drawn).toHaveLength(1)

    endEdit()
    scheduler.advance()
    expect(drawn).toHaveLength(2)
  })

  test('show a current thumbnail again at once, and draw a stale one again', () => {
    const { scheduler, frame, inner } = setUp()
    const first = heard(frame)
    scheduler.advance()
    first.stop()

    const again = heard(frame)
    expect(again.drawn).toEqual([first.drawn[0]])
    again.stop()

    editor.graph.updateNode(inner.id, { x: 40 })
    const stale = heard(frame)
    expect(stale.drawn).toHaveLength(0)
    scheduler.advance()
    expect(stale.drawn).toHaveLength(1)
  })

  test('hear nothing drawn for a layer that is deleted', () => {
    const { scheduler, frame } = setUp()
    const { drawn } = heard(frame)
    scheduler.advance()

    editor.graph.deleteNode(frame.id)
    scheduler.advance()

    expect(drawn.at(-1)).toBeNull()
  })

  test('draw every layer again when a font loads', async () => {
    const { scheduler, frame, other } = setUp()
    const first = heard(frame)
    const second = heard(other)
    scheduler.advance()

    await fontManager.markLoaded('Thumbnail Events Sans', 'Bold', new ArrayBuffer(8))
    scheduler.advance()

    expect([first.drawn.length, second.drawn.length]).toEqual([2, 2])
  })
})
