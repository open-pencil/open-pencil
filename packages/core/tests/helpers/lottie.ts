import { LottieValidator } from '@lottie-animation-community/lottie-specs'
import schema from '@lottie-animation-community/lottie-specs/src/data/lottie.schema.json'
import { DotLottie } from '@lottiefiles/dotlottie-web'
import { Ajv2020 } from 'ajv/dist/2020'

import type { LottieAnimation } from '#core/io/formats/lottie'

/** How long the dotLottie player may take to load an animation before a test gives up. */
const PLAYER_LOAD_DEADLINE_MS = 10_000

const validator = new LottieValidator(Ajv2020, schema)

/** What the Lottie 1.0 schema finds wrong with an animation, as "path: message" lines. */
export function lottieSpecErrors(animation: LottieAnimation): string[] {
  return validator
    .validate(animation, false)
    .filter((error) => error.type === 'error')
    .map((error) => `${error.path}: ${error.message}`)
}

// The player's WebAssembly ships beside its module, which the package's exports do not name.
DotLottie.setWasmUrl(
  new URL('./dotlottie-player.wasm', import.meta.resolve('@lottiefiles/dotlottie-web')).href
)

/**
 * Unpremultiplied RGBA of an animation at each of `times` seconds, as the dotLottie player
 * (ThorVG) draws it into a buffer of the animation's size.
 */
export async function dotLottiePixels(
  animation: LottieAnimation,
  times: number[]
): Promise<Uint8Array[]> {
  const player = new DotLottie({
    canvas: { width: animation.w, height: animation.h },
    data: JSON.stringify(animation),
    autoplay: false,
    useFrameInterpolation: true
  })
  try {
    await new Promise<void>((resolve, reject) => {
      player.addEventListener('load', () => resolve())
      player.addEventListener('loadError', ({ error }) => reject(error))
      AbortSignal.timeout(PLAYER_LOAD_DEADLINE_MS).addEventListener('abort', () =>
        reject(new Error('The dotLottie player did not load the animation'))
      )
    })
    return times.map((time) => {
      player.setFrame(time * animation.fr)
      const buffer = player.buffer
      if (!buffer) throw new Error('The dotLottie player drew nothing')
      // The player draws into one buffer it reuses for every frame.
      return new Uint8Array(buffer)
    })
  } finally {
    player.destroy()
  }
}
