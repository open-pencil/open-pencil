import { createStillPaint, readStillPaints, stillPaintOf, withStillPaints } from '../paints/stills'
import { isPluginDataEntry } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { Fill, SceneNode } from '../types'
import type { LottiePaint } from './schema'

/** Every Lottie animation a node's fills and strokes play, whether or not a paint still shows it. */
export function readLottiePaints(node: Pick<SceneNode, 'pluginData'>): LottiePaint[] {
  return readStillPaints(node, OPEN_PENCIL_PLUGIN_DATA.lottie)
}

/**
 * The animation a fill or stroke of `node` plays: an image paint whose image is an animation's
 * first frame. Null for any other paint, including one whose image was replaced.
 */
export function lottieOfPaint(
  node: Pick<SceneNode, 'pluginData'>,
  paint: Fill
): LottiePaint | null {
  return stillPaintOf(node, paint, OPEN_PENCIL_PLUGIN_DATA.lottie)
}

/**
 * The node's plugin data with `animations` set by their image, keeping only those a fill or
 * stroke of `paints` still shows.
 */
export function withLottiePaints(
  node: Pick<SceneNode, 'pluginData'>,
  paints: readonly Fill[],
  animations: readonly LottiePaint[] = []
): SceneNode['pluginData'] {
  return withStillPaints(node, paints, OPEN_PENCIL_PLUGIN_DATA.lottie, animations)
}

/** Whether a node keeps a Lottie animation, which then plays on its frame's timeline. */
export function hasLottiePaint(node: Pick<SceneNode, 'pluginData'>): boolean {
  return node.pluginData.some((entry) => isPluginDataEntry(entry, OPEN_PENCIL_PLUGIN_DATA.lottie))
}

/** The stored Lottie files a node's animations play, which travel with it like its images. */
export function lottieSources(node: Pick<SceneNode, 'pluginData'>): string[] {
  return readLottiePaints(node).map((paint) => paint.source)
}

/**
 * A new paint for an animation whose first frame is not drawn yet, and the entry it shows: the
 * frame's image is unique to the paint until it is drawn.
 */
export function createLottiePaint(animation: Omit<LottiePaint, 'image'>): {
  paint: Fill
  lottie: LottiePaint
} {
  const { paint, image } = createStillPaint()
  return { paint, lottie: { ...animation, image } }
}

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

/** How long an animation plays once, in seconds, at its own speed. */
export function lottieDuration(paint: LottiePaint): number {
  return (paint.outPoint - paint.inPoint) / paint.frameRate
}

/**
 * The frame of its own an animation shows at `time` seconds into its frame's timeline: its first
 * until it starts, then on at its speed, starting over at its end when it loops and holding its
 * last frame when it does not.
 */
export function lottieFrameAt(paint: LottiePaint, time: number): number {
  const played = Math.max(0, time - (paint.start ?? 0)) * (paint.speed ?? 1)
  const length = paint.outPoint - paint.inPoint
  const frames = played * paint.frameRate
  // The last frame drawn is the one before the out point, as players stop.
  const last = Math.max(0, length - 1)
  const into = paint.loop === false ? Math.min(frames, last) : frames % length
  return paint.inPoint + into
}
