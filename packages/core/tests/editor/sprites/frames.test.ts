import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { readSprite } from '@open-pencil/scene-graph/sprite'
import { createSpriteFromAse } from '@open-pencil/sprite'
import { expectDefined } from '@open-pencil/test-support/assert'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

let editor: Editor

afterEach(() => editor.dispose())

function setup() {
  editor = createEditor()
  const sprite = createSpriteFromAse(
    editor.graph,
    editor.state.currentPageId,
    aseFile({
      layers: [aseLayer('Ball')],
      frames: [
        aseFrame([aseImageCel(0, 1, 1, rgbaPixels(1, { r: 255, g: 0, b: 0, a: 255 }))]),
        aseFrame([aseImageCel(0, 1, 1, rgbaPixels(1, { r: 0, g: 0, b: 255, a: 255 }), { x: 2 })])
      ]
    })
  )
  const layer = expectDefined(editor.graph.getChildren(sprite.id)[0], 'layer')
  return { sprite, layer }
}

const shownFrame = (id: string) =>
  readSprite(expectDefined(editor.graph.getNode(id), 'sprite'))?.frame
const layerX = (id: string) => editor.graph.getNode(id)?.x

describe('sprites in the editor', () => {
  test('shows another frame as one undo step', () => {
    const { sprite, layer } = setup()
    expect(editor.showSpriteFrame(sprite.id, 1)).toBe(true)
    expect({ frame: shownFrame(sprite.id), x: layerX(layer.id) }).toEqual({ frame: 1, x: 2 })
    editor.undo.undo()
    expect({ frame: shownFrame(sprite.id), x: layerX(layer.id) }).toEqual({ frame: 0, x: 0 })
    editor.undo.redo()
    expect({ frame: shownFrame(sprite.id), x: layerX(layer.id) }).toEqual({ frame: 1, x: 2 })
  })

  test('leaves a frame that is shown or does not exist alone', () => {
    const { sprite } = setup()
    expect(editor.showSpriteFrame(sprite.id, 0)).toBe(false)
    expect(editor.showSpriteFrame(sprite.id, 5)).toBe(false)
    expect(editor.undo.canUndo).toBe(false)
  })
})
