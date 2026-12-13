import type { CanvasKit, ManagedSkottieAnimation } from '@open-pencil/canvaskit'

import type { LottieSource } from '#core/io/formats/lottie/source'

/** A Skottie player for an animation, or null: Skottie gives none for a file it cannot play. */
export function makeLottiePlayer(ck: CanvasKit, json: string): ManagedSkottieAnimation | null {
  return ck.MakeManagedAnimation(json)
}

/** The largest side a poster frame is drawn at, as placed images are scaled. */
const POSTER_MAX_DIMENSION = 4096

/**
 * A PNG of the frame `source` shows `frame` frames after its in point, at its own size or as
 * near as fits `POSTER_MAX_DIMENSION`: the still that stands for the animation where it does not
 * play, as in `.fig` files and on Figma's canvas. Null when Skottie cannot play it.
 */
export function drawLottiePoster(
  ck: CanvasKit,
  source: LottieSource,
  frame = 0
): Uint8Array | null {
  const scale = Math.min(1, POSTER_MAX_DIMENSION / Math.max(source.width, source.height))
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))
  const player = makeLottiePlayer(ck, source.json)
  if (!player) return null
  try {
    const surface = ck.MakeSurface(width, height)
    if (!surface) return null
    try {
      player.seekFrame(frame)
      player.render(surface.getCanvas(), ck.LTRBRect(0, 0, width, height))
      const image = surface.makeImageSnapshot()
      try {
        return image.encodeToBytes() ?? null
      } finally {
        image.delete()
      }
    } finally {
      surface.dispose()
    }
  } finally {
    player.delete()
  }
}
