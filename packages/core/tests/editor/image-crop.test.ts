import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import {
  createEditor,
  editedImageCrop,
  editedImageCropLayout,
  imageCropPaintIdentity,
  inheritImageCropPaintIdentity,
  type Editor,
  type ImageCropEdit
} from '@open-pencil/core'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { drawImageCropHandles } from '#core/canvas/overlays/handles/image-crop'
import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { editedImageCropLayoutWithGeometry } from '#core/editor/handles/image-crop'
import { endPaintEdits } from '#core/editor/state'
import { createSceneGeometry } from '#core/geometry'

const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
const CROP_TRANSFORM = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
const CROP: Fill = {
  type: 'IMAGE',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  imageHash: 'photo',
  imageScaleMode: 'CROP',
  imageTransform: CROP_TRANSFORM
}

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function imageEdit(nodeId: string, overrides: Partial<ImageCropEdit> = {}): ImageCropEdit {
  return {
    nodeId,
    paint: 'fills',
    index: 0,
    aspectRatio: 'original',
    ...overrides
  }
}

function graphWithCrop() {
  const graph = new SceneGraph()
  graph.images.set('photo', PNG)
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    x: 20,
    y: 10,
    width: 40,
    height: 20,
    fills: [structuredClone(CROP)]
  })
  return { graph, node }
}

function editorWithCrop() {
  const { graph, node } = graphWithCrop()
  const editor = createEditor({ graph })
  editor.select([node.id])
  editor.state.imageCropEdit = imageEdit(node.id)
  editors.push(editor)
  return { editor, graph, node }
}

function editorWithNestedCrop() {
  const { graph, node } = graphWithCrop()
  const ancestor = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 200,
    height: 100
  })
  graph.reparentNode(node.id, ancestor.id)
  const editor = createEditor({ graph })
  editor.select([node.id])
  editor.state.imageCropEdit = imageEdit(node.id)
  editors.push(editor)
  return { editor, graph, node, ancestor }
}

describe('edited image crops', () => {
  test('resolves a Crop image with stored bytes, its source size, and projected layout', () => {
    const { graph, node } = graphWithCrop()
    const edit = imageEdit(node.id)

    expect(editedImageCrop(graph, edit)).toEqual({
      node,
      paint: node.fills[0],
      transform: CROP_TRANSFORM,
      size: { width: 1, height: 1 }
    })
    expect(
      editedImageCropLayout(graph, edit, {
        panX: 10,
        panY: 5,
        zoom: 2
      })
    ).toMatchObject({
      viewport: [
        { x: 50, y: 25 },
        { x: 130, y: 25 },
        { x: 130, y: 65 },
        { x: 50, y: 65 }
      ],
      image: [
        { x: 50, y: 25 },
        { x: 130, y: 25 },
        { x: 130, y: 65 },
        { x: 50, y: 65 }
      ]
    })
  })

  test('rejects a paint index that does not resolve to a Crop image', () => {
    const { graph, node } = graphWithCrop()

    expect(editedImageCrop(graph, imageEdit(node.id, { index: 1 }))).toBeNull()
    graph.updateNode(node.id, {
      fills: [{ type: 'SOLID', color: CROP.color, opacity: 1, visible: true }]
    })
    expect(editedImageCrop(graph, imageEdit(node.id))).toBeNull()
    graph.updateNode(node.id, {
      fills: [{ ...CROP, imageScaleMode: 'FILL' }]
    })
    expect(editedImageCrop(graph, imageEdit(node.id))).toBeNull()
  })

  test('resolves the exact stroke paint list and index', () => {
    const { graph, node } = graphWithCrop()
    graph.updateNode(node.id, {
      fills: [],
      strokes: [{ ...CROP, weight: 10, align: 'CENTER' }]
    })

    expect(editedImageCrop(graph, imageEdit(node.id, { paint: 'strokes' }))).toMatchObject({
      node,
      paint: graph.getNode(node.id)?.strokes[0],
      size: { width: 1, height: 1 }
    })
  })

  test('rejects missing bytes, an unreadable header, and a singular transform', () => {
    const { graph, node } = graphWithCrop()
    graph.images.delete('photo')
    expect(editedImageCrop(graph, imageEdit(node.id))).toBeNull()

    graph.images.set('photo', new Uint8Array([1, 2, 3]))
    expect(editedImageCrop(graph, imageEdit(node.id))).toBeNull()

    graph.images.set('photo', PNG)
    graph.updateNode(node.id, {
      fills: [
        {
          ...CROP,
          imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 0, m12: 0 }
        }
      ]
    })
    expect(editedImageCrop(graph, imageEdit(node.id))).toBeNull()
  })

  test('rejects finite inverses that cannot produce a stable source layout', () => {
    const { graph, node } = graphWithCrop()
    const transforms = [
      { m00: 1e12, m01: 0, m02: 0, m10: 0, m11: 1e12, m12: 0 },
      { m00: 1e-308, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    ]

    for (const imageTransform of transforms) {
      graph.updateNode(node.id, { fills: [{ ...CROP, imageTransform }] })
      expect(editedImageCrop(graph, imageEdit(node.id))).toBeNull()
    }
  })

  test('builds crop layout from an explicitly supplied scene geometry', () => {
    const { graph, node } = graphWithCrop()
    const viewport = { panX: 10, panY: 5, zoom: 2 }
    const geometry = createSceneGeometry(
      graph,
      null,
      new Map([
        [
          node.id,
          {
            fields: {},
            transform: { x: 100, y: 25, rotation: 0, scaleX: 1, scaleY: 1 }
          }
        ]
      ])
    )
    expect(
      editedImageCropLayoutWithGeometry(graph, imageEdit(node.id), viewport, geometry)?.viewport[0]
    ).toEqual({ x: 250, y: 75 })
  })
})

