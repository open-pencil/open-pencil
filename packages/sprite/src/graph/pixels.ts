import {
  bytesPerPixel,
  type AseColorDepth,
  type AseImage,
  type AsePaletteEntry,
  type AseTilemap,
  type AseTileset
} from '#sprite/ase/model'

/** What turns indices into colors and back. */
export interface PaletteContext {
  palette: AsePaletteEntry[]
  /** Clear outside the background layer. */
  transparentIndex: number
}

/** Rec. 709 luma, as a grayscale sprite keeps an RGB color. */
function luma(r: number, g: number, b: number): number {
  return Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)
}

/**
 * A cel's pixels as RGBA. In an indexed sprite the transparent index is clear on every layer but
 * the background, which is opaque.
 */
export function celToRGBA(
  image: AseImage,
  depth: AseColorDepth,
  context: PaletteContext,
  background: boolean
): Uint8Array {
  if (depth === 32) return image.pixels.slice()
  const count = image.width * image.height
  const rgba = new Uint8Array(count * 4)
  for (let pixel = 0; pixel < count; pixel++) {
    const at = pixel * 4
    if (depth === 16) {
      const value = image.pixels[pixel * 2] ?? 0
      rgba[at] = value
      rgba[at + 1] = value
      rgba[at + 2] = value
      rgba[at + 3] = image.pixels[pixel * 2 + 1] ?? 0
      continue
    }
    const index = image.pixels[pixel] ?? 0
    if (index === context.transparentIndex && !background) continue
    const color = context.palette[index]?.color ?? { r: 0, g: 0, b: 0, a: 255 }
    rgba[at] = color.r
    rgba[at + 1] = color.g
    rgba[at + 2] = color.b
    rgba[at + 3] = color.a
  }
  return rgba
}

/** The palette index whose color is closest to an RGBA color, other than `skip`. */
function nearestIndex(
  r: number,
  g: number,
  b: number,
  a: number,
  context: PaletteContext,
  skip: number
): number {
  let best = 0
  let bestDistance = Number.POSITIVE_INFINITY
  context.palette.forEach(({ color }, index) => {
    if (index === skip) return
    const distance =
      (color.r - r) ** 2 + (color.g - g) ** 2 + (color.b - b) ** 2 + (color.a - a) ** 2
    if (distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

/**
 * RGBA pixels in the file's color depth: grayscale by luma, indexed by the palette color that
 * matches, or else the nearest; a clear pixel outside the background is the transparent index.
 */
export function rgbaToCel(
  rgba: Uint8Array,
  depth: AseColorDepth,
  context: PaletteContext,
  background: boolean
): Uint8Array {
  if (depth === 32) return rgba.slice()
  const count = rgba.byteLength / 4
  const out = new Uint8Array(count * bytesPerPixel(depth))
  const skip = background ? -1 : context.transparentIndex
  const exact = new Map<number, number>()
  context.palette.forEach(({ color }, index) => {
    const key = ((color.r << 24) | (color.g << 16) | (color.b << 8) | color.a) >>> 0
    if (index !== skip && !exact.has(key)) exact.set(key, index)
  })
  for (let pixel = 0; pixel < count; pixel++) {
    const r = rgba[pixel * 4] ?? 0
    const g = rgba[pixel * 4 + 1] ?? 0
    const b = rgba[pixel * 4 + 2] ?? 0
    const a = rgba[pixel * 4 + 3] ?? 0
    if (depth === 16) {
      out[pixel * 2] = r === g && g === b ? r : luma(r, g, b)
      out[pixel * 2 + 1] = a
      continue
    }
    if (a === 0 && !background) {
      out[pixel] = context.transparentIndex
      continue
    }
    const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0
    out[pixel] = exact.get(key) ?? nearestIndex(r, g, b, a, context, skip)
  }
  return out
}

function tileAt(tiles: Uint8Array, index: number, bits: 8 | 16 | 32): number {
  const view = new DataView(tiles.buffer, tiles.byteOffset, tiles.byteLength)
  if (bits === 8) return view.getUint8(index)
  if (bits === 16) return view.getUint16(index * 2, true)
  return view.getUint32(index * 4, true)
}

/** Where a tile goes in the cel, and how it is flipped. */
interface PlacedTile {
  id: number
  row: number
  column: number
  flipX: boolean
  flipY: boolean
  diagonal: boolean
}

/** Copies one tile's pixels into a cel `width` pixels across. A diagonal flip swaps its axes first. */
function drawTile(
  pixels: Uint8Array,
  width: number,
  tileset: AseTileset & { pixels: Uint8Array },
  pixelBytes: number,
  tile: PlacedTile
): void {
  const { tileWidth, tileHeight } = tileset
  for (let v = 0; v < tileHeight; v++) {
    for (let u = 0; u < tileWidth; u++) {
      let sx = tile.diagonal ? v : u
      let sy = tile.diagonal ? u : v
      if (tile.flipX) sx = tileWidth - 1 - sx
      if (tile.flipY) sy = tileHeight - 1 - sy
      if (sx >= tileWidth || sy >= tileHeight) continue
      const from = ((tile.id * tileHeight + sy) * tileWidth + sx) * pixelBytes
      const to = ((tile.row * tileHeight + v) * width + tile.column * tileWidth + u) * pixelBytes
      pixels.set(tileset.pixels.subarray(from, from + pixelBytes), to)
    }
  }
}

/** A tilemap cel drawn from its tileset's tiles, in the file's depth. */
export function renderTilemap(
  tilemap: AseTilemap,
  tileset: AseTileset | undefined,
  depth: AseColorDepth,
  transparentIndex: number
): AseImage {
  const width = tilemap.width * (tileset?.tileWidth ?? 0)
  const height = tilemap.height * (tileset?.tileHeight ?? 0)
  const pixelBytes = bytesPerPixel(depth)
  const pixels = new Uint8Array(width * height * pixelBytes)
  if (depth === 8) pixels.fill(transparentIndex)
  const source = tileset?.pixels
  if (!tileset || !source) return { width, height, pixels }
  const drawn = { ...tileset, pixels: source }
  const emptyIsZero = (tileset.flags & 4) !== 0
  for (let row = 0; row < tilemap.height; row++) {
    for (let column = 0; column < tilemap.width; column++) {
      const value = tileAt(tilemap.tiles, row * tilemap.width + column, tilemap.bitsPerTile)
      const id = (value & tilemap.tileIdMask) >>> 0
      const empty = emptyIsZero ? id === 0 : value >>> 0 === 0xffffffff
      if (empty || id >= tileset.tileCount) continue
      drawTile(pixels, width, drawn, pixelBytes, {
        id,
        row,
        column,
        flipX: (value & tilemap.xFlipMask) !== 0,
        flipY: (value & tilemap.yFlipMask) !== 0,
        diagonal: (value & tilemap.diagonalFlipMask) !== 0
      })
    }
  }
  return { width, height, pixels }
}
