import type { Effect, SceneNode } from '@open-pencil/scene-graph'
import { blurSigma } from '@open-pencil/scene-graph/blur'

import type { LottieEffect } from './model'

/**
 * Lottie players draw a blur's blurriness and a shadow's softness as a Gaussian this many times
 * as wide, Skottie and lottie-web alike.
 */
const SIGMA_PER_BLURRINESS = 0.3

/** What a layer's effects become in Lottie, and the effects it cannot draw. */
export interface LottieEffects {
  effects: LottieEffect[]
  /** Effects left out, by what they are, and why. */
  left: { effect: Effect; reason: string }[]
}

/** Where a shadow falls, in degrees clockwise from straight up, as After Effects measures it. */
const directionOf = ({ x, y }: Effect['offset']) => (Math.atan2(x, -y) * 180) / Math.PI

/**
 * A drop shadow. Its direction is taken within half a turn of `hint`, the direction it falls at
 * rest, so a shadow that swings past straight up keeps turning instead of jumping a whole turn.
 */
function dropShadow(effect: Effect, hint: number): LottieEffect {
  const { r, g, b, a } = effect.color
  const { x, y } = effect.offset
  const turn = directionOf(effect.offset)
  const direction = turn + 360 * Math.round((hint - turn) / 360)
  return {
    ty: 25,
    nm: 'Drop Shadow',
    en: 1,
    ef: [
      { ty: 2, nm: 'Shadow Color', v: { a: 0, k: [r, g, b, 1] } },
      { ty: 0, nm: 'Opacity', v: { a: 0, k: a * 255 } },
      { ty: 1, nm: 'Direction', v: { a: 0, k: direction } },
      { ty: 0, nm: 'Distance', v: { a: 0, k: Math.hypot(x, y) } },
      { ty: 0, nm: 'Softness', v: { a: 0, k: blurSigma(effect.radius) / SIGMA_PER_BLURRINESS } },
      { ty: 4, nm: 'Shadow Only', v: { a: 0, k: 0 } }
    ]
  }
}

function gaussianBlur(effect: Effect): LottieEffect {
  return {
    ty: 29,
    nm: 'Gaussian Blur',
    en: 1,
    ef: [
      { ty: 0, nm: 'Blurriness', v: { a: 0, k: blurSigma(effect.radius) / SIGMA_PER_BLURRINESS } },
      { ty: 7, nm: 'Blur Dimensions', v: { a: 0, k: 1 } },
      { ty: 4, nm: 'Repeat Edge Pixels', v: { a: 0, k: 0 } }
    ]
  }
}

/**
 * A layer's effects as Lottie draws them: its first drop shadow, behind it, then its layer blur
 * over the layer and its shadow, as the canvas blurs both. Lottie draws each effect on what the
 * one before gave, so a second shadow would shadow the first: only the first is kept. A shadow
 * that spreads is drawn without its spread.
 */
export function lottieEffects(node: SceneNode, rest: SceneNode = node): LottieEffects {
  const effects: LottieEffect[] = []
  const left: LottieEffects['left'] = []
  let shadow: Effect | undefined
  let blur: Effect | undefined
  for (const effect of node.effects) {
    if (!effect.visible) continue
    if (effect.type === 'DROP_SHADOW' && !shadow) {
      shadow = effect
      if (effect.spread !== 0) left.push({ effect, reason: 'is drawn without its spread' })
    } else if (effect.type === 'DROP_SHADOW') {
      left.push({ effect, reason: 'past the first is left out' })
    } else if ((effect.type === 'LAYER_BLUR' || effect.type === 'FOREGROUND_BLUR') && !blur) {
      blur = effect
      if (effect.progressive) left.push({ effect, reason: 'is drawn as an even blur' })
    } else {
      left.push({ effect, reason: 'is not exported to Lottie yet and was left out' })
    }
  }
  if (shadow) {
    const atRest = rest.effects.find((effect) => effect.visible && effect.type === 'DROP_SHADOW')
    effects.push(dropShadow(shadow, directionOf((atRest ?? shadow).offset)))
  }
  if (blur) effects.push(gaussianBlur(blur))
  return { effects, left }
}
