import * as v from 'valibot'

import {
  PIXEL_LAYER_KINDS,
  SPRITE_COLOR_MODES,
  SPRITE_TAG_DIRECTIONS,
  type PixelCel,
  type PixelLayer,
  type SpriteColor,
  type SpriteData,
  type SpritePaletteEntry,
  type SpriteSource,
  type SpriteTag
} from './model'

/** The most frames and palette entries a sprite keeps, as `.aseprite` files can hold them. */
export const MAX_SPRITE_FRAMES = 0xffff
export const MAX_SPRITE_PALETTE = 0x10000
/** The widest and tallest canvas, as `.aseprite` files can hold them. */
export const MAX_SPRITE_SIZE = 0xffff

const count = (max: number) => v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(max))
const coordinateSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(-0x80000000),
  v.maxValue(0x7fffffff)
)
const channelSchema = count(255)
const imageHashSchema = v.pipe(v.string(), v.regex(/^[0-9a-f]{40}$/))

const colorSchema: v.GenericSchema<unknown, SpriteColor> = v.object({
  r: channelSchema,
  g: channelSchema,
  b: channelSchema,
  a: channelSchema
})

const sourceSchema: v.GenericSchema<unknown, SpriteSource> = v.record(v.string(), v.unknown())

const paletteEntrySchema: v.GenericSchema<unknown, SpritePaletteEntry> = v.object({
  color: colorSchema,
  name: v.optional(v.string())
})

const tagSchema: v.GenericSchema<unknown, SpriteTag> = v.pipe(
  v.object({
    name: v.string(),
    from: count(MAX_SPRITE_FRAMES),
    to: count(MAX_SPRITE_FRAMES),
    direction: v.picklist(SPRITE_TAG_DIRECTIONS),
    repeat: count(0xffff),
    color: v.optional(colorSchema)
  }),
  v.check((tag) => tag.from <= tag.to, 'A tag ends before it starts')
)

export const spriteDataSchema: v.GenericSchema<unknown, SpriteData> = v.pipe(
  v.object({
    width: v.pipe(count(MAX_SPRITE_SIZE), v.minValue(1)),
    height: v.pipe(count(MAX_SPRITE_SIZE), v.minValue(1)),
    frames: v.pipe(v.array(count(0xffff)), v.minLength(1), v.maxLength(MAX_SPRITE_FRAMES)),
    frame: count(MAX_SPRITE_FRAMES),
    colorMode: v.picklist(SPRITE_COLOR_MODES),
    transparentIndex: count(255),
    palette: v.pipe(v.array(paletteEntrySchema), v.maxLength(MAX_SPRITE_PALETTE)),
    tags: v.array(tagSchema),
    pixelRatio: v.object({ width: count(255), height: count(255) }),
    grid: v.object({
      x: coordinateSchema,
      y: coordinateSchema,
      width: count(0xffff),
      height: count(0xffff)
    }),
    source: v.optional(sourceSchema)
  }),
  v.check((sprite) => sprite.frame < sprite.frames.length, 'The shown frame does not exist')
)

const celSchema: v.GenericSchema<unknown, PixelCel> = v.pipe(
  v.object({
    frame: count(MAX_SPRITE_FRAMES),
    x: coordinateSchema,
    y: coordinateSchema,
    width: count(MAX_SPRITE_SIZE),
    height: count(MAX_SPRITE_SIZE),
    opacity: v.pipe(v.number(), v.minValue(0), v.maxValue(1)),
    image: v.optional(imageHashSchema),
    indices: v.optional(imageHashSchema),
    link: v.optional(count(MAX_SPRITE_FRAMES)),
    zIndex: v.optional(v.pipe(v.number(), v.integer())),
    source: v.optional(sourceSchema)
  }),
  v.check(
    (cel) => (cel.image === undefined) !== (cel.link === undefined),
    'A cel has either its own image or a link'
  )
)

export const pixelLayerSchema: v.GenericSchema<unknown, PixelLayer> = v.object({
  kind: v.picklist(PIXEL_LAYER_KINDS),
  cels: v.array(celSchema),
  source: v.optional(sourceSchema)
})
