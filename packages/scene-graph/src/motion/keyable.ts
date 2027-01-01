import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { keyframeEasing, trackValueAt, tracksAt } from './evaluate'
import { layerTracks, presetTracks } from './presets'
import { motionFieldBase, type TurnMotionField } from './space'
import type { KeyframeOperation, KeyframeTrack, KeyframeValue } from './types'

/**
 * The fields Motion shows a layer with at the playhead and keys when they change, as Figma's
 * Motion panel lists them: where the layer is, how it turns and scales, its size, and opacity,
 * with its turn in space and the perspective of a frame.
 */
export const KEYABLE_FIELDS = [
  'x',
  'y',
  'rotation',
  'rotationX',
  'rotationY',
  'rotationZ',
  'translationZ',
  'perspective',
  'scaleX',
  'scaleY',
  'width',
  'height',
  'opacity',
  'cornerRadius'
] as const
export type KeyableField = (typeof KEYABLE_FIELDS)[number]

const float = (value: KeyframeValue | undefined) => (value?.type === 'FLOAT' ? value.value : null)

interface KeyableSpec {
  address: string
  operation: KeyframeOperation
  /** What the field shows with the track's value applied to the layer's own. */
  shown: (node: SceneNode, track: number) => number
  /** The track's value for a field shown as `shown`. */
  stored: (node: SceneNode, shown: number) => number
  /** The track's value while nothing animates the field. */
  rest: (node: SceneNode) => number
}

const own = (field: 'width' | 'height' | 'opacity' | 'cornerRadius'): KeyableSpec => ({
  address: field,
  operation: 'SET',
  shown: (_, track) => track,
  stored: (_, shown) => shown,
  rest: (node) => node[field]
})

/** A turn in space or a perspective, whose track holds the value the layer then has. */
const inSpace = (field: TurnMotionField | 'perspective'): KeyableSpec => ({
  address: `motion/${field}`,
  operation: 'SET',
  shown: (_, track) => track,
  stored: (_, shown) => shown,
  rest: (node) => float(motionFieldBase(node, field)) ?? 0
})

// Position and rotation key offsets on top of the layer's own, as Figma's tracks do; a rotation
// track turns counterclockwise, the other way from a layer's own rotation.
const SPECS: Record<KeyableField, KeyableSpec> = {
  x: {
    address: 'motion/translationX',
    operation: 'OFFSET',
    shown: (node, track) => node.x + track,
    stored: (node, shown) => shown - node.x,
    rest: () => 0
  },
  y: {
    address: 'motion/translationY',
    operation: 'OFFSET',
    shown: (node, track) => node.y + track,
    stored: (node, shown) => shown - node.y,
    rest: () => 0
  },
  rotation: {
    address: 'motion/rotation',
    operation: 'OFFSET',
    shown: (node, track) => node.rotation - track,
    stored: (node, shown) => node.rotation - shown,
    rest: () => 0
  },
  rotationX: inSpace('rotationX'),
  rotationY: inSpace('rotationY'),
  rotationZ: inSpace('rotationZ'),
  translationZ: inSpace('translationZ'),
  perspective: inSpace('perspective'),
  scaleX: {
    address: 'motion/scaleX',
    operation: 'SCALE',
    shown: (_, track) => track,
    stored: (_, shown) => shown,
    rest: () => 1
  },
  scaleY: {
    address: 'motion/scaleY',
    operation: 'SCALE',
    shown: (_, track) => track,
    stored: (_, shown) => shown,
    rest: () => 1
  },
  width: own('width'),
  height: own('height'),
  opacity: own('opacity'),
  cornerRadius: own('cornerRadius')
}

/** The keyable field a track address keys, or null for a field Motion does not show. */
export function keyableFieldOf(address: string): KeyableField | null {
  return KEYABLE_FIELDS.find((field) => SPECS[field].address === address) ?? null
}

/** The track address a keyable field keys. */
export function keyableAddress(field: KeyableField): string {
  return SPECS[field].address
}

/** What a keyable field shows at `time`: the layer's own value with its track applied. */
export function keyableValueAt(
  node: SceneNode,
  field: KeyableField,
  time: number,
  graph?: SceneGraph
): number {
  const spec = SPECS[field]
  // Only this field's tracks: no field's value depends on another's.
  const tracks = layerTracks(node).filter(([address]) => address === spec.address)
  const at = tracksAt(node, tracks, time, (keyframe) => keyframeEasing(graph, node.id, keyframe))
  return spec.shown(node, float(at.get(spec.address)) ?? spec.rest(node))
}

/**
 * A track value for `address` with the layer's presets taken off as they stand at `time`: what
 * the layer's own track must hold so that, with its presets applied after it, the field shows
 * `value`. A preset that sets the field outright leaves nothing to take off.
 */
function beforePresets(node: SceneNode, address: string, value: number, time: number): number {
  let own = value
  for (const preset of node.motionPresets.toReversed()) {
    const track = presetTracks(preset)[address] as KeyframeTrack | undefined
    const at = track ? float(trackValueAt(track, time) ?? undefined) : null
    if (!track || at === null) continue
    if (track.operation === 'OFFSET') own -= at
    else if (track.operation === 'SCALE' && at !== 0) own /= at
  }
  return own
}

/**
 * What keying a field to `shown` at `time` stores: the track, how it applies, and the field at
 * rest. A preset playing then keeps applying to what is stored, so the layer shows `shown`.
 */
export function keyableTrackValue(node: SceneNode, field: KeyableField, shown: number, time = 0) {
  const spec = SPECS[field]
  const stored = beforePresets(node, spec.address, spec.stored(node, shown), time)
  return {
    address: spec.address,
    operation: spec.operation,
    value: { type: 'FLOAT' as const, value: stored },
    rest: { type: 'FLOAT' as const, value: spec.rest(node) }
  }
}
