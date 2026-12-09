import { describe, expect, test } from 'bun:test'

import {
  ASE_CHUNKS,
  ASE_HEADER_FLAGS,
  readAseFile,
  SpriteFileError,
  writeAseFile,
  type AseFile
} from '@open-pencil/sprite'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

const RED = { r: 255, g: 0, b: 0, a: 255 }

/** The types of the first frame's chunks, in order. */
function firstFrameChunkTypes(data: Uint8Array): number[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const count = view.getUint32(128 + 12, true)
  const types: number[] = []
  let offset = 128 + 16
  for (let index = 0; index < count; index++) {
    types.push(view.getUint16(offset + 4, true))
    offset += view.getUint32(offset, true)
  }
  return types
}

/** A sprite that uses every part of the format the codec models. */
function everything(): AseFile {
  const uuid = (seed: number) => new Uint8Array(16).fill(seed)
  return aseFile({
    width: 6,
    height: 6,
    flags:
      ASE_HEADER_FLAGS.layerOpacity | ASE_HEADER_FLAGS.groupBlending | ASE_HEADER_FLAGS.layerUUIDs,
    layers: [
      aseLayer('Group', { type: 'group', uuid: uuid(1), opacity: 200, blendMode: 'screen' }),
      aseLayer('Body', {
        childLevel: 1,
        uuid: uuid(2),
        blendMode: 'subtract',
        userData: {
          text: 'note',
          color: RED,
          properties: new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
        }
      }),
      aseLayer('Tiles', { type: 'tilemap', tilesetIndex: 0, uuid: uuid(3) })
    ],
    frames: [
      aseFrame(
        [
          aseImageCel(1, 2, 1, rgbaPixels(2, RED), {
            x: -1,
            y: 3,
            opacity: 128,
            zIndex: -2,
            extra: { flags: 1, x: 65536, y: 0, width: 131072, height: 65536 },
            userData: { text: 'cel', color: null, properties: null }
          }),
          {
            layerIndex: 2,
            x: 0,
            y: 0,
            opacity: 255,
            zIndex: 0,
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
            },
            extra: null,
            userData: null
          }
        ],
        120
      ),
      {
        duration: 80,
        cels: [
          { ...aseImageCel(1, 0, 0, new Uint8Array()), content: { type: 'linked', frame: 0 } }
        ],
        unknownChunks: [{ type: 0x2099, data: new Uint8Array([7]) }]
      }
    ],
    tags: [
      {
        from: 0,
        to: 1,
        direction: 'ping-pong',
        repeat: 2,
        color: { r: 1, g: 2, b: 3 },
        name: 'walk',
        userData: { text: null, color: { r: 1, g: 2, b: 3, a: 255 }, properties: null }
      }
    ],
    palette: [
      { color: { r: 0, g: 0, b: 0, a: 0 }, name: 'Clear' },
      { color: RED, name: null }
    ],
    colorProfile: { type: 'icc', flags: 1, gamma: 65536, icc: new Uint8Array([9, 9]) },
    externalFiles: [{ id: 1, type: 2, name: 'aseprite/Attachment-System' }],
    slices: [
      {
        flags: 3,
        name: 'Button',
        keys: [
          {
            frame: 0,
            x: 1,
            y: 1,
            width: 4,
            height: 4,
            center: { x: 1, y: 1, width: 2, height: 2 },
            pivot: { x: 2, y: 2 }
          }
        ],
        userData: { text: 'slice', color: null, properties: null }
      }
    ],
    tilesets: [
      {
        id: 0,
        flags: 6,
        tileCount: 2,
        tileWidth: 1,
        tileHeight: 1,
        baseIndex: 1,
        name: 'Ground',
        external: null,
        pixels: new Uint8Array([0, 0, 0, 0, ...Object.values(RED)]),
        userData: { text: 'tiles', color: null, properties: null },
        tileUserData: [null, { text: 'grass', color: null, properties: null }]
      }
    ],
    userData: { text: 'sprite', color: null, properties: null }
  })
}

describe('writeAseFile', () => {
  test('writes back every part of a sprite it reads', () => {
    const file = everything()
    expect(readAseFile(writeAseFile(file))).toEqual(file)
  })

  test('writes the old palette chunk while it can hold the palette, as Aseprite does', () => {
    const opaque = aseFile({ palette: [{ color: RED, name: null }] })
    expect(firstFrameChunkTypes(writeAseFile(opaque))).toContain(ASE_CHUNKS.oldPalette)
    expect(firstFrameChunkTypes(writeAseFile(opaque))).not.toContain(ASE_CHUNKS.palette)
    const named = aseFile({ palette: [{ color: RED, name: 'Red' }] })
    expect(firstFrameChunkTypes(writeAseFile(named))).toEqual(
      expect.arrayContaining([ASE_CHUNKS.palette])
    )
  })

  test('writes layer ids only when every layer has one', () => {
    const file = aseFile({
      flags: ASE_HEADER_FLAGS.layerUUIDs,
      layers: [aseLayer('A', { uuid: new Uint8Array(16).fill(1) }), aseLayer('B')]
    })
    const read = readAseFile(writeAseFile(file))
    expect(read.flags & ASE_HEADER_FLAGS.layerUUIDs).toBe(0)
    expect(read.layers.map((layer) => layer.uuid)).toEqual([null, null])
  })

  test('writes a file of any length, its buffer growing at any field', () => {
    // Enough frames that the writer's buffer grows at headers, sizes, and pixels alike.
    const frames = Array.from({ length: 700 }, (_, index) =>
      aseFrame([aseImageCel(0, 1, 1, rgbaPixels(1, RED), { x: index % 4 })], 10 + (index % 7))
    )
    const file = aseFile({ layers: [aseLayer('A')], frames })
    expect(readAseFile(writeAseFile(file))).toEqual(file)
  })

  test('refuses a sprite the format cannot hold', () => {
    expect(() => writeAseFile(aseFile({ frames: [] }))).toThrow(SpriteFileError)
    const short = aseFile({
      layers: [aseLayer('A')],
      frames: [aseFrame([aseImageCel(0, 2, 2, new Uint8Array(3))])]
    })
    expect(() => writeAseFile(short)).toThrow(/does not hold its pixels/)
  })
})
