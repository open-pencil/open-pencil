import { convertStackSizing } from '#fig/node-change/convert'
import { savedStyleReference } from '#fig/node-change/style/detached'
import { TEXT_STYLE_FIELDS } from '#fig/node-change/style/lookup'
import {
  referencesVariable,
  VARIABLE_BINDING_FIELDS,
  VARIABLE_CONSUMPTION_MAPS,
  variableConsumptionEntries
} from '#fig/node-change/variable/bindings'
import { mergeVariableModeMaps, variableModeEntries } from '#fig/node-change/variable/maps'
import { omit, omitBy } from 'es-toolkit/object'
import { isEmptyObject, isEqual } from 'es-toolkit/predicate'

import type { GUID, Vector } from '@open-pencil/kiwi/fig'
import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import type { BoundPropertyClaim } from '../bindings/properties'
import type { PropertyLayer } from '../layers'
import { resizeFreeformOccurrence } from '../resize'
import { SCALED_FIELDS } from '../scale/layout'
import { sameGuid, type InterpreterIndex } from '../source-index'
import { uniformScaleOf } from '../types'
import type { InstanceOccurrence } from './types'

type Sources = InterpreterIndex['sources']

const REPLACED_PAINT_FIELDS = ['fillPaints', 'styleIdForFill'] as const

function modesNotCopiedFrom(holder: NodeChange, replaced: NodeChange | undefined) {
  const copied = replaced ? variableModeEntries(replaced) : []
  return variableModeEntries(holder).filter((entry) => !copied.some((copy) => isEqual(copy, entry)))
}

function modesKeptBySwap(
  source: NodeChange,
  replaced: NodeChange | undefined,
  replacement: NodeChange | undefined
): NodeChange {
  const own = modesNotCopiedFrom(source, replaced)
  if (own.length === 0) {
    return {}
  }
  const merged = mergeVariableModeMaps(replacement ?? {}, {
    variableModeBySetMap: { entries: own }
  })
  return { variableModeBySetMap: merged.variableModeBySetMap }
}

function swapsComponent(record: NodeChange, component: GUID | undefined): component is GUID {
  return (
    record.type === 'INSTANCE' && !!component && !sameGuid(record.symbolData?.symbolID, component)
  )
}

function recordIn(sources: Sources, id: GUID | undefined): NodeChange | undefined {
  return id ? sources.get(guidToString(id)) : undefined
}

export function modesWhereExpanded(
  sources: Sources,
  record: NodeChange,
  component: GUID | undefined
): NodeChange {
  if (!swapsComponent(record, component)) {
    return record
  }
  const replaced = recordIn(sources, record.symbolData?.symbolID)
  return modesKeptBySwap(record, replaced, recordIn(sources, component))
}

function withoutCopiedModes(claim: PropertyLayer, replaced: NodeChange | undefined) {
  const own = modesNotCopiedFrom(claim.props, replaced)
  const props = own.length
    ? { ...claim.props, variableModeBySetMap: { entries: own } }
    : omit(claim.props, ['variableModeBySetMap'])
  return isEmptyObject(props) ? [] : [{ ...claim, props }]
}

export function rootClaimsWhereExpanded(
  sources: Sources,
  record: NodeChange,
  component: GUID | undefined,
  claims: readonly PropertyLayer[],
  addressesRoot: (segment: GUID) => boolean
): readonly PropertyLayer[] {
  if (!swapsComponent(record, component)) {
    return claims
  }
  const replaced = recordIn(sources, record.symbolData?.symbolID)
  return claims.flatMap((claim) =>
    claim.path.length === 1 && addressesRoot(claim.path[0]) && claim.props.variableModeBySetMap
      ? withoutCopiedModes(claim, replaced)
      : [claim]
  )
}

function ownVariableEntries(source: NodeChange, replaced: NodeChange) {
  const inherited = variableConsumptionEntries(replaced)
  return variableConsumptionEntries(source).filter(
    (entry) => !inherited.some((copy) => isEqual(copy, entry))
  )
}

function boundSizeFields(
  replacement: NodeChange,
  placedEntries: readonly VariableConsumptionEntry[]
): Set<string | undefined> {
  const placedFields = new Set(placedEntries.map(({ variableField }) => variableField))
  return new Set(
    variableConsumptionEntries(replacement)
      .filter(({ variableData }) => referencesVariable(variableData?.dataType))
      .map(({ variableField }) => variableField)
      .filter((field) => !placedFields.has(field))
  )
}

