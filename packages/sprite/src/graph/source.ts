import type {
  AseCelExtra,
  AseColorProfile,
  AseExternalFile,
  AseRGBA,
  AseSlice,
  AseTilemap,
  AseTileset,
  AseUserData
} from '#sprite/ase/model'
import { fromUint8Array, isValid, toUint8Array } from 'js-base64'
import * as v from 'valibot'

/**
 * What an `.aseprite` file holds that a sprite does not model, as JSON in the `source` of the
 * sprite, a layer, or a cel, so a file opened and saved keeps it. Bytes are Base64.
 */

const bytesSchema = v.pipe(
  v.string(),
  v.check((value) => isValid(value), 'Not Base64'),
  v.transform((value) => toUint8Array(value))
)
const intSchema = v.pipe(v.number(), v.integer())
const rgbaSchema = v.object({ r: intSchema, g: intSchema, b: intSchema, a: intSchema })

const userDataSchema = v.pipe(
  v.object({
    text: v.optional(v.string()),
    color: v.optional(rgbaSchema),
    properties: v.optional(bytesSchema)
  }),
  v.transform((json): AseUserData => ({
    text: json.text ?? null,
    color: json.color ?? null,
    properties: json.properties ?? null
  }))
)

type UserDataJSON = { text?: string; color?: AseRGBA; properties?: string }

/** User data as JSON, leaving out what it does not have. */
export function userDataJSON(userData: AseUserData): UserDataJSON {
  const json: UserDataJSON = {}
  if (userData.text !== null) json.text = userData.text
  if (userData.color !== null) json.color = userData.color
  if (userData.properties !== null) json.properties = fromUint8Array(userData.properties)
  return json
}

const sliceSchema = v.object({
  flags: intSchema,
  name: v.string(),
  keys: v.array(
    v.object({
      frame: intSchema,
      x: intSchema,
      y: intSchema,
      width: intSchema,
      height: intSchema,
      center: v.nullable(
        v.object({ x: intSchema, y: intSchema, width: intSchema, height: intSchema })
      ),
      pivot: v.nullable(v.object({ x: intSchema, y: intSchema }))
    })
  ),
  userData: v.nullable(userDataSchema)
})

const tilesetSchema = v.object({
  id: intSchema,
  flags: intSchema,
  tileCount: intSchema,
  tileWidth: intSchema,
  tileHeight: intSchema,
  baseIndex: intSchema,
  name: v.string(),
  external: v.nullable(v.object({ fileId: intSchema, tilesetId: intSchema })),
  pixels: v.nullable(bytesSchema),
  userData: v.nullable(userDataSchema),
  tileUserData: v.array(v.nullable(userDataSchema))
})

const colorProfileSchema = v.object({
  type: v.picklist(['none', 'srgb', 'icc']),
  flags: intSchema,
  gamma: intSchema,
  icc: v.nullable(bytesSchema)
})

const spriteSourceSchema = v.object({
  flags: intSchema,
  speed: intSchema,
  colorProfile: v.nullable(colorProfileSchema),
  externalFiles: v.array(v.object({ id: intSchema, type: intSchema, name: v.string() })),
  slices: v.array(sliceSchema),
  tilesets: v.array(tilesetSchema),
  userData: v.nullable(userDataSchema),
  tagUserData: v.array(v.nullable(userDataSchema)),
  unknownChunks: v.array(v.object({ frame: intSchema, type: intSchema, data: bytesSchema }))
})

/** The sprite's part of a file. */
export type AseSpriteSource = v.InferOutput<typeof spriteSourceSchema>

const layerSourceSchema = v.object({
  flags: intSchema,
  defaultWidth: intSchema,
  defaultHeight: intSchema,
  uuid: v.nullable(bytesSchema),
  userData: v.nullable(userDataSchema),
  tilesetIndex: v.nullable(intSchema),
  /** A blend mode a layer cannot draw, which it draws as Normal. */
  blendMode: v.nullable(v.picklist(['subtract', 'divide'])),
  /** A group's opacity in a file whose groups' opacity and blending do not count. */
  opacity: v.nullable(intSchema)
})

