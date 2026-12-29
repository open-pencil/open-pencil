import { isEqual } from 'es-toolkit/predicate'

import type { Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  instanceLayerSource,
  recordInstanceOverride,
  refreshInstanceOverrideValues
} from '@open-pencil/scene-graph/instances'
import { paintShows } from '@open-pencil/scene-graph/paints'

import { mapBlendMode } from './paints'
import type { PenEffect, PenNode } from './schema'
import { resolveBoolean, resolveColor, resolveNumber, type VarContext } from './variables'

const DEFAULT_SHADOW_COLOR = { r: 0, g: 0, b: 0, a: 0.25 }

function convertEffect(effect: PenEffect, ctx: VarContext): Effect | null {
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
  return {
    ...base,
    type: effect.shadowType === 'inner' ? 'INNER_SHADOW' : 'DROP_SHADOW',
    color: effect.color ? resolveColor(effect.color, ctx) : base.color,
    offset: {
      x: resolveNumber(effect.offset?.x, ctx),
      y: resolveNumber(effect.offset?.y, ctx)
    },
    radius: resolveNumber(effect.blur, ctx),
    spread: resolveNumber(effect.spread, ctx)
  }
}

/** A node's effects; shader effects are not drawn. */
export function convertEffects(effect: PenNode['effect'], ctx: VarContext): Effect[] {
  if (!effect) return []
  const effects = Array.isArray(effect) ? effect : [effect]
  return effects.flatMap((item) => convertEffect(item, ctx) ?? [])
}

/** Whether a layer draws an outline with nothing filling it, itself or in a layer it holds. */
function drawsBareOutline(graph: SceneGraph, node: SceneNode): boolean {
  if (node.fills.some(paintShows)) return false
  if (node.strokes.some(paintShows)) return true
  return graph.getChildren(node.id).some((child) => child.visible && drawsBareOutline(graph, child))
}

/**
 * Settles whether each drop shadow shows behind its layer, once the layers have their children.
 * pen.dev clears a shadow only from under what the layer paints, so a translucent fill never shows
 * it, while the inside of a bare outline does. The scene graph clears the whole shape of what the
 * layer draws, so a layer drawing a bare outline keeps its shadow behind it.
 */
export function settleDropShadows(graph: SceneGraph): void {
  const shadowed = [...graph.getAllNodes()].filter((node) =>
    node.effects.some((effect) => effect.type === 'DROP_SHADOW')
  )
  for (const node of shadowed) {
    const showShadowBehindNode = drawsBareOutline(graph, node)
    const effects = node.effects.map((effect) =>
      effect.type === 'DROP_SHADOW' ? { ...effect, showShadowBehindNode } : effect
    )
    graph.updateNode(node.id, { effects })
  }
  for (const node of shadowed) {
    const source = instanceLayerSource(graph, node) ?? graph.getNode(node.componentId ?? '')
    if (!source) continue
    const same = isEqual(source.effects, node.effects)
    const record = same ? refreshInstanceOverrideValues : recordInstanceOverride
    record(graph, node.id, ['effects'])
  }
}