function sizedByReplacement(
  source: NodeChange,
  replacement: NodeChange,
  placedEntries: readonly VariableConsumptionEntry[]
): NodeChange {
  const savedSize = source.size
  const replacementSize = replacement.size
  if (!savedSize || !replacementSize) {
    return source
  }
  const axesReplacementBinds = boundSizeFields(replacement, placedEntries)
  const scale = uniformScaleOf(source)
  return {
    ...source,
    size: {
      x: axesReplacementBinds.has(VARIABLE_BINDING_FIELDS.width)
        ? replacementSize.x * scale
        : savedSize.x,
      y: axesReplacementBinds.has(VARIABLE_BINDING_FIELDS.height)
        ? replacementSize.y * scale
        : savedSize.y
    }
  }
}

function swappedRootRecord(
  source: NodeChange,
  replaced: NodeChange | undefined,
  replacement: NodeChange
): NodeChange {
  const entries = replaced
    ? ownVariableEntries(source, replaced)
    : [...variableConsumptionEntries(source)]
  const repainted = omit(source, [...REPLACED_PAINT_FIELDS, 'variableModeBySetMap'])
  const withSwapModes = { ...repainted, ...modesKeptBySwap(source, replaced, replacement) }
  const placed = sizedByReplacement(withSwapModes, replacement, entries)
  if (!replaced) {
    return placed
  }
  const fields = omit(placed, VARIABLE_CONSUMPTION_MAPS)
  return entries.length ? { ...fields, parameterConsumptionMap: { entries } } : fields
}

/** Fields that place a layer in its parent, which an instance keeps whatever it shows. */
const PLACEMENT_FIELDS = new Set<string>([
  'guid',
  'parentIndex',
  'type',
  'phase',
  'name',
  'overrideKey',
  'symbolData',
  'transform',
  'size',
  'horizontalConstraint',
  'verticalConstraint',
  'stackPositioning',
  ...VARIABLE_CONSUMPTION_MAPS
])

const SCALED_LENGTHS = new Set<string>(SCALED_FIELDS)

/**
 * The record fields a variable binding gives a value, which the record saves as its fallback
 * (`bound_fields` in the Rust reader).
 */
const BOUND_FIELDS: Readonly<Record<string, readonly string[]>> = {
  CORNER_RADIUS: ['cornerRadius'],
  RECTANGLE_TOP_LEFT_CORNER_RADIUS: ['rectangleTopLeftCornerRadius'],
  RECTANGLE_TOP_RIGHT_CORNER_RADIUS: ['rectangleTopRightCornerRadius'],
  RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS: ['rectangleBottomLeftCornerRadius'],
  RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS: ['rectangleBottomRightCornerRadius'],
  STROKE_WEIGHT: ['strokeWeight'],
  BORDER_TOP_WEIGHT: ['borderTopWeight'],
  BORDER_BOTTOM_WEIGHT: ['borderBottomWeight'],
  BORDER_LEFT_WEIGHT: ['borderLeftWeight'],
  BORDER_RIGHT_WEIGHT: ['borderRightWeight'],
  STACK_SPACING: ['stackSpacing'],
  STACK_COUNTER_SPACING: ['stackCounterSpacing'],
  STACK_PADDING_LEFT: ['stackHorizontalPadding', 'stackPadding'],
  STACK_PADDING_TOP: ['stackVerticalPadding', 'stackPadding'],
  STACK_PADDING_RIGHT: ['stackPaddingRight'],
  STACK_PADDING_BOTTOM: ['stackPaddingBottom'],
  GRID_ROW_GAP: ['gridRowGap'],
  GRID_COLUMN_GAP: ['gridColumnGap'],
  MIN_WIDTH: ['minSize'],
  MIN_HEIGHT: ['minSize'],
  MAX_WIDTH: ['maxSize'],
  MAX_HEIGHT: ['maxSize'],
  VISIBLE: ['visible'],
  OPACITY: ['opacity'],
  TEXT_DATA: ['textData'],
  FONT_FAMILY: ['fontName'],
  FONT_STYLE: ['fontName'],
  FONT_SIZE: ['fontSize'],
  LETTER_SPACING: ['letterSpacing'],
  LINE_HEIGHT: ['lineHeight'],
  PARAGRAPH_SPACING: ['paragraphSpacing'],
  PARAGRAPH_INDENT: ['paragraphIndent']
}

