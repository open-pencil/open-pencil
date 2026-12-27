import {
  claimNewGuid,
  type KiwiNodeChange,
  type SceneNodeToKiwiContext
} from '#fig/node-change/export/context'
import { bindPresetTrack, trackRecords } from '#fig/node-change/motion/write'
import { easingToKiwi } from '#fig/node-change/variable/easing'
import { isEqual } from 'es-toolkit/predicate'

import type { VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  motionPresetSettings,
  presetEasing,
  presetSetting,
  presetTracks,
  staggerPieceAt,
  type KeyframeTrack,
  type MotionPreset,
  type MotionPresetKind,
  type MotionPresetSetting,
  type MotionPresetSettingSpec,
  type StaggerPieceMotion
} from '@open-pencil/scene-graph/motion'
import type { GUID, Vector } from '@open-pencil/scene-graph/primitives'
import { appendAll } from '@open-pencil/std/arrays'

const MICROSECONDS = 1_000_000

/**
 * Each preset's entry in Figma's hosted library, as its definitions name it (2026-12-01): its key
 * and version, and its settings in the definition's order, whose IDs run on from `firstSetting`
 * in the library's `session`. A file that already holds the definition keeps those IDs, so an
 * instance's settings name them to be read there. Figma plays a pasted preset from the tracks
 * bound to the layer and shows its settings from the definition.
 */
const LIBRARY: Record<
  MotionPresetKind,
  { key: string; version: string; session: number; firstSetting: number; settings: string[] }
> = {
  position: {
    key: 'fe27a855e62104e12173fc35fd4e58aed5ad4bb7',
    version: '66:64',
    session: 66,
    firstSetting: 25,
    settings: [
      'type',
      'direction',
      'distance',
      'axis',
      'startX',
      'startY',
      'endX',
      'endY',
      'delay',
      'duration',
      'easing'
    ]
  },
  scale: {
    key: 'be67e7bbc2d001a666b145988652acd8580d9bd2',
    version: '66:77',
    session: 66,
    firstSetting: 43,
    settings: [
      'type',
      'axis',
      'amount',
      'wStartWithDivider',
      'wEndWithoutDivider',
      'hStartWithoutDivider',
      'wEndWithDivider',
      'hStartWithDivider',
      'hEndWithoutDivider',
      'delay',
      'duration',
      'easing'
    ]
  },
  rotation: {
    key: 'ecfce4a1d26665fae6459fc3f8c29554efd11ece',
    version: '89:101',
    session: 89,
    firstSetting: 83,
    settings: ['type', 'direction', 'amount', 'start', 'end', 'delay', 'duration', 'easing']
  },
  size: {
    key: '86620187f7a92e41138cb214ceea6e7682a6a3ac',
    version: '89:106',
    session: 89,
    firstSetting: 91,
    settings: [
      'type',
      'amount',
      'axis',
      'startWidth',
      'startHeight',
      'endWidth',
      'endHeight',
      'delay',
      'duration',
      'easing'
    ]
  },
  opacity: {
    key: 'b0355f305a5bb60ea12bef1b89ed851d5b05ed7e',
    version: '66:68',
    session: 66,
    firstSetting: 36,
    settings: ['type', 'amount', 'startFrame', 'endFrame', 'delay', 'duration', 'easing']
  },
  path: {
    key: 'fc76c283f94c4cbb655fb74f2e85e4677dae6837',
    version: '94:141',
    session: 94,
    firstSetting: 101,
    settings: [
      'type',
      'direction',
      'axis',
      'segment',
      'pathStartStartFrame',
      'pathStartEndWithoutDivider',
      'pathEndStartWithoutDivider',
      'pathStartEndWithDivider',
      'pathEndStartWithDivider',
      'pathEndEndFrame',
      'delay',
      'duration',
      'easing'
    ]
  },
  text_stagger: {
    key: 'ab8a577ae386c9e0cd0b6fd950036b92cfeb9e16',
    version: '66:81',
    session: 66,
    firstSetting: 55,
    settings: [
      'animationDirection',
      'textDelayGrouping',
      'presetStaggerOverlap',
      'textDelayOrder',
      'clipContent',
      'elementTransformOriginMode',
      'elementTransformOriginX',
      'elementTransformOriginY',
      'delay',
      'duration',
      'easing',
      'positionEnabled',
      'positionVisible',
      'direction',
      'distance',
      'rotationEnabled',
      'rotationVisible',
      'rotationDirection',
      'rotationAmount',
      'scaleEnabled',
      'scaleVisible',
      'scaleAmount',
      'opacityEnabled',
      'opacityVisible',
      'opacityAmount',
      'blurEnabled',
      'blurVisible',
      'blurAmount'
    ]
  }
}

