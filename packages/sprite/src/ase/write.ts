import { SpriteFileError } from '#sprite/errors'
import { zlibSync } from 'fflate'

import { appendAll } from '@open-pencil/std/arrays'

import { ByteWriter } from './bytes'
import {
  ASE_BLEND_MODES,
  ASE_CHUNKS,
  ASE_FILE_MAGIC,
  ASE_FRAME_MAGIC,
  ASE_HEADER_FLAGS,
  ASE_TAG_DIRECTIONS,
  bytesPerPixel,
  type AseCel,
  type AseColorProfile,
  type AseExternalFile,
  type AseFile,
  type AseLayer,
  type AsePaletteEntry,
  type AseSlice,
  type AseTag,
  type AseTileset,
  type AseUserData
} from './model'

const LAYER_TYPE_CODES = { image: 0, group: 1, tilemap: 2 } as const
const COLOR_PROFILE_TYPE_CODES = { none: 0, srgb: 1, icc: 2 } as const
const CEL_TYPE_CODES = { linked: 1, image: 2, tilemap: 3 } as const
/** The old palette chunk holds at most this many colors, none translucent or named. */
const OLD_PALETTE_LIMIT = 256

/** Writes an `.aseprite` file. Throws `SpriteFileError` on values the format cannot hold. */
export function writeAseFile(file: AseFile): Uint8Array<ArrayBuffer> {
  checkWritable(file)
  const out = new ByteWriter()
  writeHeader(out, file)
  file.frames.forEach((frame, index) => {
    const chunks: Uint8Array[] = []
    if (index === 0) appendAll(chunks, spriteChunks(file))
    for (const cel of frame.cels) appendAll(chunks, celChunks(cel, file))
    if (index === 0) for (const slice of file.slices) appendAll(chunks, sliceChunks(slice))
    for (const raw of frame.unknownChunks)
      chunks.push(chunk(raw.type, (body) => body.bytes(raw.data)))
    writeFrame(out, frame.duration, chunks)
  })
  out.patchDword(0, out.length)
  return out.result()
}

function checkWritable(file: AseFile): void {
  if (file.frames.length === 0) throw new SpriteFileError('A sprite needs at least one frame')
  if (file.frames.length > 0xffff) throw new SpriteFileError('A sprite holds at most 65535 frames')
  if (file.width < 1 || file.height < 1 || file.width > 0xffff || file.height > 0xffff) {
    throw new SpriteFileError(`Unsupported sprite size: ${file.width}x${file.height}`)
  }
}

/** Layer UUIDs are written only when every layer has one, as the header flag covers them all. */
function headerFlags(file: AseFile): number {
  const uuids = file.layers.length > 0 && file.layers.every((layer) => layer.uuid !== null)
  const flags = file.flags | ASE_HEADER_FLAGS.layerOpacity
  return uuids ? flags | ASE_HEADER_FLAGS.layerUUIDs : flags & ~ASE_HEADER_FLAGS.layerUUIDs
}

function writeHeader(out: ByteWriter, file: AseFile): void {
  out.dword(0)
  out.word(ASE_FILE_MAGIC)
  out.word(file.frames.length)
  out.word(file.width)
  out.word(file.height)
  out.word(file.colorDepth)
  out.dword(headerFlags(file))
  out.word(file.speed)
  out.zeros(8)
  out.byte(file.transparentIndex)
  out.zeros(3)
  out.word(file.palette.length >= 0x10000 ? 0 : file.palette.length)
  out.byte(file.pixelWidth)
  out.byte(file.pixelHeight)
  out.short(file.grid.x)
  out.short(file.grid.y)
  out.word(file.grid.width)
  out.word(file.grid.height)
  out.zeros(84)
}

function writeFrame(out: ByteWriter, duration: number, chunks: Uint8Array[]): void {
  const start = out.length
  out.dword(0)
  out.word(ASE_FRAME_MAGIC)
  out.word(Math.min(chunks.length, 0xffff))
  out.word(duration)
  out.zeros(2)
  out.dword(chunks.length)
  for (const bytes of chunks) out.bytes(bytes)
  out.patchDword(start, out.length - start)
}

/** One chunk: its size and type, then the body `write` adds. */
function chunk(type: number, write: (body: ByteWriter) => void): Uint8Array {
  const body = new ByteWriter()
  body.dword(0)
  body.word(type)
  write(body)
  body.patchDword(0, body.length)
  return body.result()
}

