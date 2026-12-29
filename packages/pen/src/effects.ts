import type { Effect, SceneNode } from '@open-pencil/scene-graph'
import { paintShows } from '@open-pencil/scene-graph/paints'

import { mapBlendMode } from './paints'
import type { PenEffect, PenNode } from './schema'
import { resolveBoolean, resolveColor, resolveNumber, type VarContext } from './variables'

const DEFAULT_SHADOW_COLOR = { r: 0, g: 0, b: 0, a: 0.25 }

/**
 * Whether a layer's drop shadow shows behind it. pen.dev clears a shadow only from under what the
 * layer paints, so a translucent fill never shows it, while the inside of a bare outline does. The
 * scene graph clears the layer's whole shape, so a layer that is only an outline keeps its shadow.
 */
function showsShadowBehind(node: SceneNode): boolean {
  return !node.fills.some(paintShows) && node.strokes.some(paintShows)
}

function convertEffect(effect: PenEffect, ctx: VarContext, node: SceneNode): Effect | null {
  const base = {
    visible: resolveBoolean(effect.enabled, ctx),
    color: { ...DEFAULT_SHADOW_COLOR },
    offset: { x: 0, y: 0 },
    spread: 0,
    blendMode: mapBlendMode(effect.blendMode) ?? 'NORMAL'
  } satisfies Partial<Effect>
  if (effect.type === 'blur' || effect.type === 'background_blur') {
    return {
      ...base,
      type: effect.type === 'blur' ? 'LAYER_BLUR' : 'BACKGROUND_BLUR',
      radius: resolveNumber(effect.radius, ctx)
    }
  }
  if (effect.type !== 'shadow') return null
  const shadow = {
    ...base,
    color: effect.color ? resolveColor(effect.color, ctx) : base.color,
    offset: {
      x: resolveNumber(effect.offset?.x, ctx),
      y: resolveNumber(effect.offset?.y, ctx)
    },
    radius: resolveNumber(effect.blur, ctx),
    spread: resolveNumber(effect.spread, ctx)
  }
  if (effect.shadowType === 'inner') return { ...shadow, type: 'INNER_SHADOW' }
  return { ...shadow, type: 'DROP_SHADOW', showShadowBehindNode: showsShadowBehind(node) }
}

/** The effects of a layer whose fills and strokes are read; shader effects are not drawn. */
export function convertEffects(
  effect: PenNode['effect'],
  ctx: VarContext,
  node: SceneNode
): Effect[] {
  if (!effect) return []
  const effects = Array.isArray(effect) ? effect : [effect]
  return effects.flatMap((item) => convertEffect(item, ctx, node) ?? [])
}
