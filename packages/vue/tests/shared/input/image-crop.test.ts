import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { createEditor, type Editor } from '@open-pencil/core'
import { imageCropCorners } from '@open-pencil/core/geometry'
import { SceneGraph, type Fill, type SceneNode, type Stroke } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { copyFills } from '@open-pencil/scene-graph/copy'
import Matrix from '@open-pencil/scene-graph/matrix'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createTextEditInput } from '#vue/canvas/text-edit/input'
import { createEditorKeyActions } from '#vue/editor/keyboard/actions'
import { MOVE_CURSOR } from '#vue/shared/input/geometry'
import { hoverHandles } from '#vue/shared/input/handles/hover'
import { tryStartImageCropDrag } from '#vue/shared/input/image-crop/drag'
import { fitImageCropFrame, setImageCropRatio } from '#vue/shared/input/image-crop/frame'
import { enterImageCrop } from '#vue/shared/input/image-crop/mode'
import { updateHoverCursor } from '#vue/shared/input/select/hover'
import type { HitTestFns } from '#vue/shared/input/select/press'
import type { DragImageCrop, DragState } from '#vue/shared/input/types'

const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
/** A PNG header alone, naming a 400 × 200 image, whose pixels no test reads. */
const WIDE_PNG = new Uint8Array([...PNG.slice(0, 16), 0, 0, 1, 144, 0, 0, 0, 200, ...PNG.slice(24)])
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
  const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
    width: 100,
    height: 100,
    fills,
    strokes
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

function doubleClickOn(editor: Editor, node: SceneNode) {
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
}

const NO_KEYS = { altKey: false, ctrlKey: false, shiftKey: false }

function startCrop(editor: Editor, x = 50, y = 50): DragImageCrop {
  let drag: DragState | null = null
  expect(tryStartImageCropDrag(editor, x, y, (next) => (drag = next))).toBe(true)
  const started = drag as DragState | null
  if (started?.type !== 'image-crop') throw new Error('Crop drag did not start')
  return started
}

function transformOf(editor: Editor, nodeId: string, paint: 'fills' | 'strokes' = 'fills') {
  return editor.graph.getNode(nodeId)?.[paint][0].imageTransform
}

/** A layer over a larger picture, as measured in Figma: 200 × 120 over 400 × 200 at (-120, -40). */
const MEASURED = { m00: 0.5, m01: 0, m02: 0.3, m10: 0, m11: 0.6, m12: 0.2 }

function measuredCrop(changes: Partial<SceneNode> = {}, transform = MEASURED) {
  const editor = createEditor()
  editors.push(editor)
  editor.graph.images.set('photo', WIDE_PNG)
  const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
    x: 1000,
    y: 1000,
    width: 200,
    height: 120,
    fills: [{ ...structuredClone(CROP), imageTransform: transform }],
    ...changes
  })
  editor.state.panX = -1000
  editor.state.panY = -1000
  enterImageCrop(editor, node.id, 'fills', 0)
  editor.undo.clear()
  return { editor, node }
}

function boxOf(editor: Editor, nodeId: string) {
  const { x, y, width, height } = expectDefined(editor.graph.getNode(nodeId), 'cropped layer')
  return { x, y, width, height }
}

/** The whole picture's corners on the canvas. */
function pictureOf(editor: Editor, nodeId: string) {
  const node = expectDefined(editor.graph.getNode(nodeId), 'cropped layer')
  const transform = expectDefined(node.fills[0].imageTransform, 'crop transform')
  const world = getWorldMatrix(node, editor.graph)
  return imageCropCorners(transform, node.width, node.height).flatMap((corner) => {
    const { x, y } = Matrix.mapPoint(world, corner)
    return [x, y]
  })
}

function expectSamePicture(actual: number[], expected: number[]) {
  for (const [index, value] of expected.entries()) expect(actual[index]).toBeCloseTo(value, 6)
}

