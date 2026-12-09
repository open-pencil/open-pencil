import { SpriteFileError } from '#sprite/errors'
import { unzlibSync } from 'fflate'

import { appendAll } from '@open-pencil/std/arrays'

import { ByteReader } from './bytes'
import {
  ASE_BLEND_MODES,
  ASE_CHUNK_HEADER_SIZE,
  ASE_CHUNKS,
  ASE_FILE_MAGIC,
  ASE_FRAME_MAGIC,
  ASE_HEADER_FLAGS,
  ASE_HEADER_SIZE,
  ASE_TAG_DIRECTIONS,
  bytesPerPixel,
  type AseCel,
  type AseCelContent,
  type AseColorDepth,
  type AseColorProfile,
  type AseExternalFile,
  type AseFile,
  type AseFrame,
  type AseLayer,
  type AseLayerType,
  type AsePaletteEntry,
  type AseSlice,
  type AseSliceKey,
  type AseTag,
  type AseTileset,
  type AseUserData
} from './model'

/** The most pixel bytes one file may unpack, so a small file cannot claim gigabytes of cels. */
export const MAX_ASE_UNPACKED_BYTES = 512 * 1024 * 1024

/** The most entries a palette may declare; Aseprite's own palettes stop at 256. */
const MAX_PALETTE_SIZE = 65_536

const LAYER_TYPES: readonly AseLayerType[] = ['image', 'group', 'tilemap']
const COLOR_PROFILE_TYPES = ['none', 'srgb', 'icc'] as const

/** What a user data chunk describes: the chunk read last before it, as the format pairs them. */
type UserDataTarget =
  | { kind: 'sprite' }
  | { kind: 'layer'; layer: AseLayer }
  | { kind: 'cel'; cel: AseCel }
  | { kind: 'tags'; tags: AseTag[]; next: number }
  | { kind: 'slice'; slice: AseSlice }
  | { kind: 'tileset'; tileset: AseTileset; next: number }
  | { kind: 'none' }

interface ReadState {
  file: AseFile
  depth: AseColorDepth
  unpacked: number
  newPalette: boolean
  target: UserDataTarget
}

/** Reads an `.ase`/`.aseprite` file. Throws `SpriteFileError` on a file it cannot read. */
export function readAseFile(bytes: Uint8Array): AseFile {
  const reader = new ByteReader(bytes)
  if (bytes.byteLength < ASE_HEADER_SIZE) throw new SpriteFileError('Not an Aseprite file')
  reader.dword()
  if (reader.word() !== ASE_FILE_MAGIC) throw new SpriteFileError('Not an Aseprite file')
  const frameCount = reader.word()
  const width = reader.word()
  const height = reader.word()
  const depth = reader.word()
  if (depth !== 8 && depth !== 16 && depth !== 32) {
    throw new SpriteFileError(`Unsupported color depth: ${depth}`)
  }
  const flags = reader.dword()
  const speed = reader.word()
  reader.skip(8)
  const transparentIndex = reader.byte()
  // The palette chunk gives the number of colors, which the header repeats.
  reader.skip(5)
  const pixelWidth = reader.byte()
  const pixelHeight = reader.byte()
  const grid = { x: reader.short(), y: reader.short(), width: reader.word(), height: reader.word() }
  reader.skip(84)

  const state: ReadState = {
    file: {
      width,
      height,
      colorDepth: depth,
      flags,
      speed,
      transparentIndex,
      pixelWidth,
      pixelHeight,
      grid,
      layers: [],
      frames: [],
      tags: [],
      palette: [],
      colorProfile: null,
      externalFiles: [],
      slices: [],
      tilesets: [],
      userData: null
    },
    depth,
    unpacked: 0,
    newPalette: false,
    target: { kind: 'none' }
  }
  for (let index = 0; index < frameCount; index++) {
    state.file.frames.push(readFrame(reader, state))
  }
  checkCels(state.file)
  return state.file
}

