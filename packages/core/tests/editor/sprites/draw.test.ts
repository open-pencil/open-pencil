import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'
import { readSprite } from '@open-pencil/scene-graph/sprite'
import { aseFromSprite, createSpriteFromAse, decodeRGBAPNG } from '@open-pencil/sprite'
import { expectDefined } from '@open-pencil/test-support/assert'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

const BLUE = { r: 0, g: 0, b: 255, a: 255 }
const RED = { r: 1, g: 0, b: 0, a: 1 }

let editor: Editor

afterEach(() => editor.dispose())

/**
 * An 8 by 8 sprite drawn at its own size at the page's origin, so a canvas point is a pixel: a
 * Back layer filled blue, an empty Top layer, and a locked Locked layer above them. Its second
 * frame links Back's cel to the first frame's.
 */
function setup() {
  editor = createEditor()
  const sprite = createSpriteFromAse(
    editor.graph,
    editor.state.currentPageId,
    aseFile({
      width: 8,
      height: 8,
      layers: [aseLayer('Back'), aseLayer('Top'), aseLayer('Locked', { flags: 1 })],
      frames: [
        aseFrame([aseImageCel(0, 8, 8, rgbaPixels(64, BLUE))]),
        aseFrame([
          { ...aseImageCel(0, 0, 0, new Uint8Array()), content: { type: 'linked', frame: 0 } }
        ])
      ]
    })
  )
  const layer = (name: string) =>
    expectDefined(
      editor.graph.getChildren(sprite.id).find((node) => node.name === name),
      name
    )
  return { sprite, layer }
}

/** The RGBA a layer draws at sprite pixel `x`, `y`, clear where its cel has none. */
function pixel(node: SceneNode, x: number, y: number): number[] {
  const live = expectDefined(editor.graph.getNode(node.id), node.name)
  const hash = live.fills.at(0)?.imageHash
  if (!hash) return [0, 0, 0, 0]
  const png = decodeRGBAPNG(expectDefined(editor.graph.images.get(hash), 'cel image'))
  const at = { x: x - live.x, y: y - live.y }
  if (at.x < 0 || at.y < 0 || at.x >= png.width || at.y >= png.height) return [0, 0, 0, 0]
  const from = (at.y * png.width + at.x) * 4
  return Array.from(png.pixels.subarray(from, from + 4))
}

