import { afterAll, afterEach, describe, expect, test } from 'bun:test'

import { addOutlineSource, BLACK, patternOf, TILE } from '#core-tests/helpers/patterns'
import { noop } from 'es-toolkit'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { fontManager } from '@open-pencil/core/text'
import type { SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { paint } from '@open-pencil/test-support/paints'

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
afterAll(() => renderer.destroy())

let editor: Editor
let thumbnails: LayerThumbnails

afterEach(() => {
  thumbnails.dispose()
  editor.dispose()
})

/** A clock, delays, and frames that move only when the test says, so drawing happens where it looks. */
function manualScheduler() {
  let time = 0
  const delays = new Set<{ run: () => void; delayMs: number; due: number }>()
  const frames = new Set<() => void>()

  /** Runs the delays that have passed and the frames waiting, once each; whether any ran. */
  function runDue(): boolean {
    const dueDelays = Array.from(delays).filter((task) => task.due <= time)
    for (const task of dueDelays) delays.delete(task)
    const dueFrames = Array.from(frames)
    frames.clear()
    for (const task of dueDelays) task.run()
    for (const run of dueFrames) run()
    return dueDelays.length + dueFrames.length > 0
  }

  return {
    delays,
    now: () => time,
    delay(run: () => void, delayMs: number) {
      const task = { run, delayMs, due: time + delayMs }
      delays.add(task)
      return () => delays.delete(task)
    },
    frame(run: () => void) {
      frames.add(run)
      return () => frames.delete(run)
    },
    /** Moves the clock on by `ms` and runs what has come due, and what that schedules meanwhile. */
    advance(ms = 1000) {
      time += ms
      for (let round = 0; round < 100 && runDue(); round++);
    }
  }
}

function setUp() {
  editor = createEditor()
  const scheduler = manualScheduler()
  const host = {
    get graph() {
      return editor.graph
    },
    renderer: renderer as SkiaRenderer | null,
    isInteractiveEditing: () => editor.isInteractiveEditing(),
    onEditorEvent: editor.onEditorEvent
  }
  thumbnails = new LayerThumbnails(host, {
    budgetMs: Infinity,
    delay: scheduler.delay,
    frame: scheduler.frame,
    now: scheduler.now
  })
  const pageId = editor.state.currentPageId
  const frame = editor.graph.createNode('FRAME', pageId, { width: 200, height: 100 })
  const inner = editor.graph.createNode('RECTANGLE', frame.id, { width: 20, height: 20 })
  const other = editor.graph.createNode('FRAME', pageId, { x: 400, width: 50, height: 50 })
  return { scheduler, host, frame, inner, other }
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

  test('keep an edited layer waiting for edits to pause while a new layer is drawn', () => {
    const { scheduler, frame, inner, other } = setUp()
    const edited = heard(frame)
    scheduler.advance()

    editor.graph.updateNode(inner.id, { x: 40 })
    const added = heard(other)
    scheduler.advance(10)
    expect([edited.drawn.length, added.drawn.length]).toEqual([1, 1])

    scheduler.advance(200)
    expect(edited.drawn).toHaveLength(2)
  })

  test('flushing before there is a renderer keeps the thumbnails waiting for one', () => {
    const { scheduler, host, frame } = setUp()
    host.renderer = null
    const { drawn } = heard(frame)

    thumbnails.flush()
    expect(drawn).toHaveLength(0)

    host.renderer = renderer
    scheduler.advance()
    expect(drawn).toHaveLength(1)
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

  test('draw a layer again after an edit inside the pattern source it repeats', () => {
    const { scheduler, frame, inner, other } = setUp()
    const source = addOutlineSource(editor.graph, editor.state.currentPageId)
    const outline = expectDefined(editor.graph.getChildren(source.id)[0], 'outline')
    editor.graph.updateNode(inner.id, { fills: [patternOf(source.id)] })
    const container = heard(frame)
    const filled = heard(inner)
    const unrelated = heard(other)
    scheduler.advance()

    editor.graph.updateNode(outline.id, { x: 1 })
    scheduler.advance()

    expect([container.drawn.length, filled.drawn.length, unrelated.drawn.length]).toEqual([2, 2, 1])
  })

  test('wait for edits to a pattern source to pause before drawing the layer again', () => {
    const { scheduler, inner } = setUp()
    const source = addOutlineSource(editor.graph, editor.state.currentPageId)
    const outline = expectDefined(editor.graph.getChildren(source.id)[0], 'outline')
    editor.graph.updateNode(inner.id, { fills: [patternOf(source.id)] })
    const { drawn } = heard(inner)
    scheduler.advance()

    editor.graph.updateNode(outline.id, { x: 1 })
    scheduler.advance(100)
    editor.graph.updateNode(outline.id, { x: 2 })
    scheduler.advance(60)
    expect(drawn).toHaveLength(1)

    scheduler.advance(100)
    expect(drawn).toHaveLength(2)
  })

  test('draw a layer again after an edit inside the pattern source its text decoration repeats', () => {
    const { scheduler } = setUp()
    const pageId = editor.state.currentPageId
    const source = addOutlineSource(editor.graph, pageId)
    const outline = expectDefined(editor.graph.getChildren(source.id)[0], 'outline')
    const text = editor.graph.createNode('TEXT', pageId, {
      y: 200,
      width: 80,
      height: 20,
      text: 'Link',
      textDecoration: 'UNDERLINE',
      textDecorationFills: [patternOf(source.id)]
    })
    const { drawn } = heard(text)
    scheduler.advance()

    editor.graph.updateNode(outline.id, { x: 1 })
    scheduler.advance()

    expect(drawn).toHaveLength(2)
  })

  test('draw each layer once when drawing is immediate and two layers share a pattern source', () => {
    editor = createEditor()
    const pageId = editor.state.currentPageId
    const host = {
      get graph() {
        return editor.graph
      },
      renderer: renderer as SkiaRenderer | null,
      isInteractiveEditing: () => editor.isInteractiveEditing(),
      onEditorEvent: editor.onEditorEvent
    }
    const runNow = (run: () => void) => {
      run()
      return noop
    }
    thumbnails = new LayerThumbnails(host, {
      budgetMs: Infinity,
      settleMs: 0,
      delay: runNow,
      frame: runNow
    })
    const source = addOutlineSource(editor.graph, pageId)
    const outline = expectDefined(editor.graph.getChildren(source.id)[0], 'outline')
    const layers = [0, 100].map((x) =>
      editor.graph.createNode('RECTANGLE', pageId, {
        x,
        width: 20,
        height: 20,
        fills: [patternOf(source.id)]
      })
    )
    const draws = layers.map(() => 0)
    const tooManyDraws = 10
    layers.forEach((layer, index) => {
      thumbnails.watch({ nodeId: layer.id, size: 64 }, () => {
        draws[index] = (draws[index] ?? 0) + 1
        if ((draws[index] ?? 0) > tooManyDraws) {
          throw new Error('thumbnail drawn again and again')
        }
      })
    })

    editor.graph.updateNode(outline.id, { x: 1 })

    expect(draws).toEqual([2, 2])
  })

  test('draw a layer again after an edit inside a source its pattern source repeats', () => {
    const { scheduler, inner } = setUp()
    const pageId = editor.state.currentPageId
    const nested = addOutlineSource(editor.graph, pageId, { x: 500 })
    const outline = expectDefined(editor.graph.getChildren(nested.id)[0], 'outline')
    const source = addOutlineSource(editor.graph, pageId, { fills: [patternOf(nested.id)] })
    editor.graph.updateNode(inner.id, { fills: [patternOf(source.id)] })
    const { drawn } = heard(inner)
    scheduler.advance()

    editor.graph.updateNode(outline.id, { x: 1 })
    scheduler.advance()

    expect(drawn).toHaveLength(2)
  })

  test('draw a kept thumbnail again after an edit inside its pattern source', () => {
    const { scheduler, inner } = setUp()
    const source = addOutlineSource(editor.graph, editor.state.currentPageId)
    const outline = expectDefined(editor.graph.getChildren(source.id)[0], 'outline')
    editor.graph.updateNode(inner.id, { fills: [patternOf(source.id)] })
    const first = heard(inner)
    scheduler.advance()
    first.stop()

    const again = heard(inner)
    editor.graph.updateNode(outline.id, { x: 1 })
    scheduler.advance()

    expect(again.drawn).toHaveLength(2)
  })

  test('draw a layer again when the pattern source it repeats comes back', () => {
    const { scheduler, inner } = setUp()
    const source = addOutlineSource(editor.graph, editor.state.currentPageId)
    editor.graph.updateNode(inner.id, { fills: [patternOf(source.id)] })
    const { drawn } = heard(inner)
    scheduler.advance()

    editor.select([source.id])
    editor.deleteSelected()
    scheduler.advance()
    editor.undoAction()
    scheduler.advance()

    expect(drawn).toHaveLength(3)
    const [withSource, withoutSource, restored] = drawn.map((thumbnail) => thumbnail?.pixels.data)
    expect(withoutSource).not.toEqual(withSource)
    expect(restored).toEqual(withSource)
  })

  test('draw a layer again when the pattern source named by its Figma id comes back', () => {
    const { scheduler, inner } = setUp()
    const figmaId = '12:34'
    const source = addOutlineSource(editor.graph, editor.state.currentPageId)
    editor.graph.updateNode(source.id, { source: { ...source.source, id: figmaId } })
    editor.graph.updateNode(inner.id, { fills: [patternOf(figmaId)] })
    const { drawn } = heard(inner)
    scheduler.advance()

    editor.select([source.id])
    editor.deleteSelected()
    scheduler.advance()
    editor.undoAction()
    scheduler.advance()

    expect(drawn).toHaveLength(3)
    const [withSource, withoutSource, restored] = drawn.map((thumbnail) => thumbnail?.pixels.data)
    expect(withoutSource).not.toEqual(withSource)
    expect(restored).toEqual(withSource)
  })

  test('draw a layer again when the leaf pattern source it names is created', () => {
    const { scheduler, inner } = setUp()
    const sourceId = 'remote-source'
    editor.graph.updateNode(inner.id, { fills: [patternOf(sourceId)] })
    const { drawn } = heard(inner)
    scheduler.advance()

    editor.graph.createNodeWithId(sourceId, 'ELLIPSE', editor.state.currentPageId, {
      x: 300,
      width: TILE,
      height: TILE,
      fills: [paint(BLACK)]
    })
    scheduler.advance()

    expect(drawn).toHaveLength(2)
    const [withoutSource, withSource] = drawn.map((thumbnail) => thumbnail?.pixels.data)
    expect(withSource).not.toEqual(withoutSource)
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

  // Text kept off the canvas while its fonts load shows once they have, which can be after the
  // font that loaded drew every layer again.
  test('draw a layer again when text inside it shows after its fonts load', () => {
    const { scheduler, frame, inner, other } = setUp()
    fontManager.blockNodesUntilFontsResolve(editor.graph, [inner.id])
    const shown = heard(frame)
    const elsewhere = heard(other)
    scheduler.advance()

    fontManager.unblockNodes(editor.graph, [inner.id])
    scheduler.advance()

    expect([shown.drawn.length, elsewhere.drawn.length]).toEqual([2, 1])
  })
})
