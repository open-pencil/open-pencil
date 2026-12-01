import type { SceneGraph } from '../graph'
import type { Effect, Fill, SceneNode } from '../types'
import { motionAt } from './evaluate'
import { MOTION_FIELD_REST, motionTarget, type MotionField, type MotionTarget } from './fields'
import type { KeyframeValue } from './types'

/**
 * The move, turn and scale a layer has only while it animates: a move in its parent's
 * coordinates, then a turn in degrees and a scale about its own centre.
 */
export interface MotionTransform {
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
}

/** A layer as it is drawn at a moment: the fields its tracks change, and its motion transform. */
export interface AnimatedLayer {
  fields: Partial<SceneNode>
  transform: MotionTransform
}

const float = (value: KeyframeValue | undefined, fallback: number) =>
  value?.type === 'FLOAT' ? value.value : fallback

function motionTransform(values: ReadonlyMap<string, KeyframeValue>): MotionTransform {
  const field = (name: MotionField) => values.get(`motion/${name}`)
  const pair = (name: 'translation' | 'scale') => {
    const value = field(name)
    return value?.type === 'VECTOR' ? value.value : MOTION_FIELD_REST[name]
  }
  const translation = pair('translation')
  const scale = pair('scale')
  return {
    x: translation.x + float(field('translationX'), 0),
    y: translation.y + float(field('translationY'), 0),
    rotation: float(field('rotation'), 0),
    scaleX: scale.x * float(field('scaleX'), 1),
    scaleY: scale.y * float(field('scaleY'), 1)
  }
}

type PaintTarget = Extract<MotionTarget, { kind: 'paint' }>
type EffectTarget = Extract<MotionTarget, { kind: 'effect' }>

/** Sets a paint's animated field on a copy of the paints. */
function setPaintField(paints: Fill[], target: PaintTarget, value: KeyframeValue): void {
  const paint = paints.at(target.index)
  if (!paint) return
  if (target.field === 'color' && value.type === 'COLOR') paint.color = { ...value.value }
  if (target.field === 'opacity' && value.type === 'FLOAT') paint.opacity = value.value
}

/** Sets an effect's animated field on a copy of the effects; fields it does not draw are left. */
function setEffectField(effects: Effect[], target: EffectTarget, value: KeyframeValue): void {
  const effect = effects.at(target.index)
  if (!effect) return
  if (value.type === 'COLOR') {
    if (target.field === 'color') effect.color = { ...value.value }
    return
  }
  if (value.type !== 'FLOAT') return
  if (target.field === 'radius') effect.radius = value.value
  else if (target.field === 'spread') effect.spread = value.value
  else if (target.field === 'offsetX') effect.offset.x = value.value
  else if (target.field === 'offsetY') effect.offset.y = value.value
}

/** The fields `values` change on `node`: its own numbers, and copies of the paints and effects. */
function animatedFields(
  node: SceneNode,
  values: ReadonlyMap<string, KeyframeValue>
): Partial<SceneNode> {
  const fields: Partial<SceneNode> = {}
  for (const [address, value] of values) {
    const target = motionTarget(address)
    if (!target || target.kind === 'motion') continue
    if (target.kind === 'node') {
      if (value.type === 'FLOAT') Object.assign(fields, { [target.field]: value.value })
    } else if (target.kind === 'paint' && target.list === 'fills') {
      fields.fills ??= node.fills.map((paint) => ({ ...paint }))
      setPaintField(fields.fills, target, value)
    } else if (target.kind === 'paint') {
      fields.strokes ??= node.strokes.map((paint) => ({ ...paint }))
      setPaintField(fields.strokes, target, value)
    } else {
      fields.effects ??= node.effects.map((effect) => ({ ...effect, offset: { ...effect.offset } }))
      setEffectField(fields.effects, target, value)
    }
  }
  return fields
}

/** A layer as it is drawn with these animated values. */
export function animatedLayer(
  node: SceneNode,
  values: ReadonlyMap<string, KeyframeValue>
): AnimatedLayer {
  return { fields: animatedFields(node, values), transform: motionTransform(values) }
}

/** The animated layers under `rootId`, its own included, as they are drawn at `time`. */
export function animatedLayersAt(
  graph: SceneGraph,
  rootId: string,
  time: number
): Map<string, AnimatedLayer> {
  const layers = new Map<string, AnimatedLayer>()
  for (const [id, values] of motionAt(graph, rootId, time)) {
    const node = graph.getNode(id)
    if (node) layers.set(id, animatedLayer(node, values))
  }
  return layers
}
