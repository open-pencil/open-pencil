import { afterEach, describe, expect, test } from 'bun:test'

import { createHistoryFrame } from '#core-tests/helpers/editor-history'
import { expectStorableEdit, rebuildGraph } from '#core-tests/helpers/history/storable'

import { createResizeSnapshot } from '@open-pencil/scene-graph/resize'
import { slideRows } from '@open-pencil/scene-graph/slides'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { createEditor, type Editor } from '#core/editor'
import { createDocumentGraph } from '#core/editor/document-settings'

const opened: Editor[] = []

afterEach(() => {
  for (const editor of opened.splice(0)) editor.dispose()
})

/** An editor with two frames side by side on its page, the second holding a rectangle. */
function setup() {
  const editor = createEditor()
  opened.push(editor)
  const pageId = editor.state.currentPageId
  const card = createHistoryFrame(editor, pageId, { x: 0, y: 0 })
  const box = createHistoryFrame(editor, pageId, { name: 'Box', x: 300, y: 0 })
  const rect = editor.graph.createNode('RECTANGLE', box.id, { x: 10, y: 10, width: 40, height: 40 })
  editor.undo.clear()
  return { editor, pageId, card, box, rect }
}

/** A deck of two sections, A and B, then C, with its history empty. */
function deck() {
  const editor = createEditor()
  opened.push(editor)
  editor.replaceGraph(createDocumentGraph('slides', 'light'))
  const slides = () =>
    slideRows(editor.graph, editor.state.currentPageId).map((row) => row.map(({ id }) => id))
  const a = expectDefined(slides()[0]?.[0])
  const b = expectDefined(editor.addSlide(a))
  const c = expectDefined(editor.addSlide(b))
  editor.moveSlides([c], { type: 'section', before: null })
  editor.graph.createNode('RECTANGLE', a, { x: 100, y: 100, width: 200, height: 100 })
  editor.undo.clear()
  return { editor, a, b, c }
}

describe('steps of edits recorded once they land are data', () => {
  test('a move', async () => {
    const { editor, card } = setup()
    await expectStorableEdit(editor, () => {
      editor.graph.updateNode(card.id, { x: 40, y: 25 })
      editor.commitMove(new Map([[card.id, { x: 0, y: 0 }]]))
    })
  })

  test('a move into another parent', async () => {
    const { editor, pageId, card, box } = setup()
    await expectStorableEdit(editor, () => {
      editor.graph.reparentNode(card.id, box.id)
      editor.graph.updateNode(card.id, { x: 5, y: 5 })
      editor.commitMoveWithReparent(
        new Map([[card.id, { x: 0, y: 0, parentId: pageId, index: 0 }]])
      )
    })
  })

  test('a resize', async () => {
    const { editor, card } = setup()
    await expectStorableEdit(editor, () => {
      editor.graph.updateNode(card.id, { width: 320, height: 90 })
      editor.commitResize(card.id, { x: 0, y: 0, width: 200, height: 150 })
    })
  })

  test('a resize of a frame and its layers', async () => {
    const { editor, box, rect } = setup()
    const before = structuredClone(getNodeOrThrow(editor.graph, rect.id))
    await expectStorableEdit(editor, () => {
      editor.graph.updateNode(box.id, { width: 400, height: 300 })
      editor.graph.updateNode(rect.id, { width: 80, height: 80 })
      editor.commitGroupResize(
        box.id,
        { x: 300, y: 0, width: 200, height: 150 },
        new Map([[rect.id, { ...createResizeSnapshot(before), width: 40, height: 40 }]])
      )
    })
  })

  test('a field update', async () => {
    const { editor, card } = setup()
    await expectStorableEdit(editor, () => {
      editor.graph.updateNode(card.id, { opacity: 0.4, name: 'Faded' })
      editor.commitNodeUpdate(card.id, { opacity: 1, name: 'Card' }, 'Fade')
    })
  })

  test('a duplicate', async () => {
    const { editor, box } = setup()
    editor.select([box.id])
    await expectStorableEdit(editor, () => editor.duplicateSelected())
  })

  test('a nudge', async () => {
    const { editor, card } = setup()
    editor.select([card.id])
    await expectStorableEdit(editor, () => {
      editor.nudgeSelected(10, 0)
      editor.nudgeSelected(0, 10)
      editor.flushNudge()
    })
  })

  test('an alignment', async () => {
    const { editor, card, box } = setup()
    editor.graph.updateNode(box.id, { y: 70 })
    editor.undo.clear()
    await expectStorableEdit(editor, () => editor.alignNodes([card.id, box.id], 'vertical', 'min'))
  })

  test('a scale', async () => {
    const { editor, box } = setup()
    await expectStorableEdit(editor, () =>
      editor.scaleLayers([getNodeOrThrow(editor.graph, box.id)], 2, { x: 300, y: 0 })
    )
  })
})