/** The library's ID for each setting a preset takes, by name. */
function settingIds(kind: MotionPresetKind): Map<string, GUID> {
  const { session, firstSetting, settings } = LIBRARY[kind]
  return new Map(
    settings.map((name, index) => [name, { sessionID: session, localID: firstSetting + index }])
  )
}

const NAME_PREFIX = 'motion.preset_name.'

/** A definition's property type for each kind of setting. */
const PROPERTY_TYPES = { number: 'NUMBER', boolean: 'BOOL', easing: 'EASING' } as const

/** A setting's value as a definition's default or an instance's assignment stores it. */
function settingData(value: MotionPresetSetting): VariableDataEntry {
  const entry = (data: object, type: string) =>
    ({ value: data, dataType: type, resolvedDataType: type }) as VariableDataEntry
  if (typeof value === 'number') return entry({ floatValue: value }, 'FLOAT')
  if (typeof value === 'boolean') return entry({ boolValue: value }, 'BOOLEAN')
  if (typeof value === 'string') return entry({ textDataValue: { characters: value } }, 'TEXT_DATA')
  return entry({ easingValue: easingToKiwi(value) }, 'EASING')
}

function propertyType(spec: MotionPresetSettingSpec): string {
  return typeof spec.type === 'string' ? PROPERTY_TYPES[spec.type] : 'TEXT'
}

/**
 * A preset's definition, as Figma keeps a hosted one beside the instances backed by it: the
 * settings it takes with their defaults, from the catalogue. The written file gets one for each
 * kind of preset its layers apply, which `definitionOf` finds again among the records written.
 */
function definitionRecords(
  context: SceneNodeToKiwiContext,
  kind: MotionPresetKind,
  localIdCounter: { value: number }
): KiwiNodeChange {
  const library = LIBRARY[kind]
  return {
    guid: claimNewGuid(1, localIdCounter, context.assignedGuidValues),
    phase: 'CREATED',
    type: 'CODE_COMPONENT',
    name: `${NAME_PREFIX}${kind}`,
    visible: true,
    key: library.key,
    version: library.version,
    codeObjectType: 'ANIMATION_PRESET',
    componentPropDefs: [...settingIds(kind)].flatMap(([name, id], index) => {
      const specs = motionPresetSettings(kind)
      const spec = Object.hasOwn(specs, name) ? specs[name] : undefined
      return spec
        ? [
            {
              id,
              name,
              type: propertyType(spec),
              sortPosition: context.fractionalPosition(index),
              varValue: settingData(spec.default)
            }
          ]
        : []
    })
  }
}

type Fields = Record<string, unknown>

/** The library's setting IDs for `kind`, writing its definition to `sink` once. */
function definitionOf(
  context: SceneNodeToKiwiContext,
  sink: KiwiNodeChange[],
  kind: MotionPresetKind,
  localIdCounter: { value: number }
): Map<string, GUID> {
  const written = sink.some(
    (record) => record.type === 'CODE_COMPONENT' && record.name === `${NAME_PREFIX}${kind}`
  )
  if (!written) sink.push(definitionRecords(context, kind, localIdCounter))
  return settingIds(kind)
}

const float = (value: number) => ({ type: 'FLOAT' as const, value })

