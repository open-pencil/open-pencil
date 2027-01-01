import { copyEffects, copyFills, copyStrokes } from '../copy'
import type { SceneGraph } from '../graph'
import type { Effect, Fill, SceneNode } from '../types'
import { setEffectFieldValue } from './effects'
import { layerMotionAt, motionLayerIds } from './evaluate'
import { MOTION_FIELD_REST, motionTarget, type MotionField, type MotionTarget } from './fields'
import type { MotionPreset } from './presets'
import { shapeOnLayer } from './shape'
import { animatedSpace } from './space'
import type { KeyframeValue } from './types'

/**
 * The move, turn and scale a layer has only while it animates: a move in its parent's
 * coordinates, then a turn in degrees and a scale about its own centre. The turn is clockwise,
 * as a layer's own `rotation` is; a track's `motion/rotation` keeps Figma's counterclockwise
 * degrees.
 */
export interface MotionTransform {
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
}

/**
 * How much of a layer's path a stroke draws, as fractions of its length. A start past the end
 * draws from the start to the path's end and on from its beginning to the end, as Figma does.
 */
export interface PathTrim {
  start: number
  end: number
}

/** Whether a layer's strokes follow a trim: only lines and paths are trimmed, as Figma trims them. */
export function trimsStrokes(node: Pick<SceneNode, 'type'>): boolean {
  return node.type === 'VECTOR' || node.type === 'LINE'
}

/** A layer as it is drawn at a moment: the fields its tracks change, and its motion transform. */
export interface AnimatedLayer {
  fields: Partial<SceneNode>
  transform: MotionTransform
  /** How much of its path the layer's strokes draw, when a track trims it. */
  trim?: PathTrim
  /** The text staggers a text plays, and the moment it is drawn at, to move its pieces. */
  stagger?: { presets: MotionPreset[]; time: number }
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
    rotation: -float(field('rotation'), 0),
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
  if (effect && (value.type === 'FLOAT' || value.type === 'COLOR'))
    setEffectFieldValue(effect, target.field, value.value)
}

/** The fields `values` change on `node`: its own numbers, and copies of the paints and effects. */
function animatedFields(
  node: SceneNode,
  values: ReadonlyMap<string, KeyframeValue>
): Partial<SceneNode> {
  const fields: Partial<SceneNode> = animatedSpace(node, values)
  for (const [address, value] of values) {
    const target = motionTarget(address)
    if (!target || target.kind === 'motion') continue
    if (target.kind === 'shape') {
      const shape =
        value.type === 'PATH' && node.vectorNetwork && shapeOnLayer(node.vectorNetwork, value.value)
      // The shapes a file stores for the path are its rest shape's, so the path draws instead.
      if (shape)
        Object.assign(fields, { vectorNetwork: shape, fillGeometry: [], strokeGeometry: [] })
    } else if (target.kind === 'node') {
      if (value.type === 'FLOAT') Object.assign(fields, { [target.field]: value.value })
    } else if (target.kind === 'paint' && target.list === 'fills') {
      fields.fills ??= copyFills(node.fills)
      setPaintField(fields.fills, target, value)
    } else if (target.kind === 'paint') {
      fields.strokes ??= copyStrokes(node.strokes)
      setPaintField(fields.strokes, target, value)
    } else {
      fields.effects ??= copyEffects(node.effects)
      setEffectField(fields.effects, target, value)
    }
  }
  // A layer's stroke weight set alone goes to every stroke, which is what draws, as an edit's does.
  if (typeof fields.strokeWeight === 'number') {
    const weight = fields.strokeWeight
    fields.strokes = (fields.strokes ?? copyStrokes(node.strokes)).map((stroke) => ({
      ...stroke,
      weight
    }))
  }
  return fields
}

/** How much of its path a layer draws, when a track trims it. */
function pathTrim(values: ReadonlyMap<string, KeyframeValue>): PathTrim | undefined {
  const start = values.get('motion/trimStart')
  const end = values.get('motion/trimEnd')
  if (!start && !end) return undefined
  return {
    start: float(start, MOTION_FIELD_REST.trimStart),
    end: float(end, MOTION_FIELD_REST.trimEnd)
  }
}

/** A layer as it is drawn with these animated values, at `time` for a text's staggers. */
export function animatedLayer(
  node: SceneNode,
  values: ReadonlyMap<string, KeyframeValue>,
  time = 0
): AnimatedLayer {
  const trim = pathTrim(values)
  const staggers =
    node.type === 'TEXT'
      ? node.motionPresets.filter((preset) => preset.kind === 'text_stagger')
      : []
  return {
    fields: animatedFields(node, values),
    transform: motionTransform(values),
    ...(trim && { trim }),
    ...(staggers.length > 0 && { stagger: { presets: staggers, time } })
  }
}

/** The animated layers under `rootId`, its own included, as they are drawn at `time`. */
export function animatedLayersAt(
  graph: SceneGraph,
  rootId: string,
  time: number
): Map<string, AnimatedLayer> {
  return animatedLayersOf(graph, motionLayerIds(graph, rootId), time)
}

/**
 * The layers `ids` names as they are drawn at `time`, for a caller that keeps the list of
 * animated layers between frames, as `motionLayerIds` finds them.
 */
export function animatedLayersOf(
  graph: SceneGraph,
  ids: readonly string[],
  time: number
): Map<string, AnimatedLayer> {
  const layers = new Map<string, AnimatedLayer>()
  for (const id of ids) {
    const node = graph.getNode(id)
    if (node) layers.set(id, animatedLayer(node, layerMotionAt(node, time, graph), time))
  }
  return layers
}
