import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { createEditor, type Editor } from '@open-pencil/core'
import type { Fill, SceneNode, Stroke } from '@open-pencil/scene-graph'

import { createTextEditInput } from '#vue/canvas/text-edit/input'
import { createEditorKeyActions } from '#vue/editor/keyboard/actions'
import { MOVE_CURSOR } from '#vue/shared/input/geometry'
import { hoverHandles } from '#vue/shared/input/handles/hover'
import { enterImageCrop, tryStartImageCropDrag } from '#vue/shared/input/image-crop'
import { updateHoverCursor } from '#vue/shared/input/select/hover'
import type { HitTestFns } from '#vue/shared/input/select/press'
import type { DragImageCrop, DragState } from '#vue/shared/input/types'

const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
const TRANSFORM = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
const CROP: Fill = {
  type: 'IMAGE',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  imageHash: 'photo',
  imageScaleMode: 'CROP',
  imageTransform: TRANSFORM
}
const PRESS = { shiftKey: false, altKey: false, metaKey: false, ctrlKey: false } as MouseEvent
const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})
function editorWithImage(
  fills: Fill[] = [structuredClone(CROP)],
  strokes: Stroke[] = []
): { editor: Editor; node: SceneNode } {
  const editor = createEditor()
  editors.push(editor)
  editor.graph.images.set('photo', PNG)
  const node = editor.graph.createNode('VECTOR', editor.state.currentPageId, {
    width: 100,
    height: 100,
    fills,
    strokes,
    vectorNetwork: { vertices: [], segments: [], regions: [] }
  })
  return { editor, node }
}

function hitFns(hit: SceneNode | null): HitTestFns {
  return {
    hitTestLayer: () => hit,
    hitTestSectionTitle: () => null,
    hitTestComponentLabel: () => null,
    hitTestFrameTitle: () => null
  }
}

function startCrop(editor: Editor): DragImageCrop {
  let drag: DragState | null = null
  expect(tryStartImageCropDrag(editor, 50, 50, (next) => (drag = next))).toBe(true)
  const started = drag as DragState | null
  if (started?.type !== 'image-crop') throw new Error('Crop drag did not start')
  return started
}

function transformOf(editor: Editor, nodeId: string, paint: 'fills' | 'strokes' = 'fills') {
  return editor.graph.getNode(nodeId)?.[paint][0].imageTransform
}

describe('image crop entry', () => {
  test('enters one exact image paint, selects its layer, and closes other paint edits', () => {
    const { editor, node } = editorWithImage([
      { type: 'SOLID', color: CROP.color, opacity: 1, visible: true },
      structuredClone(CROP)
    ])
    editor.state.gradientEdit = { nodeId: node.id, paint: 'fills', index: 1, stop: 0 }

    expect(enterImageCrop(editor, node.id, 'fills', 1)).toBe(true)
    expect(editor.state.imageCropEdit).toMatchObject({
      nodeId: node.id,
      paint: 'fills',
      index: 1,
      aspectRatio: 'original'
    })
    expect(editor.state.gradientEdit).toBeNull()
    expect([...editor.state.selectedIds]).toEqual([node.id])
  })

  test('refuses hidden, locked, restricted, read-only, and solid targets', () => {
    const hiddenPaint = editorWithImage([{ ...CROP, visible: false }])
    expect(enterImageCrop(hiddenPaint.editor, hiddenPaint.node.id, 'fills', 0)).toBe(false)

    const hiddenNode = editorWithImage()
    hiddenNode.editor.graph.updateNode(hiddenNode.node.id, { visible: false })
    expect(enterImageCrop(hiddenNode.editor, hiddenNode.node.id, 'fills', 0)).toBe(false)

    const locked = editorWithImage()
    locked.editor.graph.updateNode(locked.node.id, { locked: true })
    expect(enterImageCrop(locked.editor, locked.node.id, 'fills', 0)).toBe(false)

    const restricted = editorWithImage()
    restricted.editor.setHostRestrictions({ layerEdits: 'move' })
    expect(enterImageCrop(restricted.editor, restricted.node.id, 'fills', 0)).toBe(false)

    const readOnly = editorWithImage()
    readOnly.editor.setReadOnly(true)
    expect(enterImageCrop(readOnly.editor, readOnly.node.id, 'fills', 0)).toBe(false)

    const solid = editorWithImage([{ type: 'SOLID', color: CROP.color, opacity: 1, visible: true }])
    expect(enterImageCrop(solid.editor, solid.node.id, 'fills', 0)).toBe(false)
  })

  test('refuses a crop hidden or locked by an ancestor', () => {
    const hidden = editorWithImage()
    const hiddenParent = hidden.editor.graph.createNode(
      'FRAME',
      hidden.editor.state.currentPageId,
      {
        width: 200,
        height: 200,
        visible: false
      }
    )
    hidden.editor.graph.reparentNode(hidden.node.id, hiddenParent.id)
    expect(enterImageCrop(hidden.editor, hidden.node.id, 'fills', 0)).toBe(false)

    const locked = editorWithImage()
    const lockedParent = locked.editor.graph.createNode(
      'FRAME',
      locked.editor.state.currentPageId,
      {
        width: 200,
        height: 200,
        locked: true
      }
    )
    locked.editor.graph.reparentNode(locked.node.id, lockedParent.id)
    expect(enterImageCrop(locked.editor, locked.node.id, 'fills', 0)).toBe(false)
  })

  test('an unselected image child double-click follows normal container traversal', () => {
    const { editor } = editorWithImage()
    const pageId = editor.state.currentPageId
    const parent = editor.graph.createNode('FRAME', pageId, {
      width: 200,
      height: 200,
      fills: []
    })
    const child = editor.graph.createNode('RECTANGLE', parent.id, {
      width: 100,
      height: 100,
      fills: [structuredClone(CROP)]
    })
    editor.select([parent.id])
    const input = createTextEditInput({
      editor,
      getCoords: () => ({ cx: 50, cy: 50 }),
      hitTestLayer: () => child,
      hitTestSectionTitle: () => null,
      hitTestComponentLabel: () => null,
      hitTestFrameTitle: () => null,
      getClickCount: () => 2,
      setDrag: () => undefined
    })

    input.pressDeeper(PRESS)

    expect(editor.state.imageCropEdit).toBeNull()
    expect(editor.state.enteredContainerId).toBe(parent.id)
    expect([...editor.state.selectedIds]).toEqual([child.id])
  })
})