/** A track of one number taken from each keyframe's value of `track`. */
function component(track: KeyframeTrack, pick: (value: Vector) => number): KeyframeTrack {
  return {
    ...track,
    keyframes: track.keyframes.map((keyframe) => ({
      ...keyframe,
      value: float(keyframe.value.type === 'VECTOR' ? pick(keyframe.value.value) : 0)
    }))
  }
}

function presetDuration(preset: MotionPreset): number {
  const duration = presetSetting(preset, 'duration')
  return typeof duration === 'number' ? duration : 0
}

const RADIANS = Math.PI / 180

/** A track and the field it animates, by the address a layer's own track for it would have. */
interface PresetSlot {
  /** Null for a track Figma binds to no field, such as a text stagger's blur. */
  address: string | null
  track: KeyframeTrack
}

/**
 * The tracks Figma keeps below a preset's instance, each bound to the field it animates, as its
 * own presets write them (2026-12-01): a move or scale as one track for each axis, and a turn in
 * radians the other way round. A text stagger keeps the whole text's move and fade.
 */
function figmaSlots(preset: MotionPreset): PresetSlot[] {
  if (preset.kind === 'text_stagger') return staggerSlots(preset)
  const slots: PresetSlot[] = []
  for (const [address, track] of Object.entries(presetTracks(preset))) {
    if (address === 'motion/translation' || address === 'motion/scale') {
      slots.push(
        { address: `${address}X`, track: component(track, (v) => v.x) },
        { address: `${address}Y`, track: component(track, (v) => v.y) }
      )
    } else if (address === 'motion/rotation') {
      const keyframes = track.keyframes.map((keyframe) => ({
        ...keyframe,
        value: float(keyframe.value.type === 'FLOAT' ? -keyframe.value.value * RADIANS : 0)
      }))
      slots.push({ address, track: { ...track, keyframes } })
    } else slots.push({ address, track })
  }
  return slots
}

/**
 * A text stagger's whole-text tracks, as Figma writes them (2026-12-02): for each effect switched
 * on, from how a piece starts to how it ends, in the order x, y, turn in radians clockwise, scale
 * x and y, opacity, then blur, which no field is bound to.
 */
function staggerSlots(preset: MotionPreset): PresetSlot[] {
  const end = preset.offset + presetDuration(preset)
  // A single piece plays over the whole duration, as the whole text does.
  const from = staggerPieceAt(preset, 0, 1, preset.offset)
  const to = staggerPieceAt(preset, 0, 1, end)
  const easing = presetEasing(preset)
  const track = (
    operation: KeyframeTrack['operation'],
    pick: (motion: StaggerPieceMotion) => number
  ): KeyframeTrack => ({
    operation,
    keyframes: [
      { time: preset.offset, value: float(pick(from)), easing },
      { time: end, value: float(pick(to)), easing }
    ]
  })
  const on = (effect: string) => presetSetting(preset, `${effect}Enabled`) === true
  const slots: PresetSlot[] = []
  if (on('position'))
    slots.push(
      { address: 'motion/translationX', track: track('OFFSET', (m) => m.x) },
      { address: 'motion/translationY', track: track('OFFSET', (m) => m.y) }
    )
  if (on('rotation'))
    slots.push({
      address: 'motion/rotation',
      track: track('OFFSET', (m) => m.rotation * RADIANS)
    })
  if (on('scale'))
    slots.push(
      { address: 'motion/scaleX', track: track('SCALE', (m) => m.scale) },
      { address: 'motion/scaleY', track: track('SCALE', (m) => m.scale) }
    )
  if (on('opacity')) slots.push({ address: 'opacity', track: track('SCALE', (m) => m.opacity) })
  if (on('blur')) slots.push({ address: null, track: track('OFFSET', (m) => m.blur) })
  return slots
}