function readFrame(reader: ByteReader, state: ReadState): AseFrame {
  const start = reader.offset
  const size = reader.dword()
  if (reader.word() !== ASE_FRAME_MAGIC) throw new SpriteFileError(`Bad frame at byte ${start}`)
  const oldCount = reader.word()
  const duration = reader.word()
  reader.skip(2)
  const newCount = reader.dword()
  const end = start + size
  if (end > reader.bytes.byteLength) throw new SpriteFileError(`Frame past the end at ${start}`)
  const frame: AseFrame = {
    // Files from before per-frame durations keep the speed in the header.
    duration: duration > 0 ? duration : state.file.speed,
    cels: [],
    unknownChunks: []
  }
  const chunkCount = newCount === 0 ? oldCount : newCount
  for (let index = 0; index < chunkCount && reader.offset < end; index++) {
    const chunkStart = reader.offset
    const chunkSize = reader.dword()
    const type = reader.word()
    if (chunkSize < ASE_CHUNK_HEADER_SIZE || chunkStart + chunkSize > end) {
      throw new SpriteFileError(`Bad chunk at byte ${chunkStart}`)
    }
    const body = new ByteReader(
      reader.bytes.subarray(chunkStart + ASE_CHUNK_HEADER_SIZE, chunkStart + chunkSize)
    )
    readChunk(type, body, frame, state)
    reader.offset = chunkStart + chunkSize
  }
  reader.offset = end
  return frame
}

function readChunk(type: number, body: ByteReader, frame: AseFrame, state: ReadState): void {
  const { file } = state
  switch (type) {
    case ASE_CHUNKS.layer: {
      const layer = readLayer(body, file.flags)
      file.layers.push(layer)
      state.target = { kind: 'layer', layer }
      return
    }
    case ASE_CHUNKS.cel: {
      const cel = readCel(body, state)
      frame.cels.push(cel)
      state.target = { kind: 'cel', cel }
      return
    }
    case ASE_CHUNKS.celExtra: {
      if (state.target.kind === 'cel') {
        state.target.cel.extra = {
          flags: body.dword(),
          x: body.long(),
          y: body.long(),
          width: body.long(),
          height: body.long()
        }
      }
      return
    }
    case ASE_CHUNKS.colorProfile:
      file.colorProfile = readColorProfile(body)
      return
    case ASE_CHUNKS.externalFiles:
      appendAll(file.externalFiles, readExternalFiles(body))
      return
    case ASE_CHUNKS.tags: {
      const tags = readTags(body)
      appendAll(file.tags, tags)
      state.target = { kind: 'tags', tags, next: 0 }
      return
    }
    case ASE_CHUNKS.palette:
      file.palette = readPalette(body, state.newPalette ? file.palette : [])
      state.newPalette = true
      state.target = { kind: 'sprite' }
      return
    case ASE_CHUNKS.oldPalette:
    case ASE_CHUNKS.oldPalette64:
      // A file with the new palette chunk keeps the old one only for old readers.
      if (!state.newPalette) file.palette = readOldPalette(body, type === ASE_CHUNKS.oldPalette64)
      state.target = { kind: 'sprite' }
      return
    case ASE_CHUNKS.userData: {
      const userData = readUserData(body)
      // An empty chunk only keeps the pairing by order, as before a later tag's or tile's own.
      const empty = !userData.text && !userData.color && !userData.properties
      attachUserData(state, empty ? null : userData)
      return
    }
    case ASE_CHUNKS.slice: {
      const slice = readSlice(body)
      file.slices.push(slice)
      state.target = { kind: 'slice', slice }
      return
    }
    case ASE_CHUNKS.tileset: {
      const tileset = readTileset(body, state)
      file.tilesets.push(tileset)
      state.target = { kind: 'tileset', tileset, next: -1 }
      return
    }
    default:
      frame.unknownChunks.push({ type, data: body.copy(body.remaining) })
  }
}

function attachUserData(state: ReadState, userData: AseUserData | null): void {
  const { target } = state
  switch (target.kind) {
    case 'layer':
      target.layer.userData = userData
      return
    case 'cel':
      target.cel.userData = userData
      return
    case 'slice':
      target.slice.userData = userData
      return
    case 'tags': {
      const tag = target.tags.at(target.next)
      if (tag) tag.userData = userData
      target.next++
      return
    }
    case 'tileset':
      if (target.next < 0) {
        target.tileset.userData = userData
      } else if (userData) {
        // Listed up to the last tile that has any, as the writer writes them.
        const tiles = target.tileset.tileUserData
        while (tiles.length < target.next) tiles.push(null)
        tiles[target.next] = userData
      }
      target.next++
      return
    case 'sprite':
    case 'none':
      state.file.userData = userData
  }
}