describe('image crop edit lifecycle', () => {
  test('disposal removes crop observation and event subscriptions', () => {
    const graph = new SceneGraph()
    graph.images.set('photo', PNG)
    const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      fills: [structuredClone(CROP)]
    })
    const observeNodeChanges = graph.observeNodeChanges.bind(graph)
    let cropObservers = 0
    graph.observeNodeChanges = (observer) => {
      const isCropObserver =
        !observer.pause && !observer.resume && !observer.renamed && !observer.beforeRecord
      if (isCropObserver) cropObservers++
      const stop = observeNodeChanges(observer)
      let active = true
      return () => {
        if (!active) return
        active = false
        if (isCropObserver) cropObservers--
        stop()
      }
    }
    const editor = createEditor({ graph })
    editors.push(editor)
    const edit = imageEdit(node.id)
    editor.state.imageCropEdit = edit
    expect(cropObservers).toBe(1)

    editor.dispose()

    expect(cropObservers).toBe(0)
    editor.setTool('HAND')
    expect(editor.state.imageCropEdit).toBe(edit)
  })

  test('endPaintEdits clears image crop state with the other canvas paint edits', () => {
    const { editor } = editorWithCrop()
    const cropEdit = editor.state.imageCropEdit
    if (!cropEdit) throw new Error('missing crop edit')
    editor.state.gradientEdit = {
      nodeId: cropEdit.nodeId,
      paint: 'fills',
      index: 0,
      stop: 0
    }

    endPaintEdits(editor.state)

    expect(editor.state.imageCropEdit).toBeNull()
    expect(editor.state.gradientEdit).toBeNull()
  })

  test('selection, tool, read-only, and host edits clear crop state', () => {
    const selection = editorWithCrop()
    selection.editor.clearSelection()
    expect(selection.editor.state.imageCropEdit).toBeNull()

    const tool = editorWithCrop()
    tool.editor.setTool('HAND')
    expect(tool.editor.state.imageCropEdit).toBeNull()

    const readOnly = editorWithCrop()
    readOnly.editor.setReadOnly(true)
    expect(readOnly.editor.state.imageCropEdit).toBeNull()

    const restrictions = editorWithCrop()
    restrictions.editor.setHostRestrictions({ layerEdits: 'move' })
    expect(restrictions.editor.state.imageCropEdit).toBeNull()
  })

  test('page and graph changes clear crop state', async () => {
    const page = editorWithCrop()
    const secondPageId = page.editor.addPage('Second')
    await page.editor.switchPage(secondPageId)
    expect(page.editor.state.imageCropEdit).toBeNull()

    const graph = editorWithCrop()
    graph.editor.replaceGraph(new SceneGraph())
    expect(graph.editor.state.imageCropEdit).toBeNull()
  })

  test('an update that invalidates the crop target clears its state', () => {
    const { editor, node } = editorWithCrop()

    editor.graph.updateNode(node.id, {
      fills: [{ type: 'SOLID', color: CROP.color, opacity: 1, visible: true }]
    })

    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('same-index replacement clears a one- or three-paint crop target', () => {
    for (const paintCount of [1, 3]) {
      const { editor, graph, node } = editorWithCrop()
      const paints = Array.from({ length: paintCount }, (_, index) => ({
        ...structuredClone(CROP),
        imageTransform: { ...CROP_TRANSFORM, m02: index / 10 }
      }))
      graph.updateNode(node.id, { fills: paints })
      const index = paintCount === 1 ? 0 : 1
      const target = expectDefined(graph.getNode(node.id)?.fills[index], 'crop target')
      editor.state.imageCropEdit = imageEdit(node.id, {
        index,
        paintIdentity: imageCropPaintIdentity(target),
        paintListLength: paints.length
      })

      graph.updateNode(node.id, {
        fills: paints.map((paint, paintIndex) =>
          paintIndex === index
            ? { ...paint, imageTransform: { ...CROP_TRANSFORM, m02: 0.75 } }
            : paint
        )
      })

      expect(editor.state.imageCropEdit).toBeNull()
    }
  })

  test('an intentional replacement inherits the active crop identity', () => {
    const { editor, graph, node } = editorWithCrop()
    const paints = [structuredClone(CROP), structuredClone(CROP), structuredClone(CROP)]
    graph.updateNode(node.id, { fills: paints })
    const target = expectDefined(graph.getNode(node.id)?.fills[1], 'crop target')
    const edit = imageEdit(node.id, {
      index: 1,
      paintIdentity: imageCropPaintIdentity(target),
      paintListLength: paints.length
    })
    editor.state.imageCropEdit = edit

    graph.updateNode(node.id, {
      fills: paints.map((paint, index) =>
        index === 1
          ? inheritImageCropPaintIdentity(paint, {
              ...paint,
              imageTransform: { ...CROP_TRANSFORM, m02: 0.25 }
            })
          : paint
      )
    })

    expect(editor.state.imageCropEdit).toBe(edit)
  })

  test('undoing a paint reorder follows the one logical crop target', () => {
    const { graph, node } = graphWithCrop()
    const paints = [0.1, 0.2, 0.3].map((offset) => ({
      ...structuredClone(CROP),
      imageTransform: { ...CROP_TRANSFORM, m02: offset }
    }))
    graph.updateNode(node.id, { fills: paints })
    const editor = createEditor({ graph })
    editors.push(editor)
    editor.select([node.id])
    editor.updateNodeWithUndo(
      node.id,
      { fills: [paints[0], paints[2], paints[1]] },
      'Reorder fills'
    )
    const target = expectDefined(graph.getNode(node.id)?.fills[2], 'reordered crop target')
    const paintIdentity = imageCropPaintIdentity(target)
    editor.state.imageCropEdit = imageEdit(node.id, {
      index: 2,
      paintIdentity,
      paintListLength: paints.length
    })

    editor.undoAction()

    const restored = expectDefined(graph.getNode(node.id)?.fills[1], 'restored crop target')
    expect(editor.state.imageCropEdit).toMatchObject({ index: 1, paintIdentity })
    expect(imageCropPaintIdentity(restored)).toBe(paintIdentity)
  })

  test('undoing an intentional same-index replacement closes stale crop identity', () => {
    const { editor, graph, node } = editorWithCrop()
    const target = expectDefined(graph.getNode(node.id)?.fills[0], 'crop target')
    const paintIdentity = imageCropPaintIdentity(target)
    editor.state.imageCropEdit = imageEdit(node.id, {
      paintIdentity,
      paintListLength: 1
    })
    const replacement = inheritImageCropPaintIdentity(target, {
      ...target,
      imageTransform: { ...CROP_TRANSFORM, m02: 0.4 }
    })
    editor.updateNodeWithUndo(node.id, { fills: [replacement] }, 'Zoom crop')

    editor.undoAction()

    const restored = expectDefined(graph.getNode(node.id)?.fills[0], 'restored replacement')
    expect(editor.state.imageCropEdit).toBeNull()
    expect(restored.imageTransform).toEqual(CROP_TRANSFORM)
    expect(imageCropPaintIdentity(restored)).not.toBe(paintIdentity)
  })

  test('replaying a replacement closes instead of adopting equal paint content', () => {
    const { graph, node } = graphWithCrop()
    const first = {
      ...structuredClone(CROP),
      imageTransform: { ...CROP_TRANSFORM, m02: 0.2 }
    }
    const second = {
      ...structuredClone(CROP),
      imageTransform: { ...CROP_TRANSFORM, m02: 0.1 }
    }
    const replacement = {
      ...structuredClone(CROP),
      imageTransform: { ...CROP_TRANSFORM, m02: 0.2 }
    }
    graph.updateNode(node.id, { fills: [first, second] })
    const editor = createEditor({ graph })
    editors.push(editor)
    editor.select([node.id])
    editor.updateNodeWithUndo(node.id, { fills: [first, replacement] }, 'Replace image paint')
    const cropPaint = expectDefined(graph.getNode(node.id)?.fills[1], 'replacement crop paint')
    editor.state.imageCropEdit = imageEdit(node.id, {
      index: 1,
      paintIdentity: imageCropPaintIdentity(cropPaint),
      paintListLength: 2
    })

    editor.undoAction()

    expect(editor.state.imageCropEdit).toBeNull()
    expect(graph.getNode(node.id)?.fills.map((paint) => paint.imageTransform?.m02)).toEqual([
      0.2, 0.1
    ])
  })

  test('replay closes when equal paints cannot identify the reordered crop target', () => {
    const { graph, node } = graphWithCrop()
    const target = {
      ...structuredClone(CROP),
      imageTransform: { ...CROP_TRANSFORM, m02: 0.2 }
    }
    const paints = [
      { ...structuredClone(CROP), imageTransform: { ...CROP_TRANSFORM, m02: 0.1 } },
      target,
      { ...structuredClone(CROP), imageTransform: { ...CROP_TRANSFORM, m02: 0.3 } },
      structuredClone(target)
    ]
    graph.updateNode(node.id, { fills: paints })
    const editor = createEditor({ graph })
    editors.push(editor)
    editor.select([node.id])
    editor.updateNodeWithUndo(
      node.id,
      { fills: [paints[0], paints[2], paints[1], paints[3]] },
      'Reorder equal fills'
    )
    const reordered = expectDefined(graph.getNode(node.id)?.fills[2], 'reordered equal crop target')
    editor.state.imageCropEdit = imageEdit(node.id, {
      index: 2,
      paintIdentity: imageCropPaintIdentity(reordered),
      paintListLength: paints.length
    })

    editor.undoAction()

    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('an ancestor update that makes the target read-only clears crop state', () => {
    const { editor, ancestor } = editorWithNestedCrop()
    editor.graph.updateNode(ancestor.id, {
      librarySource: {
        identity: { libraryId: 'design-system', assetKey: 'crop', revisionId: 'r1' },
        sourceNodeId: 'source',
        readOnly: true
      }
    })

    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('hiding or locking the target or an ancestor clears crop state', () => {
    for (const invalidate of [
      (editor: Editor, node: SceneNode, _ancestor: SceneNode) =>
        editor.graph.updateNode(node.id, { visible: false }),
      (editor: Editor, node: SceneNode, _ancestor: SceneNode) =>
        editor.graph.updateNode(node.id, { locked: true }),
      (editor: Editor, _node: SceneNode, ancestor: SceneNode) =>
        editor.graph.updateNode(ancestor.id, { visible: false }),
      (editor: Editor, _node: SceneNode, ancestor: SceneNode) =>
        editor.graph.updateNode(ancestor.id, { locked: true })
    ]) {
      const { editor, node, ancestor } = editorWithNestedCrop()
      invalidate(editor, node, ancestor)
      expect(editor.state.imageCropEdit).toBeNull()
    }
  })

  test('hiding or zeroing the crop paint clears crop state', () => {
    for (const paint of [
      { ...CROP, visible: false },
      { ...CROP, opacity: 0 }
    ]) {
      const { editor, node } = editorWithCrop()
      editor.graph.updateNode(node.id, { fills: [paint] })
      expect(editor.state.imageCropEdit).toBeNull()
    }
  })

  test('moving an ancestor to another page clears crop state', () => {
    const { editor, graph, ancestor } = editorWithNestedCrop()
    const otherPage = editor.addPage('Other')
    graph.reparentNode(ancestor.id, otherPage)

    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('ancestor geometry and unrelated graph updates retain valid crop state', () => {
    const { editor, graph, ancestor } = editorWithNestedCrop()
    const edit = editor.state.imageCropEdit
    graph.updateNode(ancestor.id, { x: 40 })
    graph.updateNode(ancestor.id, { name: 'Renamed ancestor' })

    expect(editor.state.imageCropEdit).toBe(edit)
  })

  test('profile changes that keep all layer edits retain crop state', () => {
    const { editor } = editorWithCrop()
    const edit = editor.state.imageCropEdit

    editor.setHostRestrictions({ pathEdits: 'handles' })

    expect(editor.state.imageCropEdit).toBe(edit)
  })
})

describe('image crop overlay', () => {
  test('draws the transformed source outside the crop at reduced opacity and masks the viewport', async () => {
    const ck = await getCanvasKit()
    const surface = expectDefined(ck.MakeSurface(120, 60), 'crop overlay surface')
    const renderer = new SkiaRenderer(ck, surface)
    const { graph, node } = graphWithCrop()
    graph.updateNode(node.id, {
      fills: [
        {
          ...CROP,
          imageTransform: { m00: 0.5, m01: 0, m02: 0, m10: 0, m11: 0.5, m12: 0 }
        }
      ]
    })
    Object.assign(renderer, {
      dpr: 1,
      panX: 0,
      panY: 0,
      zoom: 1,
      viewportWidth: 120,
      viewportHeight: 60
    })

    try {
      const canvas = surface.getCanvas()
      canvas.clear(ck.Color4f(0, 0, 0, 0))
      drawImageCropHandles(renderer, canvas, graph, imageEdit(node.id))
      surface.flush()
      const snapshot = surface.makeImageSnapshot()
      try {
        const pixel = (x: number, y: number) =>
          expectDefined(
            snapshot.readPixels(x, y, {
              width: 1,
              height: 1,
              alphaType: ck.AlphaType.Unpremul,
              colorType: ck.ColorType.RGBA_8888,
              colorSpace: ck.ColorSpace.SRGB
            }),
            'overlay pixel'
          )
        expect([...pixel(40, 20)][3]).toBe(0)
        const outsideAlpha = [...pixel(80, 25)][3]
        expect(outsideAlpha).toBeGreaterThan(0)
        expect(outsideAlpha).toBeLessThan(200)
      } finally {
        snapshot.delete()
      }
    } finally {
      renderer.destroy()
    }
  })
})
