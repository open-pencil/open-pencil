import type { GridTrackSize, GridTrackSizes, NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import { LAYOUT_DISTANCE_FIELDS } from '../fields'
import { occurrences } from '../occurrence/path'
import type { InstanceOccurrence } from '../occurrence/types'
import { assignedSlotContent, uniformScaleOf, type ComponentPropAssignment } from '../types'
import { growInheritedOutlineScale } from './outline'
import { scaleTextLayout, TEXT_NUMBER_LENGTHS, TEXT_UNIT_LENGTHS } from './text'

// Distances only: sizing modes, grow factors, and alignment are dimensionless.
const LAYOUT_DISTANCES = ['stackPadding', ...Object.values(LAYOUT_DISTANCE_FIELDS)] as const
const VISUAL_LENGTHS = [
  'strokeWeight',
  'cornerRadius',
  'rectangleTopLeftCornerRadius',
  'rectangleTopRightCornerRadius',
  'rectangleBottomLeftCornerRadius',
  'rectangleBottomRightCornerRadius'
] as const
/** Grid tracks, of which only fixed ones have a length. */
const TRACK_SIZES = ['gridColumnsSizing', 'gridRowsSizing'] as const
const TEXT_LENGTHS = [
  'fontSize',
  ...TEXT_NUMBER_LENGTHS,
  ...TEXT_UNIT_LENGTHS,
  'textData',
  'derivedTextData'
] as const
/** Size limits, whose unset axes are zero or infinite and stay so. */
const SIZE_LIMITS = ['minSize', 'maxSize'] as const

/**
 * Every field the scaler touches. An instance record declares these in placed space, so
 * after its expansion is scaled the record's own values are restored verbatim.
 */
export const SCALED_FIELDS = [
  ...LAYOUT_DISTANCES,
  ...VISUAL_LENGTHS,
  ...TEXT_LENGTHS,
  ...SIZE_LIMITS,
  ...TRACK_SIZES,
  'dashPattern',
  'effects',
  'size',
  'transform'
] as const

function scaleRawVisualProps(props: NodeChange, factor: number): void {
  for (const field of VISUAL_LENGTHS) {
    const value = props[field]
    if (typeof value === 'number') props[field] = value * factor
  }
  for (const field of SIZE_LIMITS) {
    const limit = props[field]?.value
    if (limit) props[field] = { value: { x: limit.x * factor, y: limit.y * factor } }
  }
  if (props.dashPattern) props.dashPattern = props.dashPattern.map((value) => value * factor)
  if (props.effects)
    props.effects = props.effects.map((effect) => ({
      ...effect,
      offset: effect.offset
        ? { x: effect.offset.x * factor, y: effect.offset.y * factor }
        : effect.offset,
      radius: typeof effect.radius === 'number' ? effect.radius * factor : effect.radius,
      spread: typeof effect.spread === 'number' ? effect.spread * factor : effect.spread
    }))
}

type GridTrackSizing = NonNullable<GridTrackSize['minSizing']>

function scaleTrackSizes({ entries }: GridTrackSizes, factor: number): GridTrackSizes {
  const scaled = (sizing?: GridTrackSizing): GridTrackSizing | undefined =>
    sizing?.type === 'FIXED' && sizing.value !== undefined
      ? { ...sizing, value: sizing.value * factor }
      : sizing
  return {
    entries: entries?.map(({ id, trackSize }) => ({
      id,
      trackSize: trackSize && {
        minSizing: scaled(trackSize.minSizing),
        maxSizing: scaled(trackSize.maxSizing)
      }
    }))
  }
}

function scaleDistances(props: NodeChange, factor: number): void {
  for (const field of LAYOUT_DISTANCES) {
    const value = props[field]
    if (typeof value === 'number') props[field] = value * factor
  }
  for (const field of TRACK_SIZES) {
    const sizes = props[field]
    if (sizes) props[field] = scaleTrackSizes(sizes, factor)
  }
}

/**
 * The layers of the slot content this instance assigned itself. Figma saves that content at the
 * size it shows, the instance's scale included, unlike the component's own layers.
 */
function assignedContentLayers(
  root: InstanceOccurrence,
  source: NodeChange
): ReadonlySet<InstanceOccurrence> {
  const assignments = (source.componentPropAssignments ?? []) as ComponentPropAssignment[]
  const assigned = new Set(
    assignments.flatMap(({ value, varValue }) => {
      const content = assignedSlotContent(varValue?.value ?? value)
      return content ? [guidToString(content)] : []
    })
  )
  const layers = new Set<InstanceOccurrence>()
  if (assigned.size === 0) return layers
  for (const node of occurrences(root)) {
    if (node.slotContentId === undefined || !assigned.has(node.slotContentId)) continue
    for (const child of node.children) {
      for (const layer of occurrences(child)) layers.add(layer)
    }
  }
  return layers
}

/**
 * Expansion is in component space; an instance's own NodeChange distances are
 * already in placed space. Explicit path claims are applied before this stage,
 * and saved derived bounds afterwards. Nested expansions are normalized first.
 * Returns the layers it leaves as they are.
 */
export function applyInstanceLayoutScale(
  root: InstanceOccurrence,
  source: NodeChange
): ReadonlySet<InstanceOccurrence> {
  const factor = uniformScaleOf(source)
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('Invalid instance uniform scale')
  if (factor === 1) return new Set()
  const placed = assignedContentLayers(root, source)
  for (const node of occurrences(root)) {
    if (placed.has(node)) continue
    node.layoutScale = (node.layoutScale ?? 1) * factor
    for (const field of Object.keys(node.variableBindingScales ?? {})) {
      if (node.variableBindingScales && field !== 'opacity' && field !== 'rotation')
        node.variableBindingScales[field] *= factor
    }
    const props = node.properties
    scaleTextLayout(props, factor)
    scaleRawVisualProps(props, factor)
    scaleDistances(props, factor)
    // Outlines saved with the component are at its size; they follow the instance's scale
    // unless the saved derived ones, applied after this, replace them.
    if (props.type === 'VECTOR') growInheritedOutlineScale(node, factor, factor)
    if (props.size) props.size = { x: props.size.x * factor, y: props.size.y * factor }
    if (props.transform)
      props.transform = {
        ...props.transform,
        m02: props.transform.m02 * factor,
        m12: props.transform.m12 * factor
      }
    if (node.derivedSize)
      node.derivedSize = {
        x: node.derivedSize.x * factor,
        y: node.derivedSize.y * factor
      }
  }
  for (const field of SCALED_FIELDS) {
    const value = source[field]
    if (value !== undefined) Object.assign(root.properties, { [field]: structuredClone(value) })
  }
  return placed
}
