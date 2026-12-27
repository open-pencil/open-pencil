import { sha1 } from '@noble/hashes/legacy.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { imageSize as readImageHeader } from 'image-size'
import { fromUint8Array, isValid, toUint8Array } from 'js-base64'

import MatrixMath, { type Mat3 } from './matrix'
import type { Matrix, Size } from './primitives'
import type { Fill, SceneNode } from './types'

/** Hashes already computed, by the bytes hashed: a save would otherwise hash every image again. */
const imageHashes = new WeakMap<Uint8Array, string>()

/**
 * The name an image's bytes are stored under: the hex SHA-1 of the bytes, as Figma names images,
 * so `.fig` files and the Figma clipboard can carry the name as it is. Documents saved before may
 * hold images under other names; anything that hands images to Figma still checks. Each array is
 * hashed once, as image bytes are never written into once read or stored.
 */
export function computeImageHash(data: Uint8Array): string {
  const known = imageHashes.get(data)
  if (known) return known
  const hash = bytesToHex(sha1(data))
  imageHashes.set(data, hash)
  return hash
}

export type ImageMimeType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/avif'

/** The image types documents store, by the name `image-size` gives each format. */
const IMAGE_MIME_TYPES: Partial<Record<string, ImageMimeType>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif'
}

/** The raster types a dropped or pasted file can be imported as an image fill from. */
export const IMPORTABLE_RASTER_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif'
])

/**
 * Whether a file may be a Lottie animation by its name: a `.lottie` archive, or JSON other than
 * the design token files the W3C format names `.tokens.json` and `.resolver.json`. JSON may be
 * anything, so its content decides.
 */
export function isLottieFileName(name: string): boolean {
  return (
    /\.lottie$/i.test(name) || (/\.json$/i.test(name) && !/\.(tokens|resolver)\.json$/i.test(name))
  )
}

/** Whether a file is an SVG image, which some systems report without a media type. */
export function isSVGFile(file: { name: string; type: string }): boolean {
  return (
    file.type === 'image/svg+xml' || (file.type === '' && file.name.toLowerCase().endsWith('.svg'))
  )
}

export interface ImageHeader extends Size {
  type: ImageMimeType
  /** A JPEG's Exif orientation, 1–8, when it names one; the size is as stored, before it. */
  orientation?: number
}

/**
 * The type and size of a PNG, JPEG, GIF, WebP, or AVIF, read from its header by `image-size`; null for
 * bytes it cannot read, for a size that is not positive, and for other formats.
 */
export function imageHeader(data: Uint8Array): ImageHeader | null {
  let header: ReturnType<typeof readImageHeader>
  try {
    header = readImageHeader(data)
  } catch {
    return null
  }
  const type = header.type === undefined ? undefined : IMAGE_MIME_TYPES[header.type]
  // `image-size` can read a negative AVIF size from a malformed header.
  if (!type || !(header.width > 0 && header.height > 0)) return null
  return { type, width: header.width, height: header.height, orientation: header.orientation }
}

/**
 * The media type of encoded image bytes, read from their header, for writing them out as a data
 * URL or file. Bytes it cannot read are reported as PNG, as image fills began.
 */
export function imageMimeType(data: Uint8Array): ImageMimeType {
  return imageHeader(data)?.type ?? 'image/png'
}

export interface DataURL {
  /** The media type in lowercase, without parameters; `text/plain` when the URL names none. */
  mimeType: string
  bytes: Uint8Array
}

/**
 * The media type and bytes a `data:` URL carries: a Base64 body decoded, and a percent-encoded
 * one unescaped as UTF-8 text, as SVG and other markup are written. Null for anything else: Base64
 * cut short in transit, and escapes that are not UTF-8, such as a binary image escaped byte by
 * byte, which a reader that must take any data URL, such as `.pen` loading, gets from `fetch`.
 */
export function parseDataURL(url: string): DataURL | null {
  const match = /^\s*data:([^,]*),(.*?)\s*$/is.exec(url)
  if (!match) return null
  const [, header = '', body = ''] = match
  const params = header.split(';').map((param) => param.trim())
  const base64 = params.length > 1 && params.at(-1)?.toLowerCase() === 'base64'
  const mimeType = params[0]?.toLowerCase() || 'text/plain'
  let text: string
  try {
    // A `%` that starts no escape is a literal percent sign, as in `width="100%"`.
    text = decodeURIComponent(body.replace(/%(?![\da-f]{2})/gi, '%25'))
  } catch {
    return null
  }
  if (!base64) return { mimeType, bytes: new TextEncoder().encode(text) }
  const compact = text.replace(/\s+/g, '')
  // Base64 one character past a whole group of four cannot be bytes: it was cut short.
  if (compact.replace(/={1,2}$/, '').length % 4 === 1 || !isValid(compact)) return null
  return { mimeType, bytes: toUint8Array(compact) }
}

/** Encoded image bytes as a Base64 data URL of the type their header names. */
export function imageDataURL(data: Uint8Array): string {
  return dataURL(data, imageMimeType(data))
}