function readLayer(body: ByteReader, headerFlags: number): AseLayer {
  const flags = body.word()
  const typeCode = body.word()
  const type = LAYER_TYPES.at(typeCode)
  if (!type) throw new SpriteFileError(`Unknown layer type: ${typeCode}`)
  const childLevel = body.word()
  const defaultWidth = body.word()
  const defaultHeight = body.word()
  const blendMode = ASE_BLEND_MODES[body.word()] ?? 'normal'
  const opacity = body.byte()
  body.skip(3)
  const name = body.string()
  const tilesetIndex = type === 'tilemap' ? body.dword() : null
  const uuid = headerFlags & ASE_HEADER_FLAGS.layerUUIDs ? body.copy(16) : null
  return {
    flags,
    type,
    childLevel,
    defaultWidth,
    defaultHeight,
    blendMode,
    opacity,
    name,
    tilesetIndex,
    uuid,
    userData: null
  }
}

/** Counts `size` unpacked bytes against the file's budget. */
function charge(state: ReadState, size: number): void {
  state.unpacked += size
  if (state.unpacked > MAX_ASE_UNPACKED_BYTES) {
    throw new SpriteFileError('The file unpacks to more pixels than the reader allows')
  }
}

/** Unpacks zlib data into exactly `size` bytes, counting them against the file's budget. */
function inflate(data: Uint8Array, size: number, state: ReadState): Uint8Array {
  charge(state, size)
  let out: Uint8Array
  try {
    out = unzlibSync(data, { out: new Uint8Array(size) })
  } catch {
    throw new SpriteFileError('Corrupt compressed image')
  }
  if (out.byteLength !== size)
    throw new SpriteFileError('Compressed image is shorter than its size')
  return out
}

function readCel(body: ByteReader, state: ReadState): AseCel {
  const layerIndex = body.word()
  const x = body.short()
  const y = body.short()
  const opacity = body.byte()
  const celType = body.word()
  const zIndex = body.short()
  body.skip(5)
  return {
    layerIndex,
    x,
    y,
    opacity,
    zIndex,
    content: readCelContent(celType, body, state),
    extra: null,
    userData: null
  }
}

function readCelContent(celType: number, body: ByteReader, state: ReadState): AseCelContent {
  const pixelBytes = bytesPerPixel(state.depth)
  switch (celType) {
    case 0: {
      const width = body.word()
      const height = body.word()
      const size = width * height * pixelBytes
      charge(state, size)
      return { type: 'image', image: { width, height, pixels: body.copy(size) } }
    }
    case 1:
      return { type: 'linked', frame: body.word() }
    case 2: {
      const width = body.word()
      const height = body.word()
      const pixels = inflate(body.subarray(body.remaining), width * height * pixelBytes, state)
      return { type: 'image', image: { width, height, pixels } }
    }
    case 3: {
      const width = body.word()
      const height = body.word()
      const bitsPerTile = body.word()
      if (bitsPerTile !== 8 && bitsPerTile !== 16 && bitsPerTile !== 32) {
        throw new SpriteFileError(`Unsupported tile size: ${bitsPerTile} bits`)
      }
      const tileIdMask = body.dword()
      const xFlipMask = body.dword()
      const yFlipMask = body.dword()
      const diagonalFlipMask = body.dword()
      body.skip(10)
      const tiles = inflate(
        body.subarray(body.remaining),
        (width * height * bitsPerTile) / 8,
        state
      )
      return {
        type: 'tilemap',
        tilemap: {
          width,
          height,
          bitsPerTile,
          tileIdMask,
          xFlipMask,
          yFlipMask,
          diagonalFlipMask,
          tiles
        }
      }
    }
    default:
      throw new SpriteFileError(`Unknown cel type: ${celType}`)
  }
}

function readColorProfile(body: ByteReader): AseColorProfile {
  const typeCode = body.word()
  const type = COLOR_PROFILE_TYPES.at(typeCode)
  if (!type) throw new SpriteFileError(`Unknown color profile type: ${typeCode}`)
  const flags = body.word()
  const gamma = body.long()
  body.skip(8)
  const icc = type === 'icc' ? body.copy(body.dword()) : null
  return { type, flags, gamma, icc }
}

function readExternalFiles(body: ByteReader): AseExternalFile[] {
  const count = body.dword()
  body.skip(8)
  const files: AseExternalFile[] = []
  for (let index = 0; index < count; index++) {
    const id = body.dword()
    const type = body.byte()
    body.skip(7)
    files.push({ id, type, name: body.string() })
  }
  return files
}

function readTags(body: ByteReader): AseTag[] {
  const count = body.word()
  body.skip(8)
  const tags: AseTag[] = []
  for (let index = 0; index < count; index++) {
    const from = body.word()
    const to = body.word()
    const direction = ASE_TAG_DIRECTIONS[body.byte()] ?? 'forward'
    const repeat = body.word()
    body.skip(6)
    const color = { r: body.byte(), g: body.byte(), b: body.byte() }
    body.skip(1)
    tags.push({ from, to, direction, repeat, color, name: body.string(), userData: null })
  }
  return tags
}

