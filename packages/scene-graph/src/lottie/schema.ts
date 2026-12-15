import * as v from 'valibot'

/** What importing a Lottie animation can leave out, or keep only as it starts. */
export const LOTTIE_LEFT_OUT = [
  'mask',
  'matte',
  'effect',
  'text',
  'missing-image',
  'layer-kind',
  'time-remap',
  'shape-morph',
  'skew',
  'trim',
  'trim-offset',
  'gradient',
  'repeater',
  'merged-path',
  'rounded-corners',
  'offset-path',
  'zig-zag',
  'twist',
  'pucker-bloat'
] as const

export type LottieLeftOut = (typeof LOTTIE_LEFT_OUT)[number]

export const lottieSchema = v.object({
  /** The hash the file it was imported from is stored under, among the document's images. */
  source: v.string(),
  /** How that file is stored: Lottie JSON, or a dotLottie archive. */
  format: v.picklist(['json', 'lottie']),
  /** The animation's own frames a second, which a file written from its layers keeps. */
  frameRate: v.pipe(v.number(), v.finite(), v.gtValue(0)),
  /** A fingerprint of the layers and tracks as imported, to tell when they were edited. */
  fingerprint: v.string(),
  /** What the import left out, each once. */
  leftOut: v.optional(v.array(v.picklist(LOTTIE_LEFT_OUT))),
  /**
   * Made plain layers in an instance, where the component's frame is still the animation: kept,
   * so syncing the instance does not mark the copy again.
   */
  detached: v.optional(v.literal(true))
})

/** A Lottie animation a frame was imported from, and what came of it. */
export type Lottie = v.InferOutput<typeof lottieSchema>
