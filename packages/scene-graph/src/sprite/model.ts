/**
 * A pixel-art sprite: a frame that holds its canvas, frames, tags and palette, and layers that
 * each hold one cel per frame. The frame shown is drawn by the layers' own fields, a layer as a
 * rectangle with its cel's image as a fill, so everything that draws, saves, or copies a layer
 * takes the sprite as it looks; the sprite's and layers' plugin data keep every frame.
 */

import type { Rect, Size } from '../primitives'

export const SPRITE_COLOR_MODES = ['RGBA', 'GRAYSCALE', 'INDEXED'] as const
export type SpriteColorMode = (typeof SPRITE_COLOR_MODES)[number]

export const SPRITE_TAG_DIRECTIONS = [
  'FORWARD',
  'REVERSE',
  'PING_PONG',
  'PING_PONG_REVERSE'
] as const
export type SpriteTagDirection = (typeof SPRITE_TAG_DIRECTIONS)[number]

/** A color as pixel files keep it, each channel 0–255. */
export interface SpriteColor {
  r: number
  g: number
  b: number
  a: number
}

export interface SpritePaletteEntry {
  color: SpriteColor
  name?: string
}

/** A named run of frames that plays as one animation. */
export interface SpriteTag {
  name: string
  from: number
  to: number
  direction: SpriteTagDirection
  /** How many times the run plays; 0 is forever. */
  repeat: number
  color?: SpriteColor
}

/**
 * What a format keeps that the sprite does not model, such as an `.aseprite` file's slices or
 * tilesets, so the file writes back as it was. Only the format that wrote it reads it.
 */
export type SpriteSource = Record<string, unknown>

/** The sprite, on the frame that draws its canvas. */
export interface SpriteData {
  /** The canvas in pixels; the frame may be drawn larger. */
  width: number
  height: number
  /** Each frame's duration in milliseconds. */
  frames: number[]
  /** The frame its layers show. */
  frame: number
  colorMode: SpriteColorMode
  /** The palette index that is transparent outside the background, in an indexed sprite. */
  transparentIndex: number
  palette: SpritePaletteEntry[]
  tags: SpriteTag[]
  /** A pixel's shape, `width` by `height`; 1 by 1 is square. */
  pixelRatio: Size
  grid: Rect
  source?: SpriteSource
}

export const PIXEL_LAYER_KINDS = ['IMAGE', 'TILEMAP', 'GROUP'] as const
export type PixelLayerKind = (typeof PIXEL_LAYER_KINDS)[number]

/**
 * A layer's pixels in one frame. `image` is a PNG in the document's images, `width` by `height`
 * pixels placed at `x`, `y` on the canvas; an indexed sprite also keeps the palette indices in
 * `indices`, a grayscale PNG of the same size. A linked cel draws the cel of the frame it links to.
 */
export interface PixelCel {
  frame: number
  x: number
  y: number
  width: number
  height: number
  /** 0–1, under the layer's own opacity. */
  opacity: number
  image?: string
  indices?: string
  link?: number
  /** Moves the cel this many layers up (or down) in its frame's order. */
  zIndex?: number
  source?: SpriteSource
}

/** A sprite's layer, on the layer that draws it: a rectangle, or a frame for a group. */
export interface PixelLayer {
  kind: PixelLayerKind
  /** By frame, at most one per frame; a frame without one is empty. */
  cels: PixelCel[]
  source?: SpriteSource
}