/** The first frame's sprite-wide chunks, in the order Aseprite writes them. */
function spriteChunks(file: AseFile): Uint8Array[] {
  const chunks: Uint8Array[] = []
  if (file.colorProfile) chunks.push(colorProfileChunk(file.colorProfile))
  if (file.externalFiles.length > 0) chunks.push(externalFilesChunk(file.externalFiles))
  if (file.palette.length > 0) chunks.push(paletteChunk(file.palette))
  if (file.userData) chunks.push(userDataChunk(file.userData))
  for (const tileset of file.tilesets) appendAll(chunks, tilesetChunks(tileset, file))
  for (const layer of file.layers) {
    chunks.push(layerChunk(layer, headerFlags(file)))
    if (layer.userData) chunks.push(userDataChunk(layer.userData))
  }
  if (file.tags.length > 0) appendAll(chunks, tagChunks(file.tags))
  return chunks
}

function colorProfileChunk(profile: AseColorProfile): Uint8Array {
  return chunk(ASE_CHUNKS.colorProfile, (body) => {
    body.word(COLOR_PROFILE_TYPE_CODES[profile.type])
    body.word(profile.flags)
    body.long(profile.gamma)
    body.zeros(8)
    if (profile.type === 'icc') {
      const icc = profile.icc ?? new Uint8Array()
      body.dword(icc.byteLength)
      body.bytes(icc)
    }
  })
}

function externalFilesChunk(files: AseExternalFile[]): Uint8Array {
  return chunk(ASE_CHUNKS.externalFiles, (body) => {
    body.dword(files.length)
    body.zeros(8)
    for (const file of files) {
      body.dword(file.id)
      body.byte(file.type)
      body.zeros(7)
      body.string(file.name)
    }
  })
}

/**
 * The palette as Aseprite writes it: the old chunk when it can hold it, which every reader back to
 * Aseprite 1.0 understands, otherwise the new one with alpha and names.
 */
function paletteChunk(palette: AsePaletteEntry[]): Uint8Array {
  const fitsOld =
    palette.length <= OLD_PALETTE_LIMIT &&
    palette.every((entry) => entry.color.a === 255 && entry.name === null)
  if (fitsOld) {
    return chunk(ASE_CHUNKS.oldPalette, (body) => {
      body.word(1)
      body.byte(0)
      body.byte(palette.length === OLD_PALETTE_LIMIT ? 0 : palette.length)
      for (const { color } of palette) {
        body.byte(color.r)
        body.byte(color.g)
        body.byte(color.b)
      }
    })
  }
  return chunk(ASE_CHUNKS.palette, (body) => {
    body.dword(palette.length)
    body.dword(0)
    body.dword(palette.length - 1)
    body.zeros(8)
    for (const entry of palette) {
      body.word(entry.name === null ? 0 : 1)
      body.byte(entry.color.r)
      body.byte(entry.color.g)
      body.byte(entry.color.b)
      body.byte(entry.color.a)
      if (entry.name !== null) body.string(entry.name)
    }
  })
}

function userDataChunk(userData: AseUserData): Uint8Array {
  return chunk(ASE_CHUNKS.userData, (body) => {
    const flags =
      (userData.text !== null ? 1 : 0) |
      (userData.color !== null ? 2 : 0) |
      (userData.properties !== null ? 4 : 0)
    body.dword(flags)
    if (userData.text !== null) body.string(userData.text)
    if (userData.color !== null) {
      body.byte(userData.color.r)
      body.byte(userData.color.g)
      body.byte(userData.color.b)
      body.byte(userData.color.a)
    }
    if (userData.properties !== null) {
      body.dword(userData.properties.byteLength + 4)
      body.bytes(userData.properties)
    }
  })
}

const EMPTY_USER_DATA: AseUserData = { text: null, color: null, properties: null }

function tilesetChunks(tileset: AseTileset, file: AseFile): Uint8Array[] {
  const tilesetChunk = chunk(ASE_CHUNKS.tileset, (body) => {
    const flags = (tileset.flags & ~3) | (tileset.external ? 1 : 0) | (tileset.pixels ? 2 : 0)
    body.dword(tileset.id)
    body.dword(flags)
    body.dword(tileset.tileCount)
    body.word(tileset.tileWidth)
    body.word(tileset.tileHeight)
    body.short(tileset.baseIndex)
    body.zeros(14)
    body.string(tileset.name)
    if (tileset.external) {
      body.dword(tileset.external.fileId)
      body.dword(tileset.external.tilesetId)
    }
    if (tileset.pixels) {
      const expected =
        tileset.tileWidth * tileset.tileHeight * tileset.tileCount * bytesPerPixel(file.colorDepth)
      if (tileset.pixels.byteLength !== expected) {
        throw new SpriteFileError(`Tileset ${tileset.name} does not hold its tiles`)
      }
      const packed = zlibSync(tileset.pixels)
      body.dword(packed.byteLength)
      body.bytes(packed)
    }
  })
  const chunks = [tilesetChunk]
  // The tileset's own user data comes first, then one per tile up to the last that has any.
  const lastTile = tileset.tileUserData.findLastIndex((userData) => userData !== null)
  if (tileset.userData || lastTile !== -1) {
    chunks.push(userDataChunk(tileset.userData ?? EMPTY_USER_DATA))
    for (let index = 0; index <= lastTile; index++) {
      chunks.push(userDataChunk(tileset.tileUserData[index] ?? EMPTY_USER_DATA))
    }
  }
  return chunks
}

