import { motionTarget, type MotionPreset } from '@open-pencil/scene-graph/motion'
import { useMessages } from '@open-pencil/vue/i18n'

const MOTION_FIELDS = {
  translationX: 'positionX',
  translationY: 'positionY',
  translation: 'position',
  scale: 'scale',
  scaleX: 'scaleX',
  scaleY: 'scaleY',
  rotation: 'rotation',
  trimStart: 'trimStart',
  trimEnd: 'trimEnd'
} as const

/** The fields that turn a layer in space, by the names its 3D settings have. */
const SPACE_FIELDS = {
  rotationX: 'rotationX',
  rotationY: 'rotationY',
  rotationZ: 'rotationZ',
  translationZ: 'depth',
  perspective: 'perspective'
} as const

const NODE_FIELDS = { opacity: 'opacity', width: 'width', height: 'height' } as const

const PRESETS = {
  position: 'position',
  scale: 'scale',
  rotation: 'rotation',
  size: 'size',
  opacity: 'opacity',
  path: 'path',
  text_stagger: 'text'
} as const

/** Names for what the timeline shows: a keyed field by its address, and a preset by its kind. */
export function useMotionLabels() {
  const messages = useMessages('panels/motion')
  const space = useMessages('panels/depth')

  function fieldLabel(address: string): string {
    const target = motionTarget(address)
    const text = messages.value
    if (!target) return address
    if (target.kind === 'shape') return text.shape
    if (target.kind === 'motion' && Object.hasOwn(MOTION_FIELDS, target.field))
      return text[MOTION_FIELDS[target.field as keyof typeof MOTION_FIELDS]]
    if (target.kind === 'motion' && Object.hasOwn(SPACE_FIELDS, target.field))
      return space.value[SPACE_FIELDS[target.field as keyof typeof SPACE_FIELDS]]
    if (target.kind === 'node' && Object.hasOwn(NODE_FIELDS, target.field))
      return text[NODE_FIELDS[target.field as keyof typeof NODE_FIELDS]]
    if (target.kind === 'paint')
      return (target.list === 'fills' ? text.fill : text.stroke)({
        number: String(target.index + 1)
      })
    if (target.kind === 'effect') return text.effect({ number: String(target.index + 1) })
    return address
  }

  const presetLabel = (preset: MotionPreset) => messages.value[PRESETS[preset.kind]]

  return { messages, fieldLabel, presetLabel }
}
