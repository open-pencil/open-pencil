import type { SceneGraph } from '@open-pencil/scene-graph'
import { createSpriteFromAse } from '@open-pencil/sprite'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

const QUADRANTS = [
  { x: 0, y: 0, color: { r: 220, g: 40, b: 40, a: 255 } },
  { x: 4, y: 0, color: { r: 40, g: 160, b: 60, a: 255 } },
  { x: 0, y: 4, color: { r: 40, g: 80, b: 220, a: 255 } },
  { x: 4, y: 4, color: { r: 240, g: 200, b: 40, a: 255 } }
]

/**
 * An 8 by 8 sprite of four opaque 4 by 4 layers, one per quadrant: at a
 * zoom that puts their shared edges inside device pixels, layers drawn apart would show seams.
 */
export function createSpriteScene(graph: SceneGraph, pageId: string) {
  const sprite = createSpriteFromAse(
    graph,
    pageId,
    aseFile({
      width: 8,
      height: 8,
      layers: QUADRANTS.map((_, index) => aseLayer(`Quadrant ${index + 1}`)),
      frames: [
        aseFrame(
          QUADRANTS.map(({ x, y, color }, index) =>
            aseImageCel(index, 4, 4, rgbaPixels(16, color), { x, y })
          )
        )
      ]
    }),
    { name: 'Quadrants' }
  )
  graph.updateNode(sprite.id, { x: 20, y: 20 })
  return [sprite.id]
}

/**
 * A 4 by 4 sprite with two frames of one layer: red in the left half, then blue in the right half,
 * so a canvas showing the second frame differs from the layer's own fields everywhere.
 */
export function createTwoFrameSpriteScene(graph: SceneGraph, pageId: string) {
  const sprite = createSpriteFromAse(
    graph,
    pageId,
    aseFile({
      width: 4,
      height: 4,
      layers: [aseLayer('Half')],
      frames: [
        aseFrame([aseImageCel(0, 2, 4, rgbaPixels(8, { r: 220, g: 40, b: 40, a: 255 }))]),
        aseFrame([aseImageCel(0, 2, 4, rgbaPixels(8, { r: 40, g: 80, b: 220, a: 255 }), { x: 2 })])
      ]
    }),
    { name: 'Halves' }
  )
  graph.updateNode(sprite.id, { x: 20, y: 20 })
  return [sprite.id]
}