describe('steps of deck edits are data', () => {
  test('adding a slide', async () => {
    const { editor, b } = deck()
    await expectStorableEdit(editor, () => editor.addSlide(b))
  })

  test('duplicating a slide with its layers', async () => {
    const { editor, a } = deck()
    await expectStorableEdit(editor, () => editor.duplicateSlides([a]))
  })

  test('deleting slides', async () => {
    const { editor, a, c } = deck()
    await expectStorableEdit(editor, () => editor.deleteSlides([a, c]))
  })

  test('moving a slide to another section', async () => {
    const { editor, a, c } = deck()
    await expectStorableEdit(editor, () =>
      editor.moveSlides([a], { type: 'beside', slideId: c, side: 'after' })
    )
  })

  test('skipping slides', async () => {
    const { editor, a, b } = deck()
    await expectStorableEdit(editor, () => editor.setSlidesSkipped([a, b], true))
  })

  test('speaker notes', async () => {
    const { editor, a } = deck()
    await expectStorableEdit(editor, () => editor.setSlideNotes(a, 'Say hello'))
  })

  test('resizing slides by constraints and by scale', async () => {
    const { editor, a, b } = deck()
    await expectStorableEdit(editor, () =>
      editor.setSlideSize([a, b], { width: 1080, height: 1080 }, 'constraints')
    )
    const scaled = deck()
    await expectStorableEdit(scaled.editor, () =>
      scaled.editor.setSlideSize([scaled.a], { width: 1440, height: 1080 }, 'scale')
    )
  })

  test('the stage follows undo and redo of a deck edit made in Slide view', () => {
    const { editor, a, b } = deck()
    editor.focusSlide(a)
    const added = expectDefined(editor.addSlide(b))
    expect(editor.state.focusedSlideId).toBe(added)
    editor.undoAction()
    expect(editor.state.focusedSlideId).toBe(a)
    editor.redoAction()
    expect(editor.state.focusedSlideId).toBe(added)
  })
})

describe('steps of view state are data', () => {
  test('entering and leaving a path replay from a stored copy', () => {
    const { editor, pageId } = setup()
    const path = editor.graph.createNode('VECTOR', pageId, {
      width: 100,
      height: 100,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 100 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: []
      }
    })
    editor.undo.clear()
    editor.enterNodeEditMode(path.id)
    expect(editor.state.nodeEditState?.nodeId).toBe(path.id)
    expect(editor.undo.peekUndo()?.changes).toEqual([
      { kind: 'path-session', nodeId: path.id, opens: true }
    ])
    editor.undoAction()
    expect(editor.state.nodeEditState).toBeNull()

    // A stored copy of the history, in an editor on a rebuilt copy of the document, replays it.
    const twin = createEditor({ graph: rebuildGraph(editor.graph), skipInitialGraphSetup: true })
    opened.push(twin)
    twin.state.currentPageId = editor.state.currentPageId
    twin.undo.load(structuredClone(editor.undo.stacks))
    twin.redoAction()
    expect(twin.state.nodeEditState?.nodeId).toBe(path.id)
    twin.undoAction()
    expect(twin.state.nodeEditState).toBeNull()
  })
})