function readPalette(body: ByteReader, previous: AsePaletteEntry[]): AsePaletteEntry[] {
  const size = body.dword()
  const first = body.dword()
  const last = body.dword()
  body.skip(8)
  if (size > MAX_PALETTE_SIZE || last < first || last >= size) {
    throw new SpriteFileError('Bad palette chunk')
  }
  const palette = Array.from(
    { length: size },
    (_, index): AsePaletteEntry =>
      previous[index] ?? { color: { r: 0, g: 0, b: 0, a: 255 }, name: null }
  )
  for (let index = first; index <= last; index++) {
    const flags = body.word()
    const color = { r: body.byte(), g: body.byte(), b: body.byte(), a: body.byte() }
    palette[index] = { color, name: flags & 1 ? body.string() : null }
  }
  return palette
}

/** The FLI color chunks, with 0–255 channels or, in the older one, 0–63. */
function readOldPalette(body: ByteReader, sixBit: boolean): AsePaletteEntry[] {
  const palette: AsePaletteEntry[] = []
  const channel = () => {
    const value = body.byte()
    return sixBit ? Math.round((value * 255) / 63) : value
  }
  let index = 0
  const packets = body.word()
  for (let packet = 0; packet < packets; packet++) {
    index += body.byte()
    const count = body.byte() || 256
    for (let color = 0; color < count; color++) {
      palette[index++] = { color: { r: channel(), g: channel(), b: channel(), a: 255 }, name: null }
    }
  }
  return Array.from(
    { length: palette.length },
    (_, at) => palette[at] ?? { color: { r: 0, g: 0, b: 0, a: 255 }, name: null }
  )
}

function readUserData(body: ByteReader): AseUserData {
  const flags = body.dword()
  const text = flags & 1 ? body.string() : null
  const color =
    flags & 2 ? { r: body.byte(), g: body.byte(), b: body.byte(), a: body.byte() } : null
  let properties: Uint8Array | null = null
  if (flags & 4) {
    const size = body.dword()
    if (size < 8) throw new SpriteFileError('Bad user data properties')
    properties = body.copy(size - 4)
  }
  return { text, color, properties }
}

function readSlice(body: ByteReader): AseSlice {
  const keyCount = body.dword()
  const flags = body.dword()
  body.skip(4)
  const name = body.string()
  const keys: AseSliceKey[] = []
  for (let index = 0; index < keyCount; index++) {
    const frame = body.dword()
    const x = body.long()
    const y = body.long()
    const width = body.dword()
    const height = body.dword()
    const center =
      flags & 1
        ? { x: body.long(), y: body.long(), width: body.dword(), height: body.dword() }
        : null
    const pivot = flags & 2 ? { x: body.long(), y: body.long() } : null
    keys.push({ frame, x, y, width, height, center, pivot })
  }
  return { flags, name, keys, userData: null }
}

function readTileset(body: ByteReader, state: ReadState): AseTileset {
  const id = body.dword()
  const flags = body.dword()
  const tileCount = body.dword()
  const tileWidth = body.word()
  const tileHeight = body.word()
  const baseIndex = body.short()
  body.skip(14)
  const name = body.string()
  const external = flags & 1 ? { fileId: body.dword(), tilesetId: body.dword() } : null
  let pixels: Uint8Array | null = null
  if (flags & 2) {
    const length = body.dword()
    const size = tileWidth * tileHeight * tileCount * bytesPerPixel(state.depth)
    pixels = inflate(body.subarray(length), size, state)
  }
  return {
    id,
    flags,
    tileCount,
    tileWidth,
    tileHeight,
    baseIndex,
    name,
    external,
    pixels,
    userData: null,
    tileUserData: []
  }
}

/** Every cel names a layer that exists and every link a frame that does. */
function checkCels(file: AseFile): void {
  for (const frame of file.frames) {
    for (const cel of frame.cels) {
      if (cel.layerIndex >= file.layers.length) {
        throw new SpriteFileError(`A cel names layer ${cel.layerIndex}, which does not exist`)
      }
      if (cel.content.type === 'linked' && cel.content.frame >= file.frames.length) {
        throw new SpriteFileError(`A cel links to frame ${cel.content.frame}, which does not exist`)
      }
    }
  }
}