describe('image crop frame', () => {
  test('a side handle resizes the layer and leaves the picture where it is, in one undo step', () => {
    const { editor, node } = measuredCrop()
    const picture = pictureOf(editor, node.id)
    const drag = startCrop(editor, 0, 60)

    drag.update(-40, 60, NO_KEYS)
    drag.commit()

    expect(boxOf(editor, node.id)).toEqual({ x: 960, y: 1000, width: 240, height: 120 })
    const transform = expectDefined(transformOf(editor, node.id), 'crop transform')
    expect(transform.m00).toBeCloseTo(0.6, 8)
    expect(transform.m02).toBeCloseTo(0.2, 8)
    expectSamePicture(pictureOf(editor, node.id), picture)

    editor.undoAction()
    expect(boxOf(editor, node.id)).toEqual({ x: 1000, y: 1000, width: 200, height: 120 })
    expect(transformOf(editor, node.id)).toEqual(MEASURED)
    expect(editor.undo.canUndo).toBe(false)
    editor.redoAction()
    expectSamePicture(pictureOf(editor, node.id), picture)
  })

  test('the picture stays under a turned layer, and one dragged through its far side', () => {
    const turned = measuredCrop({ rotation: 30 })
    const before = pictureOf(turned.editor, turned.node.id)
    const world = getWorldMatrix(turned.node, turned.editor.graph)
    const side = Matrix.mapPoint(world, { x: 0, y: 60 })
    const drag = startCrop(turned.editor, side.x - 1000, side.y - 1000)
    drag.update(side.x - 1040, side.y - 1010, NO_KEYS)
    drag.commit()
    expect(boxOf(turned.editor, turned.node.id).width).toBeGreaterThan(200)
    expectSamePicture(pictureOf(turned.editor, turned.node.id), before)

    const crossed = measuredCrop()
    const still = pictureOf(crossed.editor, crossed.node.id)
    const through = startCrop(crossed.editor, 0, 60)
    through.update(300, 60, NO_KEYS)
    through.commit()
    expect(boxOf(crossed.editor, crossed.node.id)).toMatchObject({ x: 1200, width: 100 })
    expectSamePicture(pictureOf(crossed.editor, crossed.node.id), still)
  })

  test('Shift keeps the ratio and Alt resizes from the middle', () => {
    const { editor, node } = measuredCrop()
    const shifted = startCrop(editor, 0, 60)
    shifted.update(-50, 60, { ...NO_KEYS, shiftKey: true })
    expect(boxOf(editor, node.id)).toEqual({ x: 950, y: 985, width: 250, height: 150 })
    shifted.update(-20, 60, { ...NO_KEYS, altKey: true })
    expect(boxOf(editor, node.id)).toEqual({ x: 980, y: 1000, width: 240, height: 120 })
    shifted.cancel()

    expect(boxOf(editor, node.id)).toEqual({ x: 1000, y: 1000, width: 200, height: 120 })
    expect(transformOf(editor, node.id)).toEqual(MEASURED)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('a locked ratio is set aside and takes the new size', () => {
    const { editor, node } = measuredCrop({ targetAspectRatio: { x: 200, y: 120 } })
    const drag = startCrop(editor, 0, 60)
    drag.update(-40, 60, NO_KEYS)
    drag.commit()

    expect(boxOf(editor, node.id)).toMatchObject({ width: 240, height: 120 })
    expect(editor.graph.getNode(node.id)?.targetAspectRatio).toEqual({ x: 240, y: 120 })
  })

  test('a preset crops the largest box of its ratio, which the handles then keep', () => {
    const { editor, node } = measuredCrop()
    const picture = pictureOf(editor, node.id)

    setImageCropRatio(editor, 1)
    expect(boxOf(editor, node.id)).toEqual({ x: 980, y: 960, width: 200, height: 200 })
    expectSamePicture(pictureOf(editor, node.id), picture)

    const drag = startCrop(editor, 180, 60)
    drag.update(160, 60, NO_KEYS)
    drag.commit()
    expect(boxOf(editor, node.id)).toEqual({ x: 980, y: 970, width: 180, height: 180 })

    setImageCropRatio(editor, 'original')
    expect(boxOf(editor, node.id)).toEqual({ x: 880, y: 960, width: 400, height: 200 })
    expectSamePicture(pictureOf(editor, node.id), picture)
  })

  test('Resize to fit grows the layer to the whole picture', () => {
    const { editor, node } = measuredCrop()
    const picture = pictureOf(editor, node.id)

    fitImageCropFrame(editor)

    expect(boxOf(editor, node.id)).toEqual({ x: 880, y: 960, width: 400, height: 200 })
    expectSamePicture(pictureOf(editor, node.id), picture)
    editor.undoAction()
    expect(boxOf(editor, node.id)).toEqual({ x: 1000, y: 1000, width: 200, height: 120 })
  })

  test('an image stroke is cropped by its layer’s handles as a fill is', () => {
    const { editor, node } = measuredCrop({
      fills: [],
      strokes: [{ ...structuredClone(CROP), imageTransform: MEASURED, weight: 8, align: 'INSIDE' }]
    })
    enterImageCrop(editor, node.id, 'strokes', 0)
    const drag = startCrop(editor, 0, 60)
    drag.update(-40, 60, NO_KEYS)
    drag.commit()

    expect(boxOf(editor, node.id).width).toBe(240)
    expect(transformOf(editor, node.id, 'strokes')?.m00).toBeCloseTo(0.6, 8)
    editor.undoAction()
    expect(editor.graph.getNode(node.id)?.strokes[0]).toMatchObject({
      weight: 8,
      imageTransform: MEASURED
    })
  })

  test('an uncropped image is written only when the crop changes something', () => {
    const fill: Fill = { ...CROP, imageScaleMode: 'FILL', imageTransform: undefined }
    const { editor, node } = measuredCrop({ fills: [fill] })
    expect(editor.state.imageCropEdit).not.toBeNull()
    expect(editor.graph.getNode(node.id)?.fills).toEqual([fill])

    startCrop(editor, 0, 60).commit()
    expect(editor.graph.getNode(node.id)?.fills).toEqual([fill])
    expect(editor.undo.canUndo).toBe(false)

    const drag = startCrop(editor, 100, 60)
    drag.update(110, 60, NO_KEYS)
    drag.commit()
    expect(editor.graph.getNode(node.id)?.fills[0].imageScaleMode).toBe('CROP')
    editor.undoAction()
    expect(editor.graph.getNode(node.id)?.fills).toEqual([fill])
  })
})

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
      imageHash: 'photo',
      aspectRatio: 'free'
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

  test.each([
    ['RECTANGLE', {}],
    ['FRAME', {}],
    ['TEXT', { text: 'Photo' }],
    ['VECTOR', { vectorNetwork: { vertices: [], segments: [], regions: [] } }]
  ] satisfies [SceneNode['type'], Partial<SceneNode>][])(
    'a double-click on a selected %s edits what Figma does',
    (type, shape) => {
      const { editor } = editorWithImage()
      const node = editor.graph.createNode(type, editor.state.currentPageId, {
        width: 100,
        height: 100,
        fills: [structuredClone(CROP)],
        ...structuredClone(shape)
      })
      editor.select([node.id])

      doubleClickOn(editor, node)

      expect(editor.state.imageCropEdit !== null).toBe(type === 'RECTANGLE' || type === 'FRAME')
      expect(editor.state.editingTextId === node.id).toBe(type === 'TEXT')
      expect(editor.state.nodeEditState?.nodeId === node.id).toBe(type === 'VECTOR')
    }
  )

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
    doubleClickOn(editor, child)

    expect(editor.state.imageCropEdit).toBeNull()
    expect(editor.state.enteredContainerId).toBe(parent.id)
    expect([...editor.state.selectedIds]).toEqual([child.id])
  })
})

