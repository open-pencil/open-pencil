import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { createEditor, type Editor } from '@open-pencil/core'
import type { Fill } from '@open-pencil/scene-graph'
import { coverImageTransform, imageFillMatrix } from '@open-pencil/scene-graph/images'

import { createTextEditInput } from '#vue/canvas/text-edit/input'
import { enterImageCrop } from '#vue/shared/input/image-crop'

const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
const CROP: Fill = {
  type: 'IMAGE',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  imageHash: 'photo',
  imageScaleMode: 'CROP',
  imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
}
const PRESS = { shiftKey: false, altKey: false, metaKey: false, ctrlKey: false } as MouseEvent
const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function editorWithFills(fills: Fill[]) {
  const editor = createEditor()
  editors.push(editor)
  editor.graph.images.set('photo', PNG)
  const node = editor.graph.createNode('VECTOR', editor.state.currentPageId, {
    width: 200,
    height: 100,
    fills,
    vectorNetwork: { vertices: [], segments: [], regions: [] }
  })
  return { editor, node }
}

describe('image crop entry regressions', () => {
  test('double-click records centered cover conversion from Fill before entering crop', () => {
    const fill: Fill = { ...structuredClone(CROP), imageScaleMode: 'FILL' }
    delete fill.imageTransform
    const { editor, node } = editorWithFills([fill])
    editor.select([node.id])
    editor.undo.clear()
    const input = createTextEditInput({
      editor,
      getCoords: () => ({ cx: 100, cy: 50 }),
      hitTestLayer: () => editor.graph.getNode(node.id) ?? null,
      hitTestSectionTitle: () => null,
      hitTestComponentLabel: () => null,
      hitTestFrameTitle: () => null,
      getClickCount: () => 2,
      setDrag: () => undefined
    })

    input.pressDeeper(PRESS)

    const converted = editor.graph.getNode(node.id)?.fills[0]
    expect(converted?.imageScaleMode).toBe('CROP')
    expect(converted?.imageTransform).toEqual(coverImageTransform(200, 100, 1, 1))
    expect(editor.state.imageCropEdit).toMatchObject({ nodeId: node.id, paint: 'fills', index: 0 })
    expect(editor.undo.canUndo).toBe(true)
    editor.undo.undo()
    expect(editor.graph.getNode(node.id)?.fills[0].imageScaleMode).toBe('FILL')
    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('clears crop after removing an earlier paint without retargeting a three-paint list', () => {
    const { editor, node } = editorWithFills([
      structuredClone(CROP),
      structuredClone(CROP),
      structuredClone(CROP)
    ])
    expect(enterImageCrop(editor, node.id, 'fills', 1)).toBe(true)
    const current = editor.graph.getNode(node.id)
    if (!current) throw new Error('Missing crop node')

    editor.graph.updateNode(node.id, { fills: current.fills.slice(1) })

    expect(editor.state.imageCropEdit).toBeNull()
  })

  test('follows the exact paint identity through a three-paint reorder', () => {
    const { editor, node } = editorWithFills([
      structuredClone(CROP),
      {
        ...structuredClone(CROP),
        imageTransform: { m00: 1, m01: 0, m02: 0.2, m10: 0, m11: 1, m12: 0 }
      },
      structuredClone(CROP)
    ])
    expect(enterImageCrop(editor, node.id, 'fills', 1)).toBe(true)
    const current = editor.graph.getNode(node.id)
    if (!current) throw new Error('Missing crop node')

    editor.graph.updateNode(node.id, {
      fills: [current.fills[0], current.fills[2], current.fills[1]]
    })

    expect(editor.state.imageCropEdit).toMatchObject({ paint: 'fills', index: 2 })
  })

  test.each(['FILL', 'FIT'] as const)(
    'conversion preserves the rendered placement of a rotated %s',
    (imageScaleMode) => {
      const fill: Fill = {
        ...structuredClone(CROP),
        imageScaleMode,
        imageRotation: 90
      }
      delete fill.imageTransform
      const { editor, node } = editorWithFills([fill])
      const gif = toUint8Array(
        'R0lGODdhJQAVAIEAAP8AAAAAAAAAAAAAACwAAAAAJQAVAAAILwABCBhQKCBEs2ZNm3bt27Rqxw1cQC4qBAkhYMGHBt/8JQ=='
      )
      editor.graph.images.set('photo', gif)
      const original = imageFillMatrix(fill, node, 37, 21)

      expect(enterImageCrop(editor, node.id, 'fills', 0)).toBe(true)

      const converted = editor.graph.getNode(node.id)?.fills[0]
      if (converted?.imageScaleMode !== 'CROP') throw new Error('Missing converted crop')
      const placed = imageFillMatrix(converted, node, 37, 21)
      for (let index = 0; index < original.length; index++)
        expect(placed[index]).toBeCloseTo(original[index], 8)
      expect(converted.imageRotation).toBe(90)
    }
  )

  test('an unrotated Fit keeps the picker cover starting transform', () => {
    const fill: Fill = { ...structuredClone(CROP), imageScaleMode: 'FIT' }
    delete fill.imageTransform
    const { editor, node } = editorWithFills([fill])

    expect(enterImageCrop(editor, node.id, 'fills', 0)).toBe(true)

    expect(editor.graph.getNode(node.id)?.fills[0].imageTransform).toEqual(
      coverImageTransform(200, 100, 1, 1)
    )
  })
})
