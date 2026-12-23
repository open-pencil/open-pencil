import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { createEditor, type Editor } from '@open-pencil/core'
import { imageCropCorners } from '@open-pencil/core/geometry'
import type { Fill, SceneNode, Stroke } from '@open-pencil/scene-graph'

import { discardCanvasDrag, ESCAPABLE_DRAGS } from '#vue/canvas/pointer/drag'
import { createTextEditInput } from '#vue/canvas/text-edit/input'
import { createEditorKeyActions } from '#vue/editor/keyboard/actions'
import { MOVE_CURSOR } from '#vue/shared/input/geometry'
import { hoverHandles } from '#vue/shared/input/handles/hover'
import { enterImageCrop, exitImageCrop, tryStartImageCropDrag } from '#vue/shared/input/image-crop'
import { updateHoverCursor } from '#vue/shared/input/select/hover'
import { handleSelectDown, type HitTestFns } from '#vue/shared/input/select/press'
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

  test('re-entering the exact crop preserves its runtime aspect ratio and edit', () => {
    const { editor, node } = editorWithImage()
    expect(enterImageCrop(editor, node.id, 'fills', 0)).toBe(true)
    const edit = editor.state.imageCropEdit
    if (!edit) throw new Error('Missing crop edit')
    editor.state.imageCropEdit = { ...edit, aspectRatio: 16 / 9 }
    const current = editor.state.imageCropEdit

    expect(enterImageCrop(editor, node.id, 'fills', 0)).toBe(true)

    expect(editor.state.imageCropEdit).toBe(current)
    expect(editor.state.imageCropEdit?.aspectRatio).toBe(16 / 9)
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

  test('double-click targets a visible stroke above the visible image fills', () => {
    const lower = structuredClone(CROP)
    const upper = { ...structuredClone(CROP), opacity: 0.5 }
    const hidden = { ...structuredClone(CROP), visible: false }
    const { editor, node } = editorWithImage(
      [lower, upper, hidden],
      [{ ...structuredClone(CROP), weight: 10, align: 'CENTER' }]
    )
    editor.select([node.id])
    const input = createTextEditInput({
      editor,
      getCoords: () => ({ cx: 50, cy: 50 }),
      hitTestLayer: () => node,
      hitTestSectionTitle: () => null,
      hitTestComponentLabel: () => null,
      hitTestFrameTitle: () => null,
      getClickCount: () => 2,
      setDrag: () => undefined
    })

    input.pressDeeper(PRESS)

    expect(editor.state.imageCropEdit).toMatchObject({
      nodeId: node.id,
      paint: 'strokes',
      index: 0
    })
    expect(editor.state.nodeEditState).toBeNull()
  })

  test('double-click uses the topmost visible stroke when no visible image fill exists', () => {
    const stroke = (visible: boolean): Stroke => ({
      ...structuredClone(CROP),
      visible,
      weight: 10,
      align: 'CENTER'
    })
    const { editor, node } = editorWithImage(
      [{ ...structuredClone(CROP), visible: false }],
      [stroke(true), stroke(false)]
    )
    editor.select([node.id])
    const input = createTextEditInput({
      editor,
      getCoords: () => ({ cx: 50, cy: 50 }),
      hitTestLayer: () => node,
      hitTestSectionTitle: () => null,
      hitTestComponentLabel: () => null,
      hitTestFrameTitle: () => null,
      getClickCount: () => 2,
      setDrag: () => undefined
    })

    input.pressDeeper(PRESS)

    expect(editor.state.imageCropEdit).toMatchObject({
      nodeId: node.id,
      paint: 'strokes',
      index: 0
    })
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
  test('previews node-local movement, commits once, and undo restores the paint', () => {
    const { editor, node } = editorWithImage()
    expect(enterImageCrop(editor, node.id, 'fills', 0)).toBe(true)
    editor.undo.clear()
    const drag = startCrop(editor)

    drag.update(80, 65, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })

    expect(transformOf(editor, node.id)).toEqual({
      m00: 1,
      m01: 0,
      m02: -0.3,
      m10: 0,
      m11: 1,
      m12: -0.15
    })
    expect(editor.undo.canUndo).toBe(false)

    drag.commit()
    drag.commit()
    expect(editor.undo.canUndo).toBe(true)
    editor.undo.undo()
    expect(transformOf(editor, node.id)).toEqual(TRANSFORM)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('passes Alt, Ctrl, Shift, and the active aspect ratio to crop geometry', () => {
    const alt = editorWithImage()
    enterImageCrop(alt.editor, alt.node.id, 'fills', 0)
    const centred = startAt(alt.editor, 100, 100)
    centred.update(110, 110, {
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })
    expect(transformOf(alt.editor, alt.node.id)?.m00).toBeCloseTo(5 / 6)
    expect(transformOf(alt.editor, alt.node.id)?.m02).toBeCloseTo(1 / 12)
    centred.cancel()

    const control = editorWithImage()
    enterImageCrop(control.editor, control.node.id, 'fills', 0)
    const freeAxes = startAt(control.editor, 100, 100)
    freeAxes.update(110, 120, {
      altKey: false,
      ctrlKey: true,
      shiftKey: false,
      aspectRatio: 'original'
    })
    expect(transformOf(control.editor, control.node.id)?.m00).toBeCloseTo(1 / 1.1)
    expect(transformOf(control.editor, control.node.id)?.m11).toBeCloseTo(1 / 1.2)
    freeAxes.cancel()

    const ratio = editorWithImage()
    enterImageCrop(ratio.editor, ratio.node.id, 'fills', 0)
    const lockedRatio = startAt(ratio.editor, 100, 100)
    lockedRatio.update(110, 110, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 2
    })
    const ratioTransform = transformOf(ratio.editor, ratio.node.id)
    if (!ratioTransform) throw new Error('Missing resized crop transform')
    const corners = imageCropCorners(ratioTransform, ratio.node.width, ratio.node.height)
    expect(Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y)).toBeCloseTo(
      2 * Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y)
    )
    lockedRatio.cancel()

    const shift = editorWithImage()
    enterImageCrop(shift.editor, shift.node.id, 'fills', 0)
    const rotation = startAt(shift.editor, 100, -30)
    const radians = (12 * Math.PI) / 180
    const dx = 50
    const dy = -80
    rotation.update(
      50 + dx * Math.cos(radians) - dy * Math.sin(radians),
      50 + dx * Math.sin(radians) + dy * Math.cos(radians),
      { altKey: false, ctrlKey: false, shiftKey: true, aspectRatio: 'original' }
    )
    const shiftedTransform = transformOf(shift.editor, shift.node.id)
    if (!shiftedTransform) throw new Error('Missing rotated crop transform')
    const turned = imageCropCorners(shiftedTransform, shift.node.width, shift.node.height)
    expect(
      (Math.atan2(turned[1].y - turned[0].y, turned[1].x - turned[0].x) * 180) / Math.PI
    ).toBeCloseTo(15)
  })

  test('a no-op gesture records no undo and cancellation restores the immutable paint once', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    editor.undo.clear()
    const noOp = startCrop(editor)
    noOp.commit()
    expect(editor.undo.canUndo).toBe(false)

    const moved = startCrop(editor)
    moved.update(70, 50, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })
    expect(transformOf(editor, node.id)).not.toEqual(TRANSFORM)
    moved.cancel()
    moved.cancel()
    expect(transformOf(editor, node.id)).toEqual(TRANSFORM)
    expect(editor.undo.canUndo).toBe(false)
  })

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
  test('an outside press exits crop and cannot select or move the layer below', () => {
    const { editor, node } = editorWithImage()
    const underlying = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      x: 300,
      y: 300,
      width: 50,
      height: 50
    })
    enterImageCrop(editor, node.id, 'fills', 0)
    let drag: DragState | null = null

    handleSelectDown(
      PRESS,
      325,
      325,
      325,
      325,
      editor,
      hitFns(underlying),
      () => false,
      () => false,
      (next) => (drag = next)
    )

    expect(editor.state.imageCropEdit).toBeNull()
    expect(editor.state.selectedIds.has(node.id)).toBe(true)
    expect(editor.state.selectedIds.has(underlying.id)).toBe(false)
    expect(drag).toBeNull()
  })

  test('Escape cancels a crop drag but keeps crop mode, then exits on the next Escape', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    const drag = startCrop(editor)
    drag.update(70, 60, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })
    expect(ESCAPABLE_DRAGS.has('image-crop')).toBe(true)

    discardCanvasDrag(drag, editor)

    expect(transformOf(editor, node.id)).toEqual(TRANSFORM)
    expect(editor.state.imageCropEdit).not.toBeNull()
    const actions = createEditorKeyActions({ editor, runCommand: () => false })
    actions.escapeOrDeselect()
    expect(editor.state.imageCropEdit).toBeNull()
    expect(editor.state.selectedIds.has(node.id)).toBe(true)
  })

  test('Enter commits an active preview before leaving crop mode', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    editor.undo.clear()
    const moved = startCrop(editor)
    moved.update(60, 50, {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      aspectRatio: 'original'
    })
    const applied = transformOf(editor, node.id)
    const actions = createEditorKeyActions({ editor, runCommand: () => false })

    actions.confirmOrEditSelection()

    expect(editor.state.imageCropEdit).toBeNull()
    expect(transformOf(editor, node.id)).toEqual(applied)
    expect(editor.undo.canUndo).toBe(true)
  })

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

  test('exit is idempotent and keeps the committed paint', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    const before = structuredClone(editor.graph.getNode(node.id)?.fills[0])

    exitImageCrop(editor)
    exitImageCrop(editor)

    expect(editor.state.imageCropEdit).toBeNull()
    expect(editor.graph.getNode(node.id)?.fills[0]).toEqual(before)
  })
})

function startAt(editor: Editor, sx: number, sy: number): DragImageCrop {
  let drag: DragState | null = null
  expect(tryStartImageCropDrag(editor, sx, sy, (next) => (drag = next))).toBe(true)
  const started = drag as DragState | null
  if (started?.type !== 'image-crop') throw new Error('Crop drag did not start')
  return started
}