describe('image crop gestures', () => {
  test('commit preserves an outside replacement occupying the exact crop slot', () => {
    const { editor, node } = editorWithImage()
    editor.graph.images.set('replacement-photo', PNG)
    enterImageCrop(editor, node.id, 'fills', 0)
    editor.undo.clear()
    const drag = startCrop(editor)
    drag.update(70, 50, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })
    editor.graph.updateNode(node.id, {
      fills: [{ ...structuredClone(CROP), imageHash: 'replacement-photo', opacity: 0.5 }]
    })

    drag.commit()

    expect(editor.graph.getNode(node.id)?.fills[0]).toMatchObject({
      imageHash: 'replacement-photo',
      opacity: 0.5,
      imageTransform: TRANSFORM
    })
    expect(editor.undo.canUndo).toBe(false)
    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('commit preserves image hash and opacity changed on the current crop paint', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    editor.graph.images.set('replacement-photo', PNG)
    editor.undo.clear()
    const drag = startCrop(editor)
    drag.update(70, 50, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })
    const current = editor.graph.getNode(node.id)?.fills[0]
    if (current?.type !== 'IMAGE') throw new Error('Missing crop image')
    current.imageHash = 'replacement-photo'
    current.opacity = 0.45

    drag.commit()

    expect(editor.graph.getNode(node.id)?.fills[0]).toMatchObject({
      imageHash: 'replacement-photo',
      opacity: 0.45,
      imageTransform: TRANSFORM
    })
    expect(editor.undo.canUndo).toBe(false)
    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('commit cancels when the editor restrictions changed', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    editor.undo.clear()
    const drag = startCrop(editor)
    drag.update(70, 50, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })
    editor.setHostRestrictions({ layerEdits: 'move' })

    drag.commit()

    expect(transformOf(editor, node.id)).toEqual(TRANSFORM)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('commit cancels after crop mode ended without closing the preview', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    editor.undo.clear()
    const drag = startCrop(editor)
    drag.update(70, 50, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })
    editor.state.imageCropEdit = null

    drag.commit()

    expect(transformOf(editor, node.id)).toEqual(TRANSFORM)
    expect(editor.undo.canUndo).toBe(false)
  })
})

describe('image crop lifecycle integration', () => {
  test('crop hit targets have crop cursors instead of ordinary layer handles', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)

    expect(updateHoverCursor(50, 50, editor, hitFns(node))).toBe(MOVE_CURSOR)
    expect(updateHoverCursor(100, 50, editor, hitFns(node))).not.toBeNull()
    expect(updateHoverCursor(300, 300, editor, hitFns(node))).toBeNull()
  })

  test('crop mode suppresses ordinary shape-handle hover state', () => {
    const editor = createEditor()
    editors.push(editor)
    editor.graph.images.set('photo', PNG)
    const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      width: 200,
      height: 200,
      fills: [structuredClone(CROP)]
    })
    editor.select([node.id])
    hoverHandles(editor, { sx: 100, sy: 100 })
    expect(editor.state.shapeHandleHover).not.toBeNull()

    expect(enterImageCrop(editor, node.id, 'fills', 0)).toBe(true)
    hoverHandles(editor, { sx: 100, sy: 100 })

    expect(editor.state.shapeHandleHover).toBeNull()
  })

  test('Escape exits crop before leaving a canvas preview view', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    editor.state.canvasView = { id: 'present' } as Editor['state']['canvasView']
    const actions = createEditorKeyActions({ editor, runCommand: () => false })

    actions.escapeOrDeselect()

    expect(editor.state.imageCropEdit).toBeNull()
    expect(editor.state.canvasView.id).toBe('present')
  })
})
