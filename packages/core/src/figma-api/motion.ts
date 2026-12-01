import type {
  Animations,
  EffectKeyframeFieldName,
  KeyframeBinding,
  KeyframeField,
  KeyframePropertyFieldName,
  ManualKeyframeBinding,
  ManualKeyframeTracks,
  KeyframeValue as PluginKeyframeValue,
  Timeline
} from '@figma/plugin-typings/plugin-api-standalone'
import { omit } from 'es-toolkit/object'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  defaultKeyframeEasing,
  motionAddress,
  motionBaseValue,
  motionTarget,
  motionTimeline,
  type EffectMotionField,
  type Keyframe,
  type KeyframeTrack,
  type KeyframeValue,
  type MotionTarget
} from '@open-pencil/scene-graph/motion'

import { assertNodeEditable } from '#core/editor/capabilities'
import {
  applyLayerChanges,
  hostFitOptions,
  prepareFollowedFieldEdit,
  raw,
  updateNode,
  type NodeProxyInternals,
  type ProxyThis
} from '#core/figma-api/accessors/utils'
import { graphOf } from '#core/figma-api/graph'

import { invalid, parseFigma } from './validation'
import { figmaEasing, storedEasing } from './variables/easing'

/** The track address each of the plugin API's keyframe properties animates. */
const PROPERTY_ADDRESSES = {
  CORNER_RADIUS: 'cornerRadius',
  STROKE_WEIGHT: 'strokeWeight',
  STACK_SPACING: 'itemSpacing',
  STACK_PADDING_LEFT: 'paddingLeft',
  STACK_PADDING_TOP: 'paddingTop',
  STACK_PADDING_RIGHT: 'paddingRight',
  STACK_PADDING_BOTTOM: 'paddingBottom',
  WIDTH: 'width',
  HEIGHT: 'height',
  RECTANGLE_TOP_LEFT_CORNER_RADIUS: 'topLeftRadius',
  RECTANGLE_TOP_RIGHT_CORNER_RADIUS: 'topRightRadius',
  RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS: 'bottomLeftRadius',
  RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS: 'bottomRightRadius',
  BORDER_TOP_WEIGHT: 'borderTopWeight',
  BORDER_BOTTOM_WEIGHT: 'borderBottomWeight',
  BORDER_LEFT_WEIGHT: 'borderLeftWeight',
  BORDER_RIGHT_WEIGHT: 'borderRightWeight',
  STACK_COUNTER_SPACING: 'counterAxisSpacing',
  OPACITY: 'opacity',
  GRID_ROW_GAP: 'gridRowGap',
  GRID_COLUMN_GAP: 'gridColumnGap',
  TRANSLATION_X: 'motion/translationX',
  TRANSLATION_Y: 'motion/translationY',
  TRANSLATION_XY: 'motion/translation',
  ROTATION: 'motion/rotation',
  SCALE_X: 'motion/scaleX',
  SCALE_Y: 'motion/scaleY',
  SCALE_XY: 'motion/scale',
  PATH_TRIM_START: 'motion/trimStart',
  PATH_TRIM_END: 'motion/trimEnd',
  TRANSFORM_3D_TRANSLATION_Z: 'motion/translationZ',
  TRANSFORM_3D_ROTATION_X: 'motion/rotationX',
  TRANSFORM_3D_ROTATION_Y: 'motion/rotationY',
  TRANSFORM_3D_ROTATION_Z: 'motion/rotationZ',
  SCENE_3D_PERSPECTIVE: 'motion/perspective'
} as const satisfies Record<KeyframePropertyFieldName, string>

/** The effect field each of the plugin API's effect keyframe fields animates. */
const EFFECT_FIELDS = {
  OFFSET_X: 'offsetX',
  OFFSET_Y: 'offsetY',
  RADIUS: 'radius',
  SPREAD: 'spread',
  COLOR: 'color',
  REFRACTION_RADIUS: 'refractionRadius',
  SPECULAR_ANGLE: 'specularAngle',
  SPECULAR_INTENSITY: 'specularIntensity',
  CHROMATIC_ABERRATION: 'chromaticAberration',
  SPLAY: 'splay',
  REFRACTION_INTENSITY: 'refractionIntensity',
  START_RADIUS: 'startRadius',
  NOISE_SIZE_X: 'noiseSizeX',
  NOISE_SIZE_Y: 'noiseSizeY',
  DENSITY: 'density',
  EFFECT_OPACITY: 'opacity',
  SECONDARY_COLOR: 'secondaryColor'
} as const satisfies Record<EffectKeyframeFieldName, EffectMotionField>

const PROPERTY_NAMES = Object.keys(PROPERTY_ADDRESSES) as KeyframePropertyFieldName[]
const EFFECT_FIELD_NAMES = Object.keys(EFFECT_FIELDS) as EffectKeyframeFieldName[]