function layerChunk(layer: AseLayer, flags: number): Uint8Array {
  return chunk(ASE_CHUNKS.layer, (body) => {
    body.word(layer.flags)
    body.word(LAYER_TYPE_CODES[layer.type])
    body.word(layer.childLevel)
    body.word(layer.defaultWidth)
    body.word(layer.defaultHeight)
    body.word(ASE_BLEND_MODES.indexOf(layer.blendMode))
    body.byte(layer.opacity)
    body.zeros(3)
    body.string(layer.name)
    if (layer.type === 'tilemap') body.dword(layer.tilesetIndex ?? 0)
    if (flags & ASE_HEADER_FLAGS.layerUUIDs) body.bytes(layer.uuid ?? new Uint8Array(16))
  })
}

/** The tags chunk, then one user data chunk per tag when any tag has some, since they pair by order. */
function tagChunks(tags: AseTag[]): Uint8Array[] {
  const tagsChunk = chunk(ASE_CHUNKS.tags, (body) => {
    body.word(tags.length)
    body.zeros(8)
    for (const tag of tags) {
      body.word(tag.from)
      body.word(tag.to)
      body.byte(ASE_TAG_DIRECTIONS.indexOf(tag.direction))
      body.word(tag.repeat)
      body.zeros(6)
      body.byte(tag.color.r)
      body.byte(tag.color.g)
      body.byte(tag.color.b)
      body.zeros(1)
      body.string(tag.name)
    }
  })
  const lastTag = tags.findLastIndex((tag) => tag.userData !== null)
  const userData = tags
    .slice(0, lastTag + 1)
    .map((tag) => userDataChunk(tag.userData ?? EMPTY_USER_DATA))
  return [tagsChunk, ...userData]
}

function celChunks(cel: AseCel, file: AseFile): Uint8Array[] {
  const celChunk = chunk(ASE_CHUNKS.cel, (body) => {
    body.word(cel.layerIndex)
    body.short(cel.x)
    body.short(cel.y)
    body.byte(cel.opacity)
    const { content } = cel
    body.word(CEL_TYPE_CODES[content.type])
    body.short(cel.zIndex)
    body.zeros(5)
    switch (content.type) {
      case 'linked':
        body.word(content.frame)
        return
      case 'image': {
        const { image } = content
        if (
          image.pixels.byteLength !==
          image.width * image.height * bytesPerPixel(file.colorDepth)
        ) {
          throw new SpriteFileError('A cel image does not hold its pixels')
        }
        body.word(image.width)
        body.word(image.height)
        body.bytes(zlibSync(image.pixels))
        return
      }
      case 'tilemap': {
        const { tilemap } = content
        body.word(tilemap.width)
        body.word(tilemap.height)
        body.word(tilemap.bitsPerTile)
        body.dword(tilemap.tileIdMask)
        body.dword(tilemap.xFlipMask)
        body.dword(tilemap.yFlipMask)
        body.dword(tilemap.diagonalFlipMask)
        body.zeros(10)
        body.bytes(zlibSync(tilemap.tiles))
      }
    }
  })
  const chunks = [celChunk]
  if (cel.extra) {
    const { extra } = cel
    chunks.push(
      chunk(ASE_CHUNKS.celExtra, (body) => {
        body.dword(extra.flags)
        body.long(extra.x)
        body.long(extra.y)
        body.long(extra.width)
        body.long(extra.height)
        body.zeros(16)
      })
    )
  }
  if (cel.userData) chunks.push(userDataChunk(cel.userData))
  return chunks
}

function sliceChunks(slice: AseSlice): Uint8Array[] {
  const sliceChunk = chunk(ASE_CHUNKS.slice, (body) => {
    const flags =
      (slice.keys.some((key) => key.center) ? 1 : 0) | (slice.keys.some((key) => key.pivot) ? 2 : 0)
    body.dword(slice.keys.length)
    body.dword((slice.flags & ~3) | flags)
    body.zeros(4)
    body.string(slice.name)
    for (const key of slice.keys) {
      body.dword(key.frame)
      body.long(key.x)
      body.long(key.y)
      body.dword(key.width)
      body.dword(key.height)
      if (flags & 1) {
        const center = key.center ?? { x: 0, y: 0, width: key.width, height: key.height }
        body.long(center.x)
        body.long(center.y)
        body.dword(center.width)
        body.dword(center.height)
      }
      if (flags & 2) {
        const pivot = key.pivot ?? { x: 0, y: 0 }
        body.long(pivot.x)
        body.long(pivot.y)
      }
    }
  })
  return slice.userData ? [sliceChunk, userDataChunk(slice.userData)] : [sliceChunk]
}
