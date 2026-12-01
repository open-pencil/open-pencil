import type {
  AnimationStylePropValue,
  AppliedAnimationStyle,
  AvailableAnimationStyle,
  MotionAPI,
  PhysicalSpring
} from '@figma/plugin-typings/plugin-api-standalone'
import * as v from 'valibot'

import { generateId, type SceneNode } from '@open-pencil/scene-graph'
import {
  MOTION_PRESET_KINDS,
  MOTION_PRESET_STYLE_IDS,
  motionPresetSettings,
  type MotionPreset,
  type MotionPresetKind,
  type MotionPresetSetting,
  type MotionPresetSettingSpec
} from '@open-pencil/scene-graph/motion'
import { isEasing, springBounce } from '@open-pencil/scene-graph/variables'

import {
  prepareFollowedFieldEdit,
  raw,
  updateNode,
  type NodeProxyInternals,
  type ProxyThis
} from '#core/figma-api/accessors/utils'
import { graphOf } from '#core/figma-api/graph'
import { invalid, parseFigma } from '#core/figma-api/validation'
import { figmaEasing, storedEasing } from '#core/figma-api/variables/easing'

const NAME_PREFIX = 'motion.preset_name.'

/** What each preset does, as `figmaAnimationStyles` describes it. */
const DESCRIPTIONS: Record<MotionPresetKind, string> = {
  position: 'Slides a layer in from a side or out to one, or between two offsets.',
  scale: 'Scales a layer in or out, or between two scales on either axis.',
  rotation: 'Turns a layer in or out about its centre, or between two angles.',
  size: "Grows or shrinks a layer's width and height, or between two sizes.",
  opacity: 'Fades a layer in or out, or between two opacities.',
  path: "Draws, erases or travels along a layer's strokes.",
  text_stagger: "Moves a text's characters, words, lines or paragraphs in or out one after another."
}

const kindOfStyle = (styleId: string): MotionPresetKind | undefined =>
  MOTION_PRESET_KINDS.find((kind) => MOTION_PRESET_STYLE_IDS[kind] === styleId)

/** A setting as the catalogue the plugin API gives describes it: `number // default: 50 (%)`. */
function describedSetting(spec: MotionPresetSettingSpec): string {
  const type =
    typeof spec.type === 'string' ? spec.type : spec.type.map((c) => `'${c}'`).join(' | ')
  const value = spec.default
  let shown: string
  if (typeof value === 'string') shown = `'${value}'`
  else if (typeof value === 'object') shown = `{ type: "${figmaEasing(value).type}" }`
  else shown = String(value)
  return `${type} // default: ${shown}${spec.unit ? ` (${spec.unit})` : ''}`
}

/** A setting's value as the plugin API reads it: an easing as its own form. */
function pluginSetting(value: MotionPresetSetting): AnimationStylePropValue {
  return typeof value === 'object' ? figmaEasing(value) : value
}

/** A preset as the plugin API reads it back, every setting it takes filled in. */
function appliedStyle(node: SceneNode, preset: MotionPreset, index: number): AppliedAnimationStyle {
  const setting = (name: string, spec: MotionPresetSettingSpec) =>
    Object.hasOwn(preset.settings, name) ? preset.settings[name] : spec.default
  const props: Record<string, AnimationStylePropValue> = {}
  let duration: MotionPresetSetting = 0
  for (const [name, spec] of Object.entries(motionPresetSettings(preset.kind))) {
    // The duration is the style's own, beside its props, as Figma reads it back.
    if (name === 'duration') duration = setting(name, spec)
    else props[name] = pluginSetting(name === 'delay' ? preset.offset : setting(name, spec))
  }
  return {
    type: 'FIGMA',
    id: preset.id ?? `${node.id}:${index}`,
    styleId: MOTION_PRESET_STYLE_IDS[preset.kind],
    name: `${NAME_PREFIX}${preset.kind}`,
    duration: typeof duration === 'number' ? duration : 0,
    timelineOffset: preset.offset,
    props
  }
}

const secondsSchema = v.pipe(v.number(), v.finite(), v.minValue(0))
const configurationSchema = v.object({
  type: v.optional(v.picklist(['FIGMA', 'CUSTOM'])),
  duration: v.optional(secondsSchema),
  timelineOffset: v.optional(secondsSchema),
  props: v.optional(v.record(v.string(), v.unknown()))
})