const STYLE_REFERENCES = new Set([
  'styleIdForFill',
  'styleIdForStrokeFill',
  'styleIdForEffect',
  'styleIdForGrid',
  'styleIdForText'
])

/** The fields each style reference gives a layer, beside the fill, which a swap drops with it. */
const STYLE_VALUES: Record<string, readonly string[]> = {
  styleIdForStrokeFill: ['strokePaints'],
  styleIdForEffect: ['effects'],
  styleIdForGrid: ['layoutGrids'],
  styleIdForText: TEXT_STYLE_FIELDS
}

function placesLayer(field: string): boolean {
  return PLACEMENT_FIELDS.has(field) || field.startsWith('stackChild')
}

/**
 * Leaves out what a swapped record holds as the component it replaced has it: no edit, so the
 * replacement shows its own value there, as in Figma. A value a property binding gives stays, and
 * so does a length of a scaled record, which it saves in placed units rather than the component's,
 * a value of a style the record changed, which comes with that style whatever it equals, and the
 * value a binding the record keeps falls back to.
 */
function withoutUneditedCopies(
  placed: NodeChange,
  raw: NodeChange,
  replaced: NodeChange,
  bound: ReadonlySet<string>
): NodeChange {
  const scaled = uniformScaleOf(raw) !== 1
  // A reference to a deleted style is gone from both records; the ones they saved compare.
  const saved = (record: NodeChange, field: string) =>
    STYLE_REFERENCES.has(field) ? savedStyleReference(record, field) : Reflect.get(record, field)
  const copied = (value: unknown, field: string) =>
    !placesLayer(field) &&
    !bound.has(field) &&
    !(scaled && SCALED_LENGTHS.has(field)) &&
    isEqual(value, Reflect.get(raw, field)) &&
    isEqual(saved(raw, field), saved(replaced, field))
  const restyled = new Set(
    Object.entries(STYLE_VALUES).flatMap(([reference, fields]) => {
      const value: unknown = Reflect.get(placed, reference)
      return value !== undefined && !copied(value, reference) ? fields : []
    })
  )
  // A binding the record keeps falls back to the value it saved.
  const fallbacks = new Set(
    variableConsumptionEntries(placed).flatMap(
      ({ variableField }) => (variableField && BOUND_FIELDS[variableField]) || []
    )
  )
  return omitBy(
    placed,
    (value, field) => !restyled.has(field) && !fallbacks.has(field) && copied(value, field)
  )
}

interface ExpandedComponent {
  component: GUID
  properties: NodeChange
}

export function expandedComponentOf(
  base: InstanceOccurrence | null,
  effective: GUID | undefined
): ExpandedComponent | undefined {
  return base && effective ? { component: effective, properties: base.properties } : undefined
}

export function laidOutAround(
  record: NodeChange,
  expanded: ExpandedComponent | undefined
): boolean {
  return !expanded || sameGuid(record.symbolData?.symbolID, expanded.component)
}

export function placedRootRecord(
  sources: Sources,
  raw: NodeChange,
  source: NodeChange,
  expanded: ExpandedComponent | undefined,
  bindingClaims: readonly BoundPropertyClaim[]
): NodeChange {
  if (!expanded || source.type !== 'INSTANCE' || laidOutAround(raw, expanded)) {
    return source
  }
  const original = raw.symbolData?.symbolID
  const replaced = original && sources.get(guidToString(original))
  const placed = swappedRootRecord(source, replaced, expanded.properties)
  if (!replaced) {
    return placed
  }
  const bound = new Set<string>(bindingClaims.map((claim) => claim.field))
  return withoutUneditedCopies(placed, raw, replaced, bound)
}

type Axes = { x: boolean; y: boolean }

const NO_AXES: Axes = { x: false, y: false }

function huggedAxes(layer: NodeChange): Axes {
  const { layoutMode, primaryAxisSizing, counterAxisSizing } = convertStackSizing(layer)
  if (layoutMode !== 'HORIZONTAL' && layoutMode !== 'VERTICAL') {
    return NO_AXES
  }
  const [width, height] =
    layoutMode === 'HORIZONTAL'
      ? [primaryAxisSizing, counterAxisSizing]
      : [counterAxisSizing, primaryAxisSizing]
  return { x: width === 'HUG', y: height === 'HUG' }
}

