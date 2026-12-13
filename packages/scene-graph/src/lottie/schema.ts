import * as v from 'valibot'

import { finiteNumberSchema } from '../primitives/schema'

const positiveSchema = v.pipe(finiteNumberSchema, v.gtValue(0))

/**
 * A paint that plays a Lottie animation. The paint itself is an image fill of the animation's
 * first frame (`paints/stills`), which `.fig` files and Figma show; this entry says which image
 * that is, which stored file plays in its place, and how it plays on its frame's timeline.
 */
export const lottiePaintSchema = v.pipe(
  v.object({
    /** The hash of the paint's image: the animation's first frame. */
    image: v.pipe(v.string(), v.nonEmpty()),
    /** The hash of the Lottie file, `.json` or `.lottie`, as the document stores it. */
    source: v.pipe(v.string(), v.nonEmpty()),
    /** The file's name, without its folder. */
    name: v.optional(v.string()),
    /** The animation's own size, in pixels. */
    width: positiveSchema,
    height: positiveSchema,
    /** Frames a second, and the frames it plays from and stops before. */
    frameRate: positiveSchema,
    inPoint: finiteNumberSchema,
    outPoint: finiteNumberSchema,
    /** Whether it starts over at its end; it does unless set false. */
    loop: v.optional(v.boolean()),
    /** How fast it plays, 1 as made; 1 unless set. */
    speed: v.optional(positiveSchema),
    /** When on its frame's timeline it starts, in seconds; 0 unless set. */
    start: v.optional(v.pipe(finiteNumberSchema, v.minValue(0)))
  }),
  v.check((paint) => paint.outPoint > paint.inPoint, 'A Lottie animation plays at least a frame')
)

export type LottiePaint = v.InferOutput<typeof lottiePaintSchema>
