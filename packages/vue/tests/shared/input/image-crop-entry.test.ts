import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { createEditor, type Editor } from '@open-pencil/core'
import type { Fill } from '@open-pencil/scene-graph'
import { coverImageTransform } from '@open-pencil/scene-graph/images'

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

  test.each([
    ['removing an earlier paint', (fills: Fill[]) => fills.slice(1)],
    ['reordering paints', (fills: Fill[]) => [fills[0], fills[2], fills[1]]]
  ])('clears crop after %s without retargeting a three-paint list', (_name, change) => {
    const { editor, node } = editorWithFills([
      structuredClone(CROP),
      structuredClone(CROP),
      structuredClone(CROP)
    ])
    expect(enterImageCrop(editor, node.id, 'fills', 1)).toBe(true)
    const current = editor.graph.getNode(node.id)
    if (!current) throw new Error('Missing crop node')

    editor.graph.updateNode(node.id, { fills: change(current.fills) })

    expect(editor.state.imageCropEdit).toBeNull()
  })
})
