import { describe, expect, test } from 'bun:test'

import { decode } from 'fast-png'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readPixelLayer, readSprite } from '@open-pencil/scene-graph/sprite'
import {
  ASE_HEADER_FLAGS,
  ASE_LAYER_FLAGS,
  aseFromSpriteGraph,
  spriteGraphFromAse,
  type AseFile
} from '@open-pencil/sprite'
import { expectDefined } from '@open-pencil/test-support/assert'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

const RED = { r: 255, g: 0, b: 0, a: 255 }

function spriteOfGraph(graph: SceneGraph): SceneNode {
  const page = expectDefined(graph.getPages()[0], 'page')
  return expectDefined(graph.getChildren(page.id)[0], 'sprite')
}

/** The RGBA pixels a layer's fill draws. */
function drawnPixels(graph: SceneGraph, node: SceneNode): number[] {
  const hash = expectDefined(node.fills[0]?.imageHash, `${node.name} fill`)
  return [...decode(expectDefined(graph.images.get(hash), 'image')).data]
}

function indexed(overrides: Partial<AseFile>): AseFile {
  return aseFile({
    colorDepth: 8,
    transparentIndex: 0,
    palette: [
      { color: { r: 9, g: 9, b: 9, a: 255 }, name: null },
      { color: RED, name: null }
    ],
    ...overrides
  })
}

describe('spriteGraphFromAse', () => {
  test('draws the first frame as a frame of rectangles, groups as frames holding theirs', () => {
    const graph = spriteGraphFromAse(
      aseFile({
        width: 8,
        height: 6,
        layers: [
          aseLayer('Back'),
          aseLayer('Group', { type: 'group', opacity: 128, blendMode: 'multiply' }),
          aseLayer('Arm', { childLevel: 1, flags: ASE_LAYER_FLAGS.visible, opacity: 51 })
        ],
        frames: [
          aseFrame([aseImageCel(2, 2, 1, rgbaPixels(2, RED), { x: 3, y: 4, opacity: 102 })]),
          aseFrame()
        ]
      }),
      { name: 'Hero' }
    )
    expect(graph.documentKind).toBe('pixel')
    const sprite = spriteOfGraph(graph)
    expect({
      type: sprite.type,
      name: sprite.name,
      width: sprite.width,
      clips: sprite.clipsContent
    }).toEqual({
      type: 'FRAME',
      name: 'Hero',
      width: 8,
      clips: true
    })
    expect(readSprite(sprite)?.frames).toEqual([100, 100])
    const [back, group] = graph.getChildren(sprite.id)
    expect(back?.fills).toEqual([])
    expect({ type: group?.type, opacity: group?.opacity, blend: group?.blendMode }).toEqual({
      type: 'FRAME',
      opacity: 128 / 255,
      blend: 'MULTIPLY'
    })
    const arm = expectDefined(graph.getChildren(expectDefined(group, 'group').id)[0], 'arm')
    expect({
      x: arm.x,
      y: arm.y,
      width: arm.width,
      locked: arm.locked,
      opacity: arm.opacity
    }).toEqual({
      x: 3,
      y: 4,
      width: 2,
      locked: true,
      opacity: 51 / 255
    })
    expect(arm.fills[0]?.opacity).toBe(102 / 255)
    expect(drawnPixels(graph, arm)).toEqual([...rgbaPixels(2, RED)])
  })

  test('takes group opacity and blending as normal where the file says they do not count', () => {
    const graph = spriteGraphFromAse(
      aseFile({
        flags: ASE_HEADER_FLAGS.layerOpacity,
        layers: [aseLayer('Group', { type: 'group', opacity: 10, blendMode: 'screen' })]
      })
    )
    const group = expectDefined(graph.getChildren(spriteOfGraph(graph).id)[0], 'group')
    expect({ opacity: group.opacity, blend: group.blendMode }).toEqual({
      opacity: 1,
      blend: 'PASS_THROUGH'
    })
    expect(aseFromSpriteGraph(graph).layers[0]).toMatchObject({ opacity: 10, blendMode: 'normal' })
  })

  test('clears the transparent index everywhere but the background', () => {
    const cel = (layer: number) => aseImageCel(layer, 2, 1, new Uint8Array([0, 1]))
    const graph = spriteGraphFromAse(
      indexed({
        layers: [
          aseLayer('Background', { flags: 3 | ASE_LAYER_FLAGS.background }),
          aseLayer('Ink')
        ],
        frames: [aseFrame([cel(0), cel(1)])]
      })
    )
    const [background, ink] = graph.getChildren(spriteOfGraph(graph).id)
    expect(drawnPixels(graph, expectDefined(background, 'background'))).toEqual([
      9, 9, 9, 255, 255, 0, 0, 255
    ])
    expect(drawnPixels(graph, expectDefined(ink, 'ink'))).toEqual([0, 0, 0, 0, 255, 0, 0, 255])
    expect(readPixelLayer(expectDefined(ink, 'ink'))?.cels[0]?.indices).toMatch(/^[0-9a-f]{40}$/)
  })

  test('draws grayscale as gray', () => {
    const graph = spriteGraphFromAse(
      aseFile({
        colorDepth: 16,
        layers: [aseLayer('Shade')],
        frames: [aseFrame([aseImageCel(0, 1, 1, new Uint8Array([90, 200]))])]
      })
    )
    const shade = expectDefined(graph.getChildren(spriteOfGraph(graph).id)[0], 'shade')
    expect(drawnPixels(graph, shade)).toEqual([90, 90, 90, 200])
  })

  test('draws a tilemap from its tileset, flipped as each tile says', () => {
    const left = [255, 0, 0, 255]
    const right = [0, 0, 255, 255]
    const graph = spriteGraphFromAse(
      aseFile({
        width: 4,
        height: 1,
        layers: [aseLayer('Tiles', { type: 'tilemap', tilesetIndex: 0 })],
        tilesets: [
          {
            id: 0,
            flags: 6,
            tileCount: 2,
            tileWidth: 2,
            tileHeight: 1,
            baseIndex: 1,
            name: '',
            external: null,
            pixels: new Uint8Array([...Array.from({ length: 8 }, () => 0), ...left, ...right]),
            userData: null,
            tileUserData: []
          }
        ],
        frames: [
          aseFrame([
            {
              ...aseImageCel(0, 0, 0, new Uint8Array()),
              content: {
                type: 'tilemap',
                tilemap: {
                  width: 2,
                  height: 1,
                  bitsPerTile: 32,
                  tileIdMask: 0x1fffffff,
                  xFlipMask: 0x20000000,
                  yFlipMask: 0x40000000,
                  diagonalFlipMask: 0x80000000,
                  tiles: new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0x20])
                }
              }
            }
          ])
        ]
      })
    )
    const tiles = expectDefined(graph.getChildren(spriteOfGraph(graph).id)[0], 'tiles')
    expect(drawnPixels(graph, tiles)).toEqual([...left, ...right, ...right, ...left])
  })

  test('draws a blend mode it lacks as normal and writes it back', () => {
    const graph = spriteGraphFromAse(
      aseFile({ layers: [aseLayer('Cut', { blendMode: 'subtract' })] })
    )
    const cut = expectDefined(graph.getChildren(spriteOfGraph(graph).id)[0], 'cut')
    expect(cut.blendMode).toBe('NORMAL')
    expect(aseFromSpriteGraph(graph).layers[0]?.blendMode).toBe('subtract')
    graph.updateNode(cut.id, { blendMode: 'SCREEN' })
    expect(aseFromSpriteGraph(graph).layers[0]?.blendMode).toBe('screen')
  })
})