function filledAxes(layer: NodeChange, direction: NodeChange['stackMode']): Axes {
  if (
    layer.stackPositioning === 'ABSOLUTE' ||
    (direction !== 'HORIZONTAL' && direction !== 'VERTICAL')
  ) {
    return NO_AXES
  }
  const grows = (layer.stackChildPrimaryGrow ?? 0) > 0
  const stretches = layer.stackChildAlignSelf === 'STRETCH'
  return direction === 'HORIZONTAL' ? { x: grows, y: stretches } : { x: stretches, y: grows }
}

/**
 * A swapped layer whose size waits for the owner that chose its replacement: that owner's
 * claims, which apply after the layer is built, can make it fill, fix or hug.
 */
export interface SwappedFit {
  readonly occurrence: InstanceOccurrence
  /** The rank of the owner that chose the replacement, its parent's at most. */
  readonly ownerRank: number
  /** The replacement's size, at the layer's scale. */
  replacementSize: Vector
  /** The size fields the swapped record binds to variables of its own. */
  readonly ownBound: ReadonlySet<string | undefined>
  /** The size the layer had once laid out, at its owners' scale: one an owner's claim changed. */
  laidOutAt: Vector
  /** The size the layer's own layers are placed for. */
  childrenAt: Vector
}

export function swappedFit(
  sources: Sources,
  raw: NodeChange,
  source: NodeChange,
  occurrence: InstanceOccurrence,
  expanded: ExpandedComponent | undefined,
  ownerRank: number
): SwappedFit | undefined {
  const replacementSize = expanded?.properties.size
  const laidOutAt = occurrence.properties.size
  if (
    source.type !== 'INSTANCE' ||
    laidOutAround(raw, expanded) ||
    !replacementSize ||
    !laidOutAt
  ) {
    return undefined
  }
  const replaced = recordIn(sources, raw.symbolData?.symbolID)
  const entries = replaced
    ? ownVariableEntries(source, replaced)
    : variableConsumptionEntries(source)
  const scale = uniformScaleOf(source)
  return {
    occurrence,
    ownerRank,
    replacementSize: { x: replacementSize.x * scale, y: replacementSize.y * scale },
    ownBound: new Set(entries.map(({ variableField }) => variableField)),
    laidOutAt: structuredClone(laidOutAt),
    childrenAt: structuredClone(laidOutAt)
  }
}

/**
 * Run an owner's geometry step over the layers waiting for their fit, and follow it: a step that
 * resizes a layer resizes its own layers with it. A scale also rescales what the fit compares,
 * since it changes no owner's choice; a resize by constraints leaves the layer as an owner sized it.
 */
export function followWaitingFits(
  fits: readonly SwappedFit[],
  step: () => void,
  { scales }: { scales: boolean }
): void {
  const before = fits.map(({ occurrence }) => occurrence.properties.size)
  step()
  fits.forEach((fit, at) => {
    const from = before[at]
    const to = fit.occurrence.properties.size
    if (!from || !to || (from.x === to.x && from.y === to.y)) return
    const follow = ({ x, y }: Vector): Vector => ({
      x: from.x > 0 ? (x * to.x) / from.x : x,
      y: from.y > 0 ? (y * to.y) / from.y : y
    })
    fit.childrenAt = follow(fit.childrenAt)
    if (!scales) return
    fit.laidOutAt = follow(fit.laidOutAt)
    fit.replacementSize = follow(fit.replacementSize)
  })
}

/**
 * Size a swapped layer once its owners' claims are in: on an axis it hugs, does not fill in its
 * parent, binds to no variable of its own and keeps no size an owner saved, it takes its
 * replacement's size, as Figma lays it out; its own layers follow by their constraints.
 */
export function fitSwappedLayer(fit: SwappedFit, parent: InstanceOccurrence | undefined): void {
  const { occurrence, replacementSize, ownBound, laidOutAt, childrenAt } = fit
  const props = occurrence.properties
  const current = props.size ?? laidOutAt
  const hugged = huggedAxes(props)
  const filled = filledAxes(props, parent?.properties.stackMode)
  const takes = (axis: 'x' | 'y', field: string) =>
    hugged[axis] && !filled[axis] && !ownBound.has(field) && current[axis] === laidOutAt[axis]
  const size = {
    x: takes('x', VARIABLE_BINDING_FIELDS.width) ? replacementSize.x : current.x,
    y: takes('y', VARIABLE_BINDING_FIELDS.height) ? replacementSize.y : current.y
  }
  resizeFreeformOccurrence(occurrence, childrenAt, size)
  props.size = size
}