describe('drawing pixels', () => {
  test('the pencil sets every pixel on its path in the current color, as one undo step', () => {
    const { layer } = setup()
    const top = layer('Top')
    editor.setPixelColor(RED)
    const images = new Set(editor.graph.images.keys())
    expect(editor.pixelStrokeBegin(1.5, 1.5, 'draw')).toBe(true)
    editor.pixelStrokeTo(4.5, 1.5)
    editor.pixelStrokeTo(4.5, 3.5)
    editor.pixelStrokeEnd()
    for (const [x, y] of [
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
      [4, 2],
      [4, 3]
    ] as const) {
      expect(pixel(top, x, y)).toEqual([255, 0, 0, 255])
    }
    expect(pixel(top, 1, 2)).toEqual([0, 0, 0, 0])
    // The cel holds only what was drawn.
    expect(editor.graph.getNode(top.id)).toMatchObject({ x: 1, y: 1, width: 4, height: 3 })
    // Only the stroke's own image stays: its previews are gone.
    expect([...editor.graph.images.keys()].filter((hash) => !images.has(hash))).toHaveLength(1)
    editor.undo.undo()
    expect(editor.graph.getNode(top.id)?.fills).toEqual([])
    editor.undo.redo()
    expect(pixel(top, 4, 3)).toEqual([255, 0, 0, 255])
  })

  test('draws on the topmost layer it may, which it selects, when no layer is selected', () => {
    const { layer } = setup()
    editor.pixelStrokeBegin(0.5, 0.5, 'draw')
    editor.pixelStrokeEnd()
    expect([...editor.state.selectedIds]).toEqual([layer('Top').id])
    expect(pixel(layer('Locked'), 0, 0)).toEqual([0, 0, 0, 0])
  })

  test('the eraser clears pixels, and a layer it clears entirely keeps no cel', () => {
    const { layer } = setup()
    const back = layer('Back')
    editor.select([back.id])
    editor.pixelStrokeBegin(0.5, 0.5, 'erase')
    editor.pixelStrokeTo(7.5, 0.5)
    editor.pixelStrokeEnd()
    expect(pixel(back, 3, 0)).toEqual([0, 0, 0, 0])
    expect(editor.graph.getNode(back.id)).toMatchObject({ y: 1, height: 7 })
    for (let row = 1; row < 8; row++) {
      editor.pixelStrokeBegin(0.5, row + 0.5, 'erase')
      editor.pixelStrokeTo(7.5, row + 0.5)
      editor.pixelStrokeEnd()
    }
    expect(editor.graph.getNode(back.id)?.fills).toEqual([])
  })

  test('drawing on a linked cel changes the cel every linked frame shares', () => {
    const { sprite, layer } = setup()
    const back = layer('Back')
    editor.showSpriteFrame(sprite.id, 1)
    editor.select([back.id])
    editor.setPixelColor(RED)
    editor.pixelStrokeBegin(2.5, 2.5, 'draw')
    editor.pixelStrokeEnd()
    const file = aseFromSprite(
      editor.graph,
      expectDefined(editor.graph.getNode(sprite.id), 'sprite')
    )
    expect(file.frames[1]?.cels[0]?.content).toEqual({ type: 'linked', frame: 0 })
    const first = file.frames[0]?.cels[0]?.content
    expect(
      first?.type === 'image'
        ? Array.from(first.image.pixels.subarray((2 * 8 + 2) * 4, (2 * 8 + 3) * 4))
        : null
    ).toEqual([255, 0, 0, 255])
  })

  test('Shift draws a line on from where the last stroke on the layer ended', () => {
    const { layer } = setup()
    const top = layer('Top')
    editor.pixelStrokeBegin(1.5, 6.5, 'draw')
    editor.pixelStrokeEnd()
    editor.pixelStrokeBegin(5.5, 6.5, 'draw', true)
    editor.pixelStrokeEnd()
    for (let x = 1; x <= 5; x++) expect(pixel(top, x, 6)).toEqual([0, 0, 0, 255])
  })

  test('a cancelled stroke leaves the layer and the document’s images as they were', () => {
    const { layer } = setup()
    const top = layer('Top')
    const images = new Set(editor.graph.images.keys())
    editor.pixelStrokeBegin(1.5, 1.5, 'draw')
    editor.pixelStrokeTo(6.5, 6.5)
    editor.pixelStrokeCancel()
    expect(editor.graph.getNode(top.id)?.fills).toEqual([])
    expect(new Set(editor.graph.images.keys())).toEqual(images)
    expect(editor.undo.canUndo).toBe(false)
  })
})

describe('filling and picking pixels', () => {
  test('the fill fills the area of one color it is pressed in, and nothing past it', () => {
    const { layer } = setup()
    const top = layer('Top')
    editor.select([top.id])
    // A wall across the layer, so the fill stops at it.
    editor.pixelStrokeBegin(0.5, 4.5, 'draw')
    editor.pixelStrokeTo(7.5, 4.5)
    editor.pixelStrokeEnd()
    editor.setPixelColor(RED)
    expect(editor.pixelFill(3.5, 1.5)).toBe(true)
    expect(pixel(top, 0, 0)).toEqual([255, 0, 0, 255])
    expect(pixel(top, 7, 3)).toEqual([255, 0, 0, 255])
    expect(pixel(top, 3, 4)).toEqual([0, 0, 0, 255])
    expect(pixel(top, 3, 6)).toEqual([0, 0, 0, 0])
    // Filling an area with its own color changes nothing.
    expect(editor.pixelFill(3.5, 1.5)).toBe(false)
  })

  test('picks the color of the topmost visible layer that has a pixel there', () => {
    setup()
    expect(editor.pixelPickColor(3.5, 3.5)).toBe(true)
    expect(editor.state.pixelColor).toEqual({ r: 0, g: 0, b: 1, a: 1 })
    expect(editor.pixelPickColor(30, 30)).toBe(false)
  })
})