const fieldSchema = v.variant('type', [
  v.object({ type: v.literal('PROPERTY'), name: v.picklist(PROPERTY_NAMES) }),
  v.object({
    type: v.literal('INDEXED_ITEM'),
    collection: v.picklist(['fills', 'strokes', 'effects']),
    index: v.pipe(v.number(), v.integer(), v.minValue(0)),
    field: v.optional(v.picklist(EFFECT_FIELD_NAMES)),
    propertyId: v.optional(v.string())
  })
])

const colorSchema = v.object({ r: v.number(), g: v.number(), b: v.number(), a: v.number() })
const valueSchema = v.variant('type', [
  v.object({ type: v.literal('FLOAT'), value: v.pipe(v.number(), v.finite()) }),
  v.object({ type: v.literal('COLOR'), value: colorSchema }),
  v.object({ type: v.literal('VECTOR'), value: v.object({ x: v.number(), y: v.number() }) }),
  v.object({ type: v.literal('BOOL'), value: v.boolean() })
])

const trackSchema = v.object({
  id: v.optional(v.string()),
  baseValue: v.optional(valueSchema),
  keyframes: v.array(
    v.object({
      id: v.optional(v.string()),
      timelinePosition: v.pipe(v.number(), v.finite(), v.minValue(0)),
      easing: v.optional(v.unknown()),
      value: valueSchema
    })
  )
})

/** The track address a plugin field names; shader properties have none yet. */
function addressOf(field: v.InferOutput<typeof fieldSchema>, method: string): string {
  if (field.type === 'PROPERTY') return PROPERTY_ADDRESSES[field.name]
  if (field.propertyId !== undefined)
    throw invalid(method, 'Shader property tracks are not supported', 'field')
  if (field.collection === 'effects') {
    if (!field.field) throw invalid(method, 'An effect track names its field', 'field')
    return motionAddress({ kind: 'effect', index: field.index, field: EFFECT_FIELDS[field.field] })
  }
  return motionAddress({
    kind: 'paint',
    list: field.collection,
    index: field.index,
    field: 'color'
  })
}

function storedValue(value: v.InferOutput<typeof valueSchema>): KeyframeValue {
  return value.type === 'BOOL' ? { type: 'BOOLEAN', value: value.value } : structuredClone(value)
}

function pluginValue(value: KeyframeValue): PluginKeyframeValue {
  return value.type === 'BOOLEAN' ? { type: 'BOOL', value: value.value } : structuredClone(value)
}

/** The track and keyframe IDs the plugin API reads: one per track on a layer, one per keyframe. */
const trackId = (node: SceneNode, address: string) => `${node.id}/${address}`

function pluginBinding(node: SceneNode, address: string, track: KeyframeTrack) {
  const target = motionTarget(address)
  const base = target && motionBaseValue(node, target)
  if (!base) return null
  const id = trackId(node, address)
  return {
    id,
    baseValue: pluginValue(base),
    keyframes: track.keyframes.map((keyframe, index) => ({
      id: `${id}/${index}`,
      timelinePosition: keyframe.time,
      value: pluginValue(keyframe.value),
      easing: figmaEasing(keyframe.easing)
    }))
  }
}

type Bindings<B> = Record<string, unknown> & {
  fills?: Record<number, B>
  strokes?: Record<number, B>
  effects?: Record<number, Record<string, B>>
}

const PROPERTY_BY_ADDRESS = new Map<string, string>(
  Object.entries(PROPERTY_ADDRESSES).map(([name, address]) => [address, name])
)
const EFFECT_NAME_BY_FIELD = new Map<string, string>(
  Object.entries(EFFECT_FIELDS).map(([name, field]) => [field, name])
)

/** Places a binding where the plugin API reads it: by property, or under its paint or effect. */
function place<B>(bindings: Bindings<B>, target: MotionTarget, address: string, binding: B): void {
  if (target.kind === 'paint') {
    if (target.field === 'color') (bindings[target.list] ??= {})[target.index] = binding
    return
  }
  if (target.kind === 'effect') {
    const name = EFFECT_NAME_BY_FIELD.get(target.field)
    if (name) ((bindings.effects ??= {})[target.index] ??= {})[name] = binding
    return
  }
  const property = PROPERTY_BY_ADDRESS.get(address)
  if (property) bindings[property] = binding
}

/** The frame whose timeline a layer plays in: the top-level frame it is in, itself included. */
function timelineFrame(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  return graph.closest(node.id, (layer) => {
    const parent = layer.parentId ? graph.getNode(layer.parentId) : undefined
    return layer.type !== 'CANVAS' && parent?.type === 'CANVAS'
  })
}

/** Refuses a keyframe whose value is of another kind than the field it animates. */
function assertValueKinds(method: string, base: KeyframeValue, keyframes: readonly Keyframe[]) {
  for (const keyframe of keyframes)
    if (keyframe.value.type !== base.type)
      throw invalid(
        method,
        `Expected ${base.type} keyframe values, received ${keyframe.value.type}`,
        'track'
      )
}

