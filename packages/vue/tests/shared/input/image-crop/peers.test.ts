import { afterEach, describe, expect, test } from 'bun:test'

import { type Editor } from '@open-pencil/core'
import { SceneGraph, type Fill, type SceneNode, type Stroke } from '@open-pencil/scene-graph'
import { copyFills } from '@open-pencil/scene-graph/copy'
import { paint } from '@open-pencil/test-support/paints'

import { enterImageCrop } from '#vue/shared/input/image-crop/mode'

import {
  CROP,
  disposeEditors,
  MEASURED,
  measuredCrop,
  NO_KEYS,
  PNG,
  startCrop,
  transformOf,
  WIDE_PNG
} from './scene'

afterEach(disposeEditors)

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
    const added = paint(CROP.color)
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

  test('a frame drag cropping a fill keeps a stroke someone else added', () => {
    const { editor, node } = measuredCrop()
    const stroke: Stroke = { ...structuredClone(CROP), weight: 4, align: 'CENTER' }
    const drag = startCrop(editor, 200, 60)
    drag.update(220, 60, NO_KEYS)
    peerSets(editor, node, { strokes: [stroke] })
    drag.cancel()

    expect(node.strokes).toHaveLength(1)
    expect(node.source.editedFields).toContain('strokes')
    expect(node.source.editedFields).not.toContain('width')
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