/** A setting a script gives, as the preset stores it; throws for one the preset does not take. */
function storedSetting(kind: MotionPresetKind, name: string, value: unknown): MotionPresetSetting {
  const method = 'applyAnimationStyle'
  const specs = motionPresetSettings(kind)
  const spec = Object.hasOwn(specs, name) ? specs[name] : undefined
  if (!spec)
    throw invalid(method, `${MOTION_PRESET_STYLE_IDS[kind]} has no property ${name}`, 'props')
  const wrong = () => invalid(method, `Unexpected value for ${name}`, 'props')
  if (spec.type === 'easing') {
    const easing = storedEasing(value)
    if (!easing || !isEasing(easing)) throw wrong()
    return easing
  }
  if (spec.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw wrong()
    return value
  }
  if (spec.type === 'boolean') {
    if (typeof value !== 'boolean') throw wrong()
    return value
  }
  if (typeof value !== 'string' || !spec.type.includes(value)) throw wrong()
  return value
}

/** The Motion members of `MotionNodeMixin` that apply Figma's animation styles, its presets. */
export function installMotionStyleProxyAccessors(
  prototype: object,
  internals: NodeProxyInternals
): void {
  Object.defineProperties(prototype, {
    animationStyles: {
      get(this: ProxyThis): AppliedAnimationStyle[] {
        const node = raw(this, internals)
        return node.motionPresets.map((preset, index) => appliedStyle(node, preset, index))
      }
    },
    applyAnimationStyle: {
      value(this: ProxyThis, styleId: unknown, data: unknown = {}): string {
        const method = 'applyAnimationStyle'
        const kind = typeof styleId === 'string' ? kindOfStyle(styleId) : undefined
        if (!kind) throw invalid(method, `No animation style ${String(styleId)}`, 'styleId')
        const parsed = parseFigma(configurationSchema, data, method, 'animationStyleData')
        if (parsed.type === 'CUSTOM')
          throw invalid(method, 'Custom animation styles are not supported', 'animationStyleData')
        const settings: Record<string, MotionPresetSetting> = {}
        for (const [name, value] of Object.entries(parsed.props ?? {}))
          settings[name] = storedSetting(kind, name, value)
        if (parsed.duration !== undefined) settings.duration = parsed.duration
        // The delay is where the preset starts on the timeline, kept as its offset.
        const delay = settings.delay
        delete settings.delay
        const id = generateId()
        const preset: MotionPreset = {
          id,
          kind,
          settings,
          offset: parsed.timelineOffset ?? (typeof delay === 'number' ? delay : 0)
        }
        const node = raw(this, internals)
        prepareFollowedFieldEdit(graphOf(this), node, null, 'animation-style')
        updateNode(this, internals, { motionPresets: [...node.motionPresets, preset] })
        return id
      }
    },
    removeAnimationStyle: {
      value(this: ProxyThis, id: string): void {
        const node = raw(this, internals)
        const index = node.motionPresets.findIndex(
          (preset, at) => (preset.id ?? `${node.id}:${at}`) === id
        )
        if (index === -1) return
        prepareFollowedFieldEdit(graphOf(this), node, null, 'animation-style')
        updateNode(this, internals, { motionPresets: node.motionPresets.toSpliced(index, 1) })
      }
    }
  })
}

/** `figma.motion`: Figma's presets, its spring conversion, and the playhead. */
export const figmaMotion: MotionAPI = {
  // A script runs without the editor's Motion timeline, so there is no playhead.
  playheadPosition: undefined,
  figmaAnimationStyles(): AvailableAnimationStyle[] {
    return MOTION_PRESET_KINDS.map((kind) => ({
      styleId: MOTION_PRESET_STYLE_IDS[kind],
      name: `${NAME_PREFIX}${kind}`,
      description: DESCRIPTIONS[kind],
      props: Object.fromEntries(
        Object.entries(motionPresetSettings(kind)).map(([name, spec]) => [
          name,
          describedSetting(spec)
        ])
      )
    }))
  },
  physicalSpringToNormalized(spring: PhysicalSpring): number {
    const { mass, stiffness, damping } = spring
    if (
      ![mass, stiffness, damping].every((n) => typeof n === 'number' && n > 0 && Number.isFinite(n))
    )
      throw invalid(
        'physicalSpringToNormalized',
        'Expected positive finite spring values',
        'spring'
      )
    return springBounce({ mass, stiffness, damping })
  }
}
