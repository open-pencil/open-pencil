import { describe, expect, test } from 'bun:test'

import { zlibSync } from 'fflate'

import {
  ASE_CHUNKS,
  ASE_FILE_MAGIC,
  ASE_FRAME_MAGIC,
  readAseFile,
  SpriteFileError,
  writeAseFile
} from '@open-pencil/sprite'

/** Little-endian bytes, as the format spells its fields. */
function bytes(...fields: [size: 1 | 2 | 4, value: number][]): number[] {
  return fields.flatMap(([size, value]) =>
    Array.from({ length: size }, (_, index) => (value >>> (index * 8)) & 0xff)
  )
}

function text(value: string): number[] {
  const encoded = [...new TextEncoder().encode(value)]
  return [...bytes([2, encoded.length]), ...encoded]
}

function chunk(type: number, body: number[]): number[] {
  return [...bytes([4, body.length + 6], [2, type]), ...body]
}

interface Sprite {
  width?: number
  height?: number
  depth?: 8 | 16 | 32
  flags?: number
  speed?: number
  frames: { duration?: number; chunks: number[][] }[]
}

/** A file assembled field by field from the specification, not by the writer under test. */
function assemble({ width = 2, height = 2, depth = 32, flags = 1, speed = 100, frames }: Sprite) {
  const body = frames.flatMap(({ duration = 100, chunks }) => {
    const data = chunks.flat()
    return [
      ...bytes([4, data.length + 16], [2, ASE_FRAME_MAGIC], [2, chunks.length], [2, duration]),
      0,
      0,
      ...bytes([4, 0]),
      ...data
    ]
  })
  const header = [
    ...bytes([4, 128 + body.length], [2, ASE_FILE_MAGIC], [2, frames.length]),
    ...bytes([2, width], [2, height], [2, depth], [4, flags], [2, speed], [4, 0], [4, 0]),
    ...bytes([1, 0], [1, 0], [1, 0], [1, 0], [2, 0], [1, 1], [1, 1]),
    ...bytes([2, 0], [2, 0], [2, 16], [2, 16]),
    ...Array.from({ length: 84 }, () => 0)
  ]
  return new Uint8Array([...header, ...body])
}

function layerChunk(name: string, childLevel = 0, type = 0): number[] {
  return chunk(ASE_CHUNKS.layer, [
    ...bytes([2, 3], [2, type], [2, childLevel], [2, 0], [2, 0], [2, 0], [1, 255]),
    0,
    0,
    0,
    ...text(name)
  ])
}

function celHeader(layer: number, type: number, x = 0, y = 0): number[] {
  return [
    ...bytes([2, layer], [2, x & 0xffff], [2, y & 0xffff], [1, 255], [2, type], [2, 0]),
    0,
    0,
    0,
    0,
    0
  ]
}

function userDataChunk(value: string): number[] {
  return chunk(ASE_CHUNKS.userData, [...bytes([4, 1]), ...text(value)])
}

