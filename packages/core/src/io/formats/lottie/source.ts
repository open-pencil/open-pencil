import { strFromU8, unzipSync } from 'fflate'
import * as v from 'valibot'

import { imageDataURL } from '@open-pencil/scene-graph/images'
import { isRecord } from '@open-pencil/std/records'

/** A Lottie file read for playing: the animation as JSON, with its pictures in it, and its timing. */
export interface LottieSource {
  /** The animation, its pictures embedded as data URLs, as Skottie plays it. */
  json: string
  width: number
  height: number
  frameRate: number
  inPoint: number
  outPoint: number
}

const positiveSchema = v.pipe(v.number(), v.finite(), v.gtValue(0))

/** What a Lottie animation must say of itself to be played: its size, rate, span, and layers. */
const animationSchema = v.pipe(
  v.looseObject({
    w: positiveSchema,
    h: positiveSchema,
    fr: positiveSchema,
    ip: v.pipe(v.number(), v.finite()),
    op: v.pipe(v.number(), v.finite()),
    layers: v.array(v.unknown()),
    assets: v.optional(v.array(v.unknown()))
  }),
  v.check((animation) => animation.op > animation.ip, 'A Lottie animation plays at least a frame')
)

type Animation = v.InferOutput<typeof animationSchema>

/** The animations a dotLottie archive lists, version 1 or 2: the first is the one played. */
const manifestSchema = v.looseObject({
  animations: v.pipe(v.array(v.looseObject({ id: v.string() })), v.minLength(1))
})

/** The bytes of a zip archive, which a `.lottie` file is, begin with these. */
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]

const isZip = (bytes: Uint8Array) => ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte)

function parsed<T extends v.GenericSchema>(schema: T, text: string): v.InferOutput<T> | null {
  const result = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  return result.success ? result.output : null
}

/**
 * The animation a `.lottie` archive plays first, with each picture it keeps as a file in the
 * archive put back in as a data URL: version 2 keeps them in `i/`, version 1 in `images/`.
 */
function archiveAnimation(bytes: Uint8Array): Animation | null {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    return null
  }
  const file = (path: string): Uint8Array | undefined =>
    Object.hasOwn(files, path) ? files[path] : undefined
  const listing = file('manifest.json')
  const manifest = listing && parsed(manifestSchema, strFromU8(listing))
  const id = manifest?.animations[0].id
  const json = id && (file(`a/${id}.json`) ?? file(`animations/${id}.json`))
  const animation = json ? parsed(animationSchema, strFromU8(json)) : null
  if (!animation) return null
  const assets = (animation.assets ?? []).map((asset) => {
    if (!isRecord(asset) || typeof asset.p !== 'string' || asset.e === 1) return asset
    const picture = file(`i/${asset.p}`) ?? file(`images/${asset.p}`)
    return picture ? { ...asset, u: '', p: imageDataURL(picture), e: 1 } : asset
  })
  return { ...animation, assets }
}

/**
 * A Lottie file, `.json` or a `.lottie` archive, read for playing; null when it is neither or
 * plays nothing. A picture it names but does not hold is left for the player to go without.
 */
export function readLottieSource(bytes: Uint8Array): LottieSource | null {
  const animation = isZip(bytes)
    ? archiveAnimation(bytes)
    : parsed(animationSchema, new TextDecoder().decode(bytes))
  if (!animation) return null
  return {
    json: JSON.stringify(animation),
    width: animation.w,
    height: animation.h,
    frameRate: animation.fr,
    inPoint: animation.ip,
    outPoint: animation.op
  }
}