describe('drawing at the Motion playhead', () => {
  const shownFrame = (id: string) =>
    readSprite(expectDefined(editor.graph.getNode(id), 'sprite'))?.frame

  test('a stroke on the frame the playhead shows makes it the shown one, as one undo step', () => {
    const { sprite, layer } = setup()
    // The second frame starts 100 ms in.
    editor.setMotionPlayhead(sprite.id, 0.15)
    expect(shownFrame(sprite.id)).toBe(0)
    editor.pixelStrokeBegin(1.5, 1.5, 'draw')
    editor.pixelStrokeEnd()
    expect(shownFrame(sprite.id)).toBe(1)
    expect(pixel(layer('Top'), 1, 1)).toEqual([0, 0, 0, 255])
    editor.undo.undo()
    expect({
      frame: shownFrame(sprite.id),
      fills: editor.graph.getNode(layer('Top').id)?.fills
    }).toEqual({
      frame: 0,
      fills: []
    })
    expect(editor.undo.canUndo).toBe(false)
  })

  test('scrubbing the playhead changes nothing in the document', () => {
    const { sprite } = setup()
    editor.setMotionPlayhead(sprite.id, 0.15)
    editor.setMotionPlayhead(sprite.id, 0.05)
    expect(shownFrame(sprite.id)).toBe(0)
    expect(editor.undo.canUndo).toBe(false)
  })
})

describe('the paint bucket’s preview', () => {
  /** Draws a ring on Top around pixel 3, 3, so a fill inside it stays inside. */
  function ring() {
    const { sprite, layer } = setup()
    editor.select([layer('Top').id])
    const points = [
      [2, 2],
      [4, 2],
      [4, 4],
      [2, 4],
      [2, 2]
    ]
    editor.pixelStrokeBegin(2.5, 2.5, 'draw')
    for (const [x, y] of points) editor.pixelStrokeTo((x ?? 0) + 0.5, (y ?? 0) + 0.5)
    editor.pixelStrokeEnd()
    return { sprite, layer }
  }

  /** The sprite pixels the preview shows, as `x,y`. */
  function previewed(): string[] {
    const preview = editor.state.pixelFillPreview
    if (!preview) return []
    const shown: string[] = []
    for (let index = 0; index < preview.width * preview.height; index++) {
      if (preview.pixels[index * 4 + 3]) {
        shown.push(`${index % preview.width},${Math.floor(index / preview.width)}`)
      }
    }
    return shown
  }

  test('shows the area a fill would set, and the fill sets exactly it', () => {
    const { layer } = ring()
    const undoSteps = editor.undo.canUndo
    editor.pixelFillHover(3.5, 3.5)
    expect(previewed()).toEqual(['3,3'])
    // Hovering changes nothing in the document.
    expect(editor.undo.canUndo).toBe(undoSteps)
    expect(pixel(layer('Top'), 3, 3)).toEqual([0, 0, 0, 0])
    editor.pixelFill(3.5, 3.5)
    expect(editor.state.pixelFillPreview).toBeNull()
    expect(pixel(layer('Top'), 3, 3)).toEqual([0, 0, 0, 255])
    expect(pixel(layer('Top'), 5, 5)).toEqual([0, 0, 0, 0])
  })

  test('outside the ring covers every pixel the ring does not hold', () => {
    ring()
    editor.pixelFillHover(6.5, 6.5)
    // 64 pixels, less the ring's 8 and the one inside it.
    expect(previewed()).toHaveLength(55)
  })

  test('shows nothing where the fill would change nothing, or off the sprite', () => {
    ring()
    editor.pixelFillHover(2.5, 2.5)
    expect(editor.state.pixelFillPreview).toBeNull()
    editor.pixelFillHover(3.5, 3.5)
    editor.pixelFillHover(40, 40)
    expect(editor.state.pixelFillPreview).toBeNull()
  })
})