describe('image crop gestures', () => {
  test('commit cancels when the editor restrictions changed', () => {
    const { editor, node } = editorWithImage()
    enterImageCrop(editor, node.id, 'fills', 0)
    editor.undo.clear()
    const drag = startCrop(editor)
    drag.update(70, 50, NO_KEYS)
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
    drag.update(70, 50, NO_KEYS)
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
    expect(updateHoverCursor(100, 30, editor, hitFns(node))).toStartWith('url(')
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

function peerSets(editor: Editor, node: SceneNode, changes: Partial<SceneNode>) {
  editor.graph.runOutsideEdits(() => editor.graph.updateNode(node.id, changes))
}

describe('crop drags that come to nothing', () => {
  const FILL: Fill = { ...CROP, imageScaleMode: 'FILL', imageTransform: undefined }
  const DRAGS = [
    ['picture', 100, 60],
    ['frame', 200, 60]
  ] as const

  test('a picture moved back to where it was pressed stays a Fill image', () => {
    const { editor, node } = measuredCrop({ fills: [structuredClone(FILL)] })
    const before = copyFills(node.fills)
    const drag = startCrop(editor, 100, 60)
    drag.update(130, 60, NO_KEYS)
    expect(node.fills[0].imageScaleMode).toBe('CROP')
    drag.update(100, 60, NO_KEYS)
    drag.commit()

    expect(node.fills).toEqual(before)
    expect(editor.undo.canUndo).toBe(false)
  })

  const ENDS = ['moved', 'made read-only'] as const

  test.each(DRAGS.flatMap(([on, x, y]) => ENDS.map((end) => [on, end, x, y] as const)))(
    'a %s drag then %s keeps an image that replaced the cropped one',
    (_, end, x, y) => {
      const { editor, node } = measuredCrop()
      const replacement: Fill = { ...FILL, imageHash: 'other' }
      editor.graph.images.set('other', PNG)
      const drag = startCrop(editor, x, y)
      drag.update(x + 20, y, NO_KEYS)
      peerSets(editor, node, { fills: [structuredClone(replacement)] })
      if (end === 'moved') drag.update(x + 30, y, NO_KEYS)
      else editor.setReadOnly(true)
      drag.cancel()

      expect(node.fills).toEqual([replacement])
      expect([node.x, node.width]).toEqual([1000, 200])
    }
  )

  test.each(DRAGS)('a cancelled %s drag keeps a newer placement of the image', (_, x, y) => {
    const { editor, node } = measuredCrop()
    const newer = { ...MEASURED, m02: 0.1 }
    const drag = startCrop(editor, x, y)
    drag.update(x + 20, y, NO_KEYS)
    peerSets(editor, node, { fills: [{ ...node.fills[0], imageTransform: newer }] })
    drag.update(x + 30, y, NO_KEYS)
    drag.cancel()

    expect(transformOf(editor, node.id)).toEqual(newer)
  })

  test('undo of a picture drag leaves a fill someone else added during it', () => {
    const { editor, node } = measuredCrop()
    const added: Fill = { type: 'SOLID', color: CROP.color, opacity: 1, visible: true }
    const drag = startCrop(editor, 100, 60)
    drag.update(120, 60, NO_KEYS)
    peerSets(editor, node, {
      fills: [{ ...structuredClone(CROP), imageTransform: MEASURED }, added]
    })
    drag.update(130, 60, NO_KEYS)
    drag.commit()
    expect(transformOf(editor, node.id)).not.toEqual(MEASURED)
    editor.undoAction()

    expect(node.fills).toHaveLength(2)
    expect(transformOf(editor, node.id)).toEqual(MEASURED)
  })

  test('a frame drag keeps a stroke image that replaced the cropped one', () => {
    const stroke: Stroke = { ...structuredClone(CROP), weight: 4, align: 'CENTER' }
    const { editor, node } = measuredCrop({ fills: [], strokes: [stroke] })
    enterImageCrop(editor, node.id, 'strokes', 0)
    const drag = startCrop(editor, 200, 60)
    drag.update(220, 60, NO_KEYS)
    peerSets(editor, node, { strokes: [{ ...stroke, imageHash: 'other' }] })
    drag.cancel()

    expect(node.strokes[0].imageHash).toBe('other')
    expect(node.width).toBe(200)
  })

  test('a press that moved nothing keeps the crop another writer gave the image', () => {
    const { editor, node } = measuredCrop()
    const moved = { ...MEASURED, m02: 0.1 }
    const drag = startCrop(editor, 100, 60)
    peerSets(editor, node, { fills: [{ ...node.fills[0], imageTransform: moved }] })
    drag.cancel()

    expect(transformOf(editor, node.id)).toEqual(moved)
  })

  test.each(DRAGS)(
    'a held %s drag writes nothing into a document that replaces its own',
    (_, x, y) => {
      const { editor, node } = measuredCrop()
      const other = { ...MEASURED, m02: 0.1 }
      const next = new SceneGraph()
      next.images.set('photo', WIDE_PNG)
      const twin = next.createNode(
        'RECTANGLE',
        next.getPages()[0].id,
        { width: 200, height: 120, fills: [{ ...structuredClone(CROP), imageTransform: other }] },
        node.id
      )
      const drag = startCrop(editor, x, y)
      drag.update(x + 20, y, NO_KEYS)
      editor.replaceGraph(next)
      drag.cancel()

      expect(twin.id).toBe(node.id)
      expect(transformOf(editor, node.id)).toEqual(other)
      expect([twin.x, twin.width]).toEqual([0, 200])
    }
  )

  test('a layer dragged through itself onto its own box comes out mirrored', () => {
    const { editor, node } = measuredCrop()
    const drag = startCrop(editor, 0, 60)
    drag.update(200, 60, { ...NO_KEYS, altKey: true })
    drag.commit()

    expect([node.x, node.width]).toEqual([1000, 200])
    expect(node.flipX || node.rotation !== 0 || node.flipY).toBe(true)
    editor.undoAction()
    expect([node.flipX, node.flipY, node.rotation]).toEqual([false, false, 0])
    expect(transformOf(editor, node.id)).toEqual(MEASURED)
  })
})