/** The settings an instance assigns: those it gives that are not the default, and its delay. */
function assignments(preset: MotionPreset, properties: Map<string, GUID>) {
  const specs = motionPresetSettings(preset.kind)
  const assigned: { defID: GUID; varValue: VariableDataEntry }[] = []
  for (const [name, value] of Object.entries(preset.settings)) {
    const id = properties.get(name)
    const spec = Object.hasOwn(specs, name) ? specs[name] : undefined
    if (!id || !spec || name === 'delay' || isEqual(value, spec.default)) continue
    assigned.push({ defID: id, varValue: settingData(value) })
  }
  const delay = properties.get('delay')
  if (delay && preset.offset !== 0)
    assigned.push({ defID: delay, varValue: settingData(preset.offset) })
  return assigned
}

const STAGGER_TEXT_FIELDS = {
  grouping: ['textDelayGrouping', 'CHARACTER'],
  order: ['textDelayOrder', 'LEFT_RIGHT'],
  transformOriginMode: ['elementTransformOriginMode', 'MATCH']
} as const

/** How Figma's text stagger instance keeps its pieces beside its settings. */
function textElementDelayBehaviour(preset: MotionPreset) {
  const text = (name: string, fallback: string) => {
    const value = preset.settings[name]
    return typeof value === 'string' ? value : fallback
  }
  return {
    enabled: true,
    ...Object.fromEntries(
      Object.entries(STAGGER_TEXT_FIELDS).map(([field, [name, fallback]]) => [
        field,
        text(name, fallback)
      ])
    ),
    delayMs: 0,
    clipContent: preset.settings.clipContent === true,
    transformOrigin: { x: 0, y: 0 }
  }
}

/**
 * Writes the presets a layer applies as Figma keeps them: an instance for each, with the settings
 * it gives and its start, backed by its preset's definition, and the keyframe tracks it plays
 * below it, since Figma plays a preset from those and does not make them again. They go to
 * `context.keyframeRecords` for the caller to place on the internal canvas. Without that sink
 * the layer keeps the presets its record named.
 */
export function serializeMotionPresets(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  localIdCounter: { value: number }
): void {
  const sink = context.keyframeRecords
  if (!sink) return
  const record = nc as Fields
  if (node.motionPresets.length === 0) {
    delete record.animationPresets
    return
  }
  const applied: { animationPresetId: { guid: GUID }; sortPosition: string }[] = []
  node.motionPresets.forEach((preset, index) => {
    const properties = definitionOf(context, sink, preset.kind, localIdCounter)
    const library = LIBRARY[preset.kind]
    const guid = claimNewGuid(1, localIdCounter, context.assignedGuidValues)
    sink.push({
      guid,
      phase: 'CREATED',
      type: 'ANIMATION_PRESET_INSTANCE',
      name: `${NAME_PREFIX}${preset.kind}`,
      visible: true,
      opacity: 1,
      componentPropAssignments: assignments(preset, properties),
      backingCodeComponentId: { assetRef: { key: library.key, version: library.version } },
      timelineOffset: BigInt(Math.round(preset.offset * MICROSECONDS)),
      ...(preset.kind === 'text_stagger' && {
        textElementDelayBehaviour: textElementDelayBehaviour(preset)
      })
    })
    figmaSlots(preset).forEach(({ address, track }, position) => {
      // Keyframes count from the preset's start, which its instance keeps.
      const local = {
        ...track,
        keyframes: track.keyframes.map((keyframe) => ({
          ...keyframe,
          time: keyframe.time - preset.offset
        }))
      }
      const trackGuid = claimNewGuid(1, localIdCounter, context.assignedGuidValues)
      if (address !== null && !bindPresetTrack(node, nc, address, local, guid, trackGuid)) return
      const [trackRecord, ...keyframes] = trackRecords(
        context,
        trackGuid,
        local,
        false,
        localIdCounter
      )
      sink.push({
        ...trackRecord,
        parentIndex: { guid, position: context.fractionalPosition(position) }
      })
      appendAll(sink, keyframes)
    })
    applied.push({ animationPresetId: { guid }, sortPosition: context.fractionalPosition(index) })
  })
  record.animationPresets = { presets: applied }
}