/** A file's bytes as a Base64 data URL of `mimeType`, such as an animation a page loads. */
export function dataURL(data: Uint8Array, mimeType: string): string {
  return `data:${mimeType};base64,${fromUint8Array(data)}`
}

/** SVG markup as a percent-encoded data URL, as CSS `url()` and `<img src>` take one. */
export function svgDataURL(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** The first Exif orientation that turns an image a quarter; the ones before keep its sides. */
const FIRST_QUARTER_TURN_ORIENTATION = 5

/** Whether an image's Exif orientation turns it a quarter, so it shows with its sides swapped. */
export function isQuarterTurned(header: ImageHeader): boolean {
  return (header.orientation ?? 1) >= FIRST_QUARTER_TURN_ORIENTATION
}

/**
 * The size an image shows at, turned by its Exif orientation as the canvas and browsers turn it,
 * read from its header; null for bytes it cannot read.
 */
export function imageSize(data: Uint8Array): Size | null {
  const header = imageHeader(data)
  if (!header) return null
  const { width, height } = header
  return isQuarterTurned(header) ? { width: height, height: width } : { width, height }
}

/**
 * The crop that shows an image as Fill does: scaled to cover a `width` × `height` layer and
 * centred. Figma starts a crop from it, as the image-space window a crop's transform holds.
 */
export function coverImageTransform(
  width: number,
  height: number,
  imageWidth: number,
  imageHeight: number
): Matrix {
  const scale = Math.max(width / imageWidth, height / imageHeight)
  const m00 = width / scale / imageWidth
  const m11 = height / scale / imageHeight
  return { m00, m01: 0, m02: (1 - m00) / 2, m10: 0, m11, m12: (1 - m11) / 2 }
}

/**
 * Where a crop puts the whole image over its layer, both taken as unit squares; null when the
 * paint is not a crop, or its transform cannot be inverted.
 */
export function cropPlacement(fill: Fill): Mat3 | null {
  if (fill.imageScaleMode !== 'CROP' || !fill.imageTransform) return null
  return MatrixMath.invert(MatrixMath.fromAffine(fill.imageTransform))
}

/** How many times its own size a tiled image is drawn at. */
export function tileScale(fill: Fill): number {
  return fill.scale && fill.scale > 0 ? fill.scale : 1
}

/**
 * An image of `size` turned by its paint's `imageRotation`: the size of the box it then takes, and
 * where the image goes in that box. Fill, Fit and Tile place the box; a crop holds its own turn.
 */
export function turnedImage(fill: Fill, size: Size): Size & { placement: Mat3 } {
  const radians = ((fill.imageRotation ?? 0) * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  const width = size.width * cos + size.height * sin
  const height = size.width * sin + size.height * cos
  const placement = MatrixMath.multiply(
    MatrixMath.translated(width / 2, height / 2),
    MatrixMath.rotated(radians),
    MatrixMath.translated(-size.width / 2, -size.height / 2)
  )
  return { width, height, placement }
}

/**
 * The crop an image starts from, as in Figma: a Fill or Fit image stays where it is, and a tiled
 * one is framed as Fill frames it.
 */
export function cropImageTransform(
  fill: Fill,
  node: Pick<SceneNode, 'width' | 'height'>,
  imageWidth: number,
  imageHeight: number
): Matrix {
  const imageScaleMode = fill.imageScaleMode === 'FIT' ? 'FIT' : 'FILL'
  const placed = imageFillMatrix({ ...fill, imageScaleMode }, node, imageWidth, imageHeight)
  const inverse = MatrixMath.invert(
    MatrixMath.multiply(
      MatrixMath.scaled(1 / node.width, 1 / node.height),
      placed,
      MatrixMath.scaled(imageWidth, imageHeight)
    )
  )
  if (!inverse) return coverImageTransform(node.width, node.height, imageWidth, imageHeight)
  return MatrixMath.toAffine(inverse)
}

/**
 * Crop zoom and rotation as panel-facing metrics. Zoom is relative to the centred
 * Cover frame, of the picture on its side when it is turned so, and uses determinant area, while rotation is read from the physical
 * first source axis only when the two source axes remain orthogonal.
 */
export function imageTransformMetrics(
  transform: Matrix,
  layerWidth: number,
  layerHeight: number,
  imageWidth: number,
  imageHeight: number
): { zoom: number; rotation: number | null } | null {
  const values = [
    transform.m00,
    transform.m01,
    transform.m02,
    transform.m10,
    transform.m11,
    transform.m12,
    layerWidth,
    layerHeight,
    imageWidth,
    imageHeight
  ]
  if (
    !values.every(Number.isFinite) ||
    !(layerWidth > 0 && layerHeight > 0 && imageWidth > 0 && imageHeight > 0)
  )
    return null
  const zoom = imageTransformZoom(transform, layerWidth, layerHeight, imageWidth, imageHeight)
  if (zoom === null) return null
  const rotation = imageTransformRotation(transform, layerWidth, layerHeight)
  return rotation === undefined ? null : { zoom, rotation }
}

function imageTransformZoom(
  transform: Matrix,
  layerWidth: number,
  layerHeight: number,
  imageWidth: number,
  imageHeight: number
): number | null {
  const determinant = transform.m00 * transform.m11 - transform.m01 * transform.m10
  if (!Number.isFinite(determinant) || Math.abs(determinant) <= 1e-12) return null
  const inverse = MatrixMath.invert(MatrixMath.fromAffine(transform))
  if (!inverse) return null
  const onItsSide = Math.abs(inverse[3]) * layerHeight > Math.abs(inverse[0]) * layerWidth
  const cover = onItsSide
    ? coverImageTransform(layerWidth, layerHeight, imageHeight, imageWidth)
    : coverImageTransform(layerWidth, layerHeight, imageWidth, imageHeight)
  const coverValues = [cover.m00, cover.m01, cover.m02, cover.m10, cover.m11, cover.m12]
  if (!coverValues.every(Number.isFinite)) return null
  const coverDeterminant = cover.m00 * cover.m11 - cover.m01 * cover.m10
  if (!Number.isFinite(coverDeterminant) || Math.abs(coverDeterminant) <= 1e-12) return null
  const zoom = 100 * Math.sqrt(Math.abs(coverDeterminant) / Math.abs(determinant))
  return Number.isFinite(zoom) ? zoom : null
}

function imageTransformRotation(
  transform: Matrix,
  layerWidth: number,
  layerHeight: number
): number | null | undefined {
  const inverse = MatrixMath.invert(MatrixMath.fromAffine(transform))
  if (!inverse || !inverse.every(Number.isFinite)) return undefined
  const source = MatrixMath.multiply(MatrixMath.scaled(layerWidth, layerHeight), inverse)
  if (!source.every(Number.isFinite)) return undefined
  const first = { x: source[0], y: source[3] }
  const second = { x: source[1], y: source[4] }
  const firstLength = Math.hypot(first.x, first.y)
  const secondLength = Math.hypot(second.x, second.y)
  if (!(firstLength > 0 && secondLength > 0)) return undefined
  const dot = first.x * second.x + first.y * second.y
  const cosine = dot / (firstLength * secondLength)
  if (!Number.isFinite(cosine) || Math.abs(cosine) > 1e-10) {
    return null
  }

  const radians = Math.atan2(first.y, first.x)
  let degrees = (radians * 180) / Math.PI
  if (degrees > 180) degrees -= 360
  if (degrees <= -180) degrees += 360
  if (Math.abs(degrees) < 1e-9) degrees = 0
  const rounded = Math.round(degrees * 1e6) / 1e6
  return Math.abs(degrees - rounded) < 1e-9 ? rounded + 0 : degrees
}

/**
 * Maps `img`'s pixels onto `node` as `fill` places them. `size` is the image's own size when `img`
 * is a downscaled preview, so a tile keeps its size. A crop places the image by its transform;
 * Fill, Fit and Tile ignore it, as Figma does, and turn the image by `imageRotation` first.
 */
export function imageFillMatrix(
  fill: Fill,
  node: Pick<SceneNode, 'width' | 'height'>,
  imgW: number,
  imgH: number,
  size: Size = { width: imgW, height: imgH }
): Mat3 {
  const crop = cropPlacement(fill)
  if (crop)
    return MatrixMath.multiply(
      MatrixMath.scaled(node.width, node.height),
      crop,
      MatrixMath.scaled(1 / imgW, 1 / imgH)
    )

  const { width, height, placement } = turnedImage(fill, size)
  const turned = MatrixMath.multiply(
    placement,
    MatrixMath.scaled(size.width / imgW, size.height / imgH)
  )
  if (fill.imageScaleMode === 'TILE') {
    const scale = tileScale(fill)
    return MatrixMath.multiply(MatrixMath.scaled(scale, scale), turned)
  }
  const fit = fill.imageScaleMode === 'FIT'
  const scale = (fit ? Math.min : Math.max)(node.width / width, node.height / height)
  return MatrixMath.multiply(
    MatrixMath.translated((node.width - width * scale) / 2, (node.height - height * scale) / 2),
    MatrixMath.scaled(scale, scale),
    turned
  )
}

/** The image a paint draws: an IMAGE paint's own, or the poster frame of a VIDEO paint. */
export function drawnImageHash(paint: Pick<Fill, 'type' | 'imageHash'>): string | undefined {
  return paint.type === 'IMAGE' || paint.type === 'VIDEO' ? paint.imageHash : undefined
}

/** The images `paints` show, by their hashes: a VIDEO paint shows its poster frame. */
export function imagePaintHashes(paints: Iterable<Fill>): string[] {
  return [...paints].flatMap((paint) => drawnImageHash(paint) ?? [])
}

/**
 * Copies the images `hashes` name from `from` into `to`, each as bytes of its own. An image is
 * named by its content, so one `to` already holds stays.
 */
export function copyImages(
  from: ReadonlyMap<string, Uint8Array>,
  to: Map<string, Uint8Array>,
  hashes: Iterable<string>
): void {
  for (const hash of hashes) {
    const bytes = from.get(hash)
    if (bytes && !to.has(hash)) to.set(hash, new Uint8Array(bytes))
  }
}