describe('readAseFile', () => {
  test('reads a raw cel and a compressed one, each where it was placed', () => {
    const red = [255, 0, 0, 255]
    const file = readAseFile(
      assemble({
        frames: [
          {
            chunks: [
              layerChunk('Raw'),
              layerChunk('Packed'),
              chunk(ASE_CHUNKS.cel, [...celHeader(0, 0, 1, -1), ...bytes([2, 1], [2, 1]), ...red]),
              chunk(ASE_CHUNKS.cel, [
                ...celHeader(1, 2),
                ...bytes([2, 2], [2, 1]),
                ...zlibSync(new Uint8Array([...red, ...red]))
              ])
            ]
          }
        ]
      })
    )
    expect(file.layers.map((layer) => layer.name)).toEqual(['Raw', 'Packed'])
    const [raw, packed] = file.frames[0]?.cels ?? []
    expect({ x: raw?.x, y: raw?.y, content: raw?.content }).toEqual({
      x: 1,
      y: -1,
      content: { type: 'image', image: { width: 1, height: 1, pixels: new Uint8Array(red) } }
    })
    expect(packed?.content).toEqual({
      type: 'image',
      image: { width: 2, height: 1, pixels: new Uint8Array([...red, ...red]) }
    })
  })

  test('takes a frame without its own duration from the header speed', () => {
    const file = readAseFile(assemble({ speed: 80, frames: [{ duration: 0, chunks: [] }] }))
    expect(file.frames[0]?.duration).toBe(80)
  })

  test('scales the 6-bit palette and lets the new palette win over the old one', () => {
    const sixBit = chunk(ASE_CHUNKS.oldPalette64, [...bytes([2, 1], [1, 0], [1, 1]), 63, 0, 32])
    expect(readAseFile(assemble({ frames: [{ chunks: [sixBit] }] })).palette).toEqual([
      { color: { r: 255, g: 0, b: 130, a: 255 }, name: null }
    ])
    const named = chunk(ASE_CHUNKS.palette, [
      ...bytes([4, 1], [4, 0], [4, 0], [4, 0], [4, 0]),
      ...bytes([2, 1], [1, 1], [1, 2], [1, 3], [1, 128]),
      ...text('Ink')
    ])
    const old = chunk(ASE_CHUNKS.oldPalette, [...bytes([2, 1], [1, 0], [1, 1]), 9, 9, 9])
    expect(readAseFile(assemble({ frames: [{ chunks: [named, old] }] })).palette).toEqual([
      { color: { r: 1, g: 2, b: 3, a: 128 }, name: 'Ink' }
    ])
  })

  test('pairs user data with the chunk read before it, and tags with theirs in order', () => {
    const palette = chunk(ASE_CHUNKS.oldPalette, [...bytes([2, 1], [1, 0], [1, 1]), 0, 0, 0])
    const tag = (name: string) => [
      ...bytes([2, 0], [2, 0], [1, 0], [2, 0]),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      ...text(name)
    ]
    const tags = chunk(ASE_CHUNKS.tags, [
      ...bytes([2, 2], [4, 0], [4, 0]),
      ...tag('idle'),
      ...tag('run')
    ])
    const file = readAseFile(
      assemble({
        frames: [
          {
            chunks: [
              palette,
              userDataChunk('sprite'),
              layerChunk('Body'),
              userDataChunk('layer'),
              tags,
              userDataChunk('idle'),
              userDataChunk('run')
            ]
          }
        ]
      })
    )
    expect(file.userData?.text).toBe('sprite')
    expect(file.layers[0]?.userData?.text).toBe('layer')
    expect(file.tags.map((each) => each.userData?.text)).toEqual(['idle', 'run'])
  })

  test('keeps chunks it does not read and writes them back in their frame', () => {
    const unknown = chunk(0x2099, [1, 2, 3])
    const file = readAseFile(assemble({ frames: [{ chunks: [] }, { chunks: [unknown] }] }))
    expect(file.frames[1]?.unknownChunks).toEqual([
      { type: 0x2099, data: new Uint8Array([1, 2, 3]) }
    ])
    expect(readAseFile(writeAseFile(file)).frames[1]?.unknownChunks).toEqual(
      file.frames[1]?.unknownChunks ?? []
    )
  })

  test('refuses a file it cannot read', () => {
    const refuses = (data: Uint8Array, message: RegExp) => {
      expect(() => readAseFile(data)).toThrow(SpriteFileError)
      expect(() => readAseFile(data)).toThrow(message)
    }
    refuses(new Uint8Array(10), /Not an Aseprite file/)
    const good = assemble({ frames: [{ chunks: [layerChunk('A')] }] })
    refuses(good.slice(0, -4), /past the end|Bad chunk/)
    refuses(
      assemble({
        frames: [{ chunks: [chunk(ASE_CHUNKS.cel, [...celHeader(3, 1), ...bytes([2, 0])])] }]
      }),
      /layer 3, which does not exist/
    )
    refuses(
      assemble({
        frames: [
          {
            chunks: [
              layerChunk('A'),
              chunk(ASE_CHUNKS.cel, [...celHeader(0, 2), ...bytes([2, 2], [2, 1]), 1, 2, 3])
            ]
          }
        ]
      }),
      /Corrupt compressed image/
    )
  })

  test('refuses a cel that claims more pixels than the reader unpacks, before allocating them', () => {
    const huge = chunk(ASE_CHUNKS.cel, [
      ...celHeader(0, 2),
      ...bytes([2, 0xffff], [2, 0xffff]),
      ...zlibSync(new Uint8Array(4))
    ])
    const data = assemble({ frames: [{ chunks: [layerChunk('A'), huge] }] })
    expect(() => readAseFile(data)).toThrow(/more pixels than the reader allows/)
  })
})