/** The Motion members of `MotionNodeMixin` that work on keyframe tracks and timelines. */
export function installMotionNodeProxyAccessors(
  prototype: object,
  internals: NodeProxyInternals
): void {
  const tracksOf = <B>(
    target: ProxyThis,
    binding: (node: SceneNode, a: string, t: KeyframeTrack) => B | null
  ) => {
    const node = raw(target, internals)
    const bindings: Bindings<B> = {}
    for (const [address, track] of Object.entries(node.keyframeTracks)) {
      const animated = motionTarget(address)
      const made = animated && binding(node, address, track)
      if (animated && made) place(bindings, animated, address, made)
    }
    return bindings
  }
  Object.defineProperties(prototype, {
    manualKeyframeTracks: {
      get(this: ProxyThis): ManualKeyframeTracks {
        return tracksOf<ManualKeyframeBinding>(this, pluginBinding) as ManualKeyframeTracks
      }
    },
    animations: {
      get(this: ProxyThis): Animations {
        const graph = graphOf(this)
        const node = raw(this, internals)
        const frame = timelineFrame(graph, node)
        const duration = frame ? motionTimeline(frame).duration : 0
        return tracksOf<KeyframeBinding>(this, (layer, address, track) => {
          const binding = pluginBinding(layer, address, track)
          if (!binding) return null
          return {
            baseValue: binding.baseValue,
            timelineDuration: duration,
            tracks: [
              { id: binding.id, keyframeOperation: track.operation, keyframes: binding.keyframes }
            ]
          }
        }) as Animations
      }
    },
    timelines: {
      get(this: ProxyThis): Timeline[] {
        const frame = timelineFrame(graphOf(this), raw(this, internals))
        return frame ? [{ id: frame.id, duration: motionTimeline(frame).duration }] : []
      }
    },
    applyManualKeyframeTrack: {
      value(this: ProxyThis, field: KeyframeField, track: unknown): void {
        const method = 'applyManualKeyframeTrack'
        const address = addressOf(parseFigma(fieldSchema, field, method, 'field'), method)
        const parsed = parseFigma(trackSchema, track, method, 'track')
        const node = raw(this, internals)
        const target = motionTarget(address)
        const base = target && motionBaseValue(node, target)
        if (!target || !base)
          throw invalid(method, `The layer has no ${address} to animate`, 'field')
        const keyframes: Keyframe[] = parsed.keyframes
          .map((keyframe) => {
            const easing = keyframe.easing === undefined ? undefined : storedEasing(keyframe.easing)
            if (keyframe.easing !== undefined && !easing)
              throw invalid(method, 'Unknown easing', 'track')
            return {
              time: keyframe.timelinePosition,
              value: storedValue(keyframe.value),
              easing: easing ?? defaultKeyframeEasing()
            }
          })
          .toSorted((a, b) => a.time - b.time)
        assertValueKinds(method, base, keyframes)
        const changes: Partial<SceneNode> = {
          keyframeTracks: { ...node.keyframeTracks, [address]: { operation: 'SET', keyframes } }
        }
        // A layer field takes the base value as its own, as Figma's does.
        if (target.kind === 'node' && parsed.baseValue?.type === 'FLOAT')
          Object.assign(changes, { [target.field]: parsed.baseValue.value })
        prepareFollowedFieldEdit(graphOf(this), node, null, 'keyframe-track')
        updateNode(this, internals, changes)
      }
    },
    removeManualKeyframeTrack: {
      value(this: ProxyThis, field: KeyframeField): void {
        const method = 'removeManualKeyframeTrack'
        const address = addressOf(parseFigma(fieldSchema, field, method, 'field'), method)
        const node = raw(this, internals)
        if (!Object.hasOwn(node.keyframeTracks, address)) return
        prepareFollowedFieldEdit(graphOf(this), node, null, 'keyframe-track')
        updateNode(this, internals, { keyframeTracks: omit(node.keyframeTracks, [address]) })
      }
    },
    setTimelineDuration: {
      value(this: ProxyThis, id: string, duration: number): void {
        const method = 'setTimelineDuration'
        const graph = graphOf(this)
        const frame = timelineFrame(graph, raw(this, internals))
        if (!frame || frame.id !== id) throw invalid(method, `No timeline ${id}`, 'id')
        if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0)
          throw invalid(method, 'Expected a duration greater than zero', 'duration')
        assertNodeEditable(graph, frame.id)
        prepareFollowedFieldEdit(graph, frame, null, 'timeline')
        applyLayerChanges(
          graph,
          frame.id,
          { timeline: { ...motionTimeline(frame), duration } },
          hostFitOptions(this, internals)
        )
      }
    }
  })
}
