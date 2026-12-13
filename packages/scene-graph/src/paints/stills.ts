import { sha1 } from '@noble/hashes/legacy.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

import { randomHex } from '@open-pencil/std/random'

import { TRANSPARENT } from '../constants'
import { imagePaintHashes } from '../images'
import { readAllPluginData, withAllPluginData, type PluginDataField } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { Size } from '../primitives'
import type { Fill, SceneNode } from '../types'

/**
 * Paints OpenPencil draws itself, such as shaders and mesh gradients, kept as an image fill of
 * their still frame, so `.fig` files, the Figma clipboard, and every format that reads images
 * show them. What draws the frame is plugin data on the layer, one entry per paint, matched to
 * the paint by the frame's image hash. A paint whose image is replaced, as in Figma, then draws
 * as the image it holds.
 *
 * Frames are drawn and stored the same way for every renderer that draws one: the editor's
 * canvas and the tools that prebuild documents. Figma must be able to read them, which rules out
 * WebP.
 */
export interface StillPaint {
  /** The hash of the paint's image: the still frame. */
  image: string
}

/** Every entry a node keeps under `field`, whether or not a paint still shows it. */
export function readStillPaints<T extends StillPaint>(
  node: Pick<SceneNode, 'pluginData'>,
  field: PluginDataField<T>
): T[] {
  return readAllPluginData(node.pluginData, field)
}

/**
 * The entry under `field` that `paint` of `node` shows: an image paint whose image is that
 * entry's frame. Null for any other paint, including one whose image was replaced.
 */
export function stillPaintOf<T extends StillPaint>(
  node: Pick<SceneNode, 'pluginData'>,
  paint: Fill,
  field: PluginDataField<T>
): T | null {
  if (paint.type !== 'IMAGE' || !paint.imageHash) return null
  return readStillPaints(node, field).find((entry) => entry.image === paint.imageHash) ?? null
}

/**
 * The node's plugin data with `field`'s entries set by their image, keeping only entries a fill
 * or stroke of `paints`, or another of the layer's `images`, such as a Shader effect's, still
 * shows, so removing or replacing a paint leaves no entry behind.
 */
export function withStillPaints<T extends StillPaint>(
  node: Pick<SceneNode, 'pluginData'>,
  paints: readonly Fill[],
  field: PluginDataField<T>,
  entries: readonly T[] = [],
  images: readonly string[] = []
): SceneNode['pluginData'] {
  const shown = new Set([...imagePaintHashes(paints), ...images])
  const byImage = new Map(readStillPaints(node, field).map((entry) => [entry.image, entry]))
  for (const entry of entries) byImage.set(entry.image, entry)
  return withAllPluginData(
    node.pluginData,
    field,
    [...byImage.values()].filter((entry) => shown.has(entry.image))
  )
}

/**
 * A new image paint for a still frame not yet drawn. Its image is unique to this paint, so no
 * other paint's entry claims it until the frame is drawn.
 */
export function createStillPaint(): { paint: Fill; image: string } {
  const image = randomHex(20)
  return { paint: stillFramePaint(image), image }
}

/** An image paint filling the layer's box with the still frame stored as `image`. */
export function stillFramePaint(image: string): Fill {
  return {
    type: 'IMAGE',
    color: TRANSPARENT,
    opacity: 1,
    visible: true,
    imageHash: image,
    imageScaleMode: 'FILL'
  }
}

/** A short key that tells one drawn value from another, which a drawn frame records. */
export function stillContentKey(value: unknown): string {
  return bytesToHex(sha1(utf8ToBytes(JSON.stringify(value))))
}

/** The layer size and content key a frame was drawn for. */
export interface StillFrame {
  width: number
  height: number
  key: string
}

/**
 * Whether a frame was drawn for the content `key` names at the layer's size now, so undoing a
 * change after reopening the document does not keep a frame of the newer content.
 */
export function isStillFrameCurrent(
  frame: StillFrame | undefined,
  key: string,
  size: Size
): boolean {
  return (
    frame?.key === key &&
    Math.round(frame.width) === Math.round(size.width) &&
    Math.round(frame.height) === Math.round(size.height)
  )
}

/** Renames the image a stored entry of `field` names, or says it names none. */
function stillPaintRenamer<T extends StillPaint>(field: PluginDataField<T>) {
  return {
    key: field.key,
    rename(value: string, rename: (image: string) => string | null): string | null {
      const paint = field.decode(value)
      const renamed = paint ? rename(paint.image) : null
      return paint && renamed && renamed !== paint.image
        ? field.encode({ ...paint, image: renamed })
        : null
    }
  }
}

/**
 * The plugin-data fields whose entries name a paint's still frame: shaders, meshes, and Lottie
 * animations, whose files are stored under their own hash and so keep their name.
 */
const STILL_PAINT_RENAMERS = [
  stillPaintRenamer(OPEN_PENCIL_PLUGIN_DATA.shader),
  stillPaintRenamer(OPEN_PENCIL_PLUGIN_DATA.mesh),
  stillPaintRenamer(OPEN_PENCIL_PLUGIN_DATA.lottie)
]

/**
 * The stored value of OpenPencil plugin-data entry `key` with the still frame it names renamed by
 * `rename`, so the paint is found under its image's new name; null when the entry names no still
 * frame or its name stays.
 */
export function renameStillPaintImage(
  key: string,
  value: string,
  rename: (image: string) => string | null
): string | null {
  return STILL_PAINT_RENAMERS.find((renamer) => renamer.key === key)?.rename(value, rename) ?? null
}

/** Frames are drawn at twice the layer's size, for sharp high-density displays. */
const FRAME_SCALE = 2
/** The longest side a frame is drawn at, however large the layer. */
const MAX_FRAME_EDGE = 2048
/** JPEG quality for opaque frames: no visible difference from PNG at a fraction of the size. */
const JPEG_QUALITY = 0.9

/** The pixels a frame for a layer of `size` is drawn at. */
export function stillFramePixels(size: Size): Size {
  const scale = Math.min(FRAME_SCALE, MAX_FRAME_EDGE / Math.max(size.width, size.height, 1))
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale))
  }
}

export interface StillFrameEncoding {
  type: 'image/jpeg' | 'image/png'
  /** For `canvas.toBlob` and `toDataURL`; PNG takes none. */
  quality?: number
}

/**
 * The encoding a frame with these RGBA pixels is stored in: JPEG when every pixel is opaque, which
 * is about 25 times smaller than PNG for a shader, and PNG when any pixel lets the layer behind
 * show through, which JPEG cannot keep.
 */
export function stillFrameEncoding(rgba: ArrayLike<number>): StillFrameEncoding {
  for (let alpha = 3; alpha < rgba.length; alpha += 4) {
    if (rgba[alpha] !== 255) return { type: 'image/png' }
  }
  return { type: 'image/jpeg', quality: JPEG_QUALITY }
}
