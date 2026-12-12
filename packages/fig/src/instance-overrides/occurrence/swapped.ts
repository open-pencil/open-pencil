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
import { compact } from 'es-toolkit/array'
import { omit, omitBy, pick, pickBy } from 'es-toolkit/object'
import { isEmptyObject, isEqual } from 'es-toolkit/predicate'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import type { BoundPropertyClaim } from '../bindings/properties'
import type { PropertyLayer } from '../layers'
import { SCALED_FIELDS } from '../scale/layout'
import { readOverrideKey, sameGuid, type InterpreterIndex } from '../source-index'
import { symbolOverridesOf, uniformScaleOf } from '../types'
import type { RootResolution } from './root'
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
  ownBound: ReadonlySet<string | undefined>
): Set<string | undefined> {
  return new Set(
    variableConsumptionEntries(replacement)
      .filter(({ variableData }) => referencesVariable(variableData?.dataType))
      .map(({ variableField }) => variableField)
      .filter((field) => !ownBound.has(field))
  )
}

const STACK_SIZING_FIELDS = ['stackMode', 'stackPrimarySizing', 'stackCounterSizing'] as const

function stackSizingAfterSwap(
  source: NodeChange,
  replaced: NodeChange | undefined,
  replacement: NodeChange,
  swapper: NodeChange
): NodeChange {
  const edits = pickBy(
    pick(source, STACK_SIZING_FIELDS),
    (value, field) => !(replaced && isEqual(value, replaced[field]))
  )
  return {
    ...pick(replacement, STACK_SIZING_FIELDS),
    ...edits,
    ...pick(swapper, STACK_SIZING_FIELDS)
  }
}

function huggedAxes(layout: NodeChange): { x: boolean; y: boolean } {
  const { layoutMode, primaryAxisSizing, counterAxisSizing } = convertStackSizing(layout)
  if (layoutMode !== 'HORIZONTAL' && layoutMode !== 'VERTICAL') {
    return { x: false, y: false }
  }
  const [width, height] =
    layoutMode === 'HORIZONTAL'
      ? [primaryAxisSizing, counterAxisSizing]
      : [counterAxisSizing, primaryAxisSizing]
  return { x: width === 'HUG', y: height === 'HUG' }
}

function filledAxes(
  placement: NodeChange,
  direction: NodeChange['stackMode']
): { x: boolean; y: boolean } {
  if (
    placement.stackPositioning === 'ABSOLUTE' ||
    (direction !== 'HORIZONTAL' && direction !== 'VERTICAL')
  ) {
    return { x: false, y: false }
  }
  const grows = (placement.stackChildPrimaryGrow ?? 0) > 0
  const stretches = placement.stackChildAlignSelf === 'STRETCH'
  return direction === 'HORIZONTAL' ? { x: grows, y: stretches } : { x: stretches, y: grows }
}

interface SwapperOverrides {
  layer: NodeChange
  parentMode: NodeChange['stackMode']
}

const NO_SWAPPER_OVERRIDES: SwapperOverrides = { layer: {}, parentMode: undefined }

function overridesAt(owner: NodeChange, path: readonly GUID[]): NodeChange {
  const sameGuids = (guids: readonly GUID[] | undefined) =>
    guids?.length === path.length && guids.every((segment, at) => sameGuid(segment, path[at]))
  return Object.assign(
    {},
    ...symbolOverridesOf(owner)
      .filter(({ guidPath }) => sameGuids(guidPath?.guids))
      .map((override) => omit(override, ['guidPath', 'overriddenSymbolID']))
  )
}

function swapperOverrides(
  sources: Sources,
  swap: SwapDeclaration | undefined,
  parent: NodeChange | undefined
): SwapperOverrides {
  const owner = swap && sources.get(swap.ownerId)
  if (!swap || !owner) {
    return NO_SWAPPER_OVERRIDES
  }
  return {
    layer: overridesAt(owner, swap.path),
    parentMode: parentModeOverride(owner, swap.path.slice(0, -1), parent)
  }
}

function parentModeOverride(
  owner: NodeChange,
  instancePath: readonly GUID[],
  parent: NodeChange | undefined
): NodeChange['stackMode'] {
  if (parent?.type === 'SYMBOL') {
    return (instancePath.length ? overridesAt(owner, instancePath) : owner).stackMode
  }
  return compact([parent?.guid, readOverrideKey(parent?.overrideKey)])
    .map((key) => overridesAt(owner, [...instancePath, key]).stackMode)
    .find((mode) => mode !== undefined)
}

function sizedByReplacement(
  source: NodeChange,
  parent: NodeChange | undefined,
  swapper: SwapperOverrides,
  replaced: NodeChange | undefined,
  replacement: NodeChange,
  placedEntries: readonly VariableConsumptionEntry[]
): NodeChange {
  const savedSize = source.size
  const replacementSize = replacement.size
  if (!savedSize || !replacementSize) {
    return source
  }
  const ownBound = new Set(placedEntries.map(({ variableField }) => variableField))
  const axesReplacementBinds = boundSizeFields(replacement, ownBound)
  const hugged = huggedAxes(stackSizingAfterSwap(source, replaced, replacement, swapper.layer))
  const filled = filledAxes(
    { ...source, ...swapper.layer },
    swapper.parentMode ?? parent?.stackMode
  )
  const takesHug = (axis: 'x' | 'y', field: string) =>
    hugged[axis] && !filled[axis] && !ownBound.has(field)
  const takesReplacement = (axis: 'x' | 'y', field: string) =>
    axesReplacementBinds.has(field) || takesHug(axis, field)
  const scale = uniformScaleOf(source)
  return {
    ...source,
    size: {
      x: takesReplacement('x', VARIABLE_BINDING_FIELDS.width)
        ? replacementSize.x * scale
        : savedSize.x,
      y: takesReplacement('y', VARIABLE_BINDING_FIELDS.height)
        ? replacementSize.y * scale
        : savedSize.y
    }
  }
}

function swappedRootRecord(
  source: NodeChange,
  parent: NodeChange | undefined,
  swapper: SwapperOverrides,
  replaced: NodeChange | undefined,
  replacement: NodeChange
): NodeChange {
  const entries = replaced
    ? ownVariableEntries(source, replaced)
    : [...variableConsumptionEntries(source)]
  const repainted = omit(source, [...REPLACED_PAINT_FIELDS, 'variableModeBySetMap'])
  const withSwapModes = { ...repainted, ...modesKeptBySwap(source, replaced, replacement) }
  const placed = sizedByReplacement(withSwapModes, parent, swapper, replaced, replacement, entries)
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

interface SwapDeclaration {
  ownerId: string
  path: readonly GUID[]
}

interface ExpandedComponent {
  component: GUID
  properties: NodeChange
  swap: SwapDeclaration | undefined
}

export function expandedComponentOf(
  base: InstanceOccurrence | null,
  { effective, swappedBy, swapPath }: RootResolution
): ExpandedComponent | undefined {
  if (!base || !effective) {
    return undefined
  }
  const swap = swappedBy && swapPath ? { ownerId: swappedBy.id, path: swapPath } : undefined
  return { component: effective, properties: base.properties, swap }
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
  const parent = recordIn(sources, raw.parentIndex?.guid)
  const swapper = swapperOverrides(sources, expanded.swap, parent)
  const placed = swappedRootRecord(source, parent, swapper, replaced, expanded.properties)
  if (!replaced) {
    return placed
  }
  const bound = new Set<string>(bindingClaims.map((claim) => claim.field))
  return withoutUneditedCopies(placed, raw, replaced, bound)
}
