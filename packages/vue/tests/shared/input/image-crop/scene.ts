import { toUint8Array } from 'js-base64'

import { createEditor, type Editor } from '@open-pencil/core'
import type { Fill, SceneNode } from '@open-pencil/scene-graph'

import { tryStartImageCropDrag } from '#vue/shared/input/image-crop/drag'
import { enterImageCrop } from '#vue/shared/input/image-crop/mode'
import type { DragImageCrop, DragState } from '#vue/shared/input/types'

export const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
/** A PNG header alone, naming a 400 × 200 image, whose pixels no test reads. */
export const WIDE_PNG = new Uint8Array([
  ...PNG.slice(0, 16),
  0,
  0,
  1,
  144,
  0,
  0,
  0,
  200,
  ...PNG.slice(24)
])
export const TRANSFORM = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
export const CROP: Fill = {
  type: 'IMAGE',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  imageHash: 'photo',
  imageScaleMode: 'CROP',
  imageTransform: TRANSFORM
}

const editors: Editor[] = []

/** Disposes the editors the tests made; each file runs it after each test. */
export function disposeEditors() {
  for (const editor of editors.splice(0)) editor.dispose()
}

export function cropEditor(): Editor {
  const editor = createEditor()
  editors.push(editor)
  return editor
}

export const NO_KEYS = { altKey: false, ctrlKey: false, shiftKey: false }

export function startCrop(editor: Editor, x = 50, y = 50): DragImageCrop {
  let drag: DragState | null = null
  tryStartImageCropDrag(editor, x, y, (next) => (drag = next))
  const started = drag as DragState | null
  if (started?.type !== 'image-crop') throw new Error('Crop drag did not start')
  return started
}

export function transformOf(editor: Editor, nodeId: string, paint: 'fills' | 'strokes' = 'fills') {
  return editor.graph.getNode(nodeId)?.[paint][0].imageTransform
}

/** A layer over a larger picture, as measured in Figma: 200 × 120 over 400 × 200 at (-120, -40). */
export const MEASURED = { m00: 0.5, m01: 0, m02: 0.3, m10: 0, m11: 0.6, m12: 0.2 }

export function measuredCrop(changes: Partial<SceneNode> = {}, transform = MEASURED) {
  const editor = cropEditor()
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