export type AseLayerSource = v.InferOutput<typeof layerSourceSchema>

const tilemapSchema = v.object({
  width: intSchema,
  height: intSchema,
  bitsPerTile: v.picklist([8, 16, 32]),
  tileIdMask: intSchema,
  xFlipMask: intSchema,
  yFlipMask: intSchema,
  diagonalFlipMask: intSchema,
  tiles: bytesSchema
})

const celSourceSchema = v.object({
  extra: v.nullable(
    v.object({ flags: intSchema, x: intSchema, y: intSchema, width: intSchema, height: intSchema })
  ),
  userData: v.nullable(userDataSchema),
  /** The tiles a tilemap cel's image was drawn from, while the image is unchanged. */
  tilemap: v.nullable(tilemapSchema)
})

export type AseCelSource = v.InferOutput<typeof celSourceSchema>

/** A source as stored, or null when it is missing or not one this reader wrote. */
function readSource<T>(schema: v.GenericSchema<unknown, T>, value: unknown): T | null {
  if (value === undefined) return null
  const parsed = v.safeParse(schema, value)
  return parsed.success ? parsed.output : null
}

export const readSpriteSource = (value: unknown) => readSource(spriteSourceSchema, value)
export const readLayerSource = (value: unknown) => readSource(layerSourceSchema, value)
export const readCelSource = (value: unknown) => readSource(celSourceSchema, value)

const base64 = (bytes: Uint8Array | null) => (bytes === null ? null : fromUint8Array(bytes))
const userDataOrNull = (userData: AseUserData | null) =>
  userData === null ? null : userDataJSON(userData)

function colorProfileJSON(profile: AseColorProfile | null) {
  return profile === null ? null : { ...profile, icc: base64(profile.icc) }
}

function sliceJSON(slice: AseSlice) {
  return { ...slice, userData: userDataOrNull(slice.userData) }
}

function tilesetJSON(tileset: AseTileset) {
  return {
    ...tileset,
    pixels: base64(tileset.pixels),
    userData: userDataOrNull(tileset.userData),
    tileUserData: tileset.tileUserData.map(userDataOrNull)
  }
}

export interface SpriteSourceParts {
  flags: number
  speed: number
  colorProfile: AseColorProfile | null
  externalFiles: AseExternalFile[]
  slices: AseSlice[]
  tilesets: AseTileset[]
  userData: AseUserData | null
  tagUserData: (AseUserData | null)[]
  unknownChunks: { frame: number; type: number; data: Uint8Array }[]
}

export function spriteSourceJSON(parts: SpriteSourceParts): Record<string, unknown> {
  return {
    flags: parts.flags,
    speed: parts.speed,
    colorProfile: colorProfileJSON(parts.colorProfile),
    externalFiles: parts.externalFiles,
    slices: parts.slices.map(sliceJSON),
    tilesets: parts.tilesets.map(tilesetJSON),
    userData: userDataOrNull(parts.userData),
    tagUserData: parts.tagUserData.map(userDataOrNull),
    unknownChunks: parts.unknownChunks.map((chunk) => ({
      ...chunk,
      data: fromUint8Array(chunk.data)
    }))
  }
}

export function layerSourceJSON(
  source: Omit<AseLayerSource, 'uuid' | 'userData'> & {
    uuid: Uint8Array | null
    userData: AseUserData | null
  }
): Record<string, unknown> {
  return { ...source, uuid: base64(source.uuid), userData: userDataOrNull(source.userData) }
}

export function celSourceJSON(source: {
  extra: AseCelExtra | null
  userData: AseUserData | null
  tilemap: AseTilemap | null
}): Record<string, unknown> | undefined {
  if (!source.extra && !source.userData && !source.tilemap) return undefined
  return {
    extra: source.extra,
    userData: userDataOrNull(source.userData),
    tilemap: source.tilemap
      ? { ...source.tilemap, tiles: fromUint8Array(source.tilemap.tiles) }
      : null
  }
}
