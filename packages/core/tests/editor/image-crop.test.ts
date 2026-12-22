import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import {
  createEditor,
  editedImageCrop,
  editedImageCropLayout,
  type Editor,
  type ImageCropEdit
} from '@open-pencil/core'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { drawImageCropHandles } from '#core/canvas/overlays/handles/image-crop'
import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { endPaintEdits } from '#core/editor/state'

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
})

describe('image crop edit lifecycle', () => {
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
