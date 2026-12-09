/**
 * An `.ase`/`.aseprite` file as its chunks hold it, written from Aseprite's published format
 * specification (`docs/ase-file-specs.md` in the Aseprite repository). Pixels stay in the file's own
 * color depth; nothing here knows about a SceneGraph.
 */

import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'

export const ASE_FILE_MAGIC = 0xa5e0
export const ASE_FRAME_MAGIC = 0xf1fa
export const ASE_HEADER_SIZE = 128
export const ASE_FRAME_HEADER_SIZE = 16
export const ASE_CHUNK_HEADER_SIZE = 6

/** Chunk types this codec reads and writes; any other is kept as an `AseRawChunk`. */
export const ASE_CHUNKS = {
  oldPalette: 0x0004,
  oldPalette64: 0x0011,
  layer: 0x2004,
  cel: 0x2005,
  celExtra: 0x2006,
  colorProfile: 0x2007,
  externalFiles: 0x2008,
  tags: 0x2018,
  palette: 0x2019,
  userData: 0x2020,
  slice: 0x2022,
  tileset: 0x2023
} as const

/** Bits per pixel: 32 is RGBA, 16 grayscale (value, alpha), 8 an index into the palette. */
export type AseColorDepth = 8 | 16 | 32

/** A color as the file stores it, each channel 0–255. */
export interface AseRGBA {
  r: number
  g: number
  b: number
  a: number
}

export interface AseGrid {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Text, a color, and properties attached to the sprite, a layer, a cel, a tag, a slice, a tileset
 * or a tile. Properties are kept as the bytes after their size field, starting with the number of
 * property maps, since nothing reads them yet.
 */
export interface AseUserData {
  text: string | null
  color: AseRGBA | null
  properties: Uint8Array | null
}

export type AseLayerType = 'image' | 'group' | 'tilemap'

/** Layer chunk flags. */
export const ASE_LAYER_FLAGS = {
  visible: 1,
  editable: 2,
  lockMovement: 4,
  background: 8,
  preferLinkedCels: 16,
  collapsed: 32,
  reference: 64
} as const

/** Header flags. */
export const ASE_HEADER_FLAGS = {
  layerOpacity: 1,
  groupBlending: 2,
  layerUUIDs: 4
} as const

/** Blend modes in the order the format numbers them. */
export const ASE_BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
  'addition',
  'subtract',
  'divide'
] as const

export type AseBlendMode = (typeof ASE_BLEND_MODES)[number]

export interface AseLayer {
  flags: number
  type: AseLayerType
  /** Depth below the top level; a layer belongs to the last layer read one level up. */
  childLevel: number
  /** Stored but ignored by Aseprite; kept so a file writes back as it was. */
  defaultWidth: number
  defaultHeight: number
  blendMode: AseBlendMode
  opacity: number
  name: string
  tilesetIndex: number | null
  uuid: Uint8Array | null
  userData: AseUserData | null
}

/** Pixels in the file's color depth, row by row. */
export interface AseImage {
  width: number
  height: number
  pixels: Uint8Array
}

export interface AseTilemap {
  /** In tiles. */
  width: number
  height: number
  bitsPerTile: 8 | 16 | 32
  tileIdMask: number
  xFlipMask: number
  yFlipMask: number
  diagonalFlipMask: number
  /** Tiles row by row, little-endian, `bitsPerTile` each. */
  tiles: Uint8Array
}

export type AseCelContent =
  | { type: 'image'; image: AseImage }
  | { type: 'linked'; frame: number }
  | { type: 'tilemap'; tilemap: AseTilemap }

/** Cel extra chunk: precise bounds as 16.16 fixed-point values. */
export interface AseCelExtra {
  flags: number
  x: number
  y: number
  width: number
  height: number
}

export interface AseCel {
  layerIndex: number
  x: number
  y: number
  opacity: number
  zIndex: number
  content: AseCelContent
  extra: AseCelExtra | null
  userData: AseUserData | null
}

/** Chunks this codec does not read, written back as they were read in the same frame. */
export interface AseRawChunk {
  type: number
  data: Uint8Array
}

export interface AseFrame {
  /** Milliseconds. */
  duration: number
  cels: AseCel[]
  unknownChunks: AseRawChunk[]
}

export type AseTagDirection = 'forward' | 'reverse' | 'ping-pong' | 'ping-pong-reverse'

export const ASE_TAG_DIRECTIONS = [
  'forward',
  'reverse',
  'ping-pong',
  'ping-pong-reverse'
] as const satisfies readonly AseTagDirection[]

export interface AseTag {
  from: number
  to: number
  direction: AseTagDirection
  /** 0 plays forever in the editor and once on export. */
  repeat: number
  /** The color older files keep in the tag; newer files keep it in the tag's user data. */
  color: { r: number; g: number; b: number }
  name: string
  userData: AseUserData | null
}

export interface AsePaletteEntry {
  color: AseRGBA
  name: string | null
}

export interface AseColorProfile {
  type: 'none' | 'srgb' | 'icc'
  flags: number
  /** 16.16 fixed point. */
  gamma: number
  icc: Uint8Array | null
}

export interface AseExternalFile {
  id: number
  type: number
  name: string
}

export interface AseSliceKey {
  frame: number
  x: number
  y: number
  width: number
  height: number
  /** A 9-patch slice's middle, relative to the slice. */
  center: Rect | null
  /** Relative to the slice's origin. */
  pivot: Vector | null
}

export interface AseSlice {
  flags: number
  name: string
  keys: AseSliceKey[]
  userData: AseUserData | null
}

export interface AseTileset {
  id: number
  flags: number
  tileCount: number
  tileWidth: number
  tileHeight: number
  baseIndex: number
  name: string
  external: { fileId: number; tilesetId: number } | null
  /** Tiles stacked top to bottom, `tileWidth` by `tileHeight * tileCount`, in the file's depth. */
  pixels: Uint8Array | null
  userData: AseUserData | null
  tileUserData: (AseUserData | null)[]
}

export interface AseFile {
  width: number
  height: number
  colorDepth: AseColorDepth
  flags: number
  /** Deprecated frame speed; frames carry their own durations. */
  speed: number
  /** The index that is transparent in non-background layers of an indexed sprite. */
  transparentIndex: number
  pixelWidth: number
  pixelHeight: number
  grid: AseGrid
  layers: AseLayer[]
  frames: AseFrame[]
  tags: AseTag[]
  palette: AsePaletteEntry[]
  colorProfile: AseColorProfile | null
  externalFiles: AseExternalFile[]
  slices: AseSlice[]
  tilesets: AseTileset[]
  userData: AseUserData | null
}

const BYTES_PER_PIXEL = { 8: 1, 16: 2, 32: 4 } as const satisfies Record<AseColorDepth, 1 | 2 | 4>

/** Bytes one pixel takes at a color depth. */
export function bytesPerPixel(depth: AseColorDepth): 1 | 2 | 4 {
  return BYTES_PER_PIXEL[depth]
}
