import { effectiveFigmaRawNodeFields } from '#fig/source-metadata'
import { isPlainObject } from 'es-toolkit'
import { uniqBy } from 'es-toolkit/array'
import { invert } from 'es-toolkit/object'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { Effect as KiwiEffect, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import { guidToString, stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type {
  SceneNode,
  SceneGraph,
  TextBindableField,
  TextBoundVariables,
  Variable,
  VariableType
} from '@open-pencil/scene-graph'
import { boundNumberValue, isNumericVariableBindingField } from '@open-pencil/scene-graph/variables'

import { cloneRecord } from '../clone'
import { effectBindingScalesFromKiwi } from './effects'
import {
  linearVariableExpression,
  multipliedVariableData,
  staticVariableData,
  visitVariableReferences
} from './expression'
import { mergeVariableModeMaps } from './maps'

export const VARIABLE_BINDING_FIELDS: Record<string, string> = {
  cornerRadius: 'CORNER_RADIUS',
  topLeftRadius: 'RECTANGLE_TOP_LEFT_CORNER_RADIUS',
  topRightRadius: 'RECTANGLE_TOP_RIGHT_CORNER_RADIUS',
  bottomLeftRadius: 'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS',
  bottomRightRadius: 'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS',
  strokeWeight: 'STROKE_WEIGHT',
  borderTopWeight: 'BORDER_TOP_WEIGHT',
  borderBottomWeight: 'BORDER_BOTTOM_WEIGHT',
  borderLeftWeight: 'BORDER_LEFT_WEIGHT',
  borderRightWeight: 'BORDER_RIGHT_WEIGHT',
  itemSpacing: 'STACK_SPACING',
  paddingLeft: 'STACK_PADDING_LEFT',
  paddingTop: 'STACK_PADDING_TOP',
  paddingRight: 'STACK_PADDING_RIGHT',
  paddingBottom: 'STACK_PADDING_BOTTOM',
  counterAxisSpacing: 'STACK_COUNTER_SPACING',
  gridRowGap: 'GRID_ROW_GAP',
  gridColumnGap: 'GRID_COLUMN_GAP',
  text: 'TEXT_DATA',
  visible: 'VISIBLE',
  opacity: 'OPACITY',
  width: 'WIDTH',
  height: 'HEIGHT',
  minWidth: 'MIN_WIDTH',
  maxWidth: 'MAX_WIDTH',
  minHeight: 'MIN_HEIGHT',
  maxHeight: 'MAX_HEIGHT',
  x: 'X_POSITION',
  y: 'Y_POSITION',
  rotation: 'ROTATION',
  fontSize: 'FONT_SIZE',
  letterSpacing: 'LETTER_SPACING',
  lineHeight: 'LINE_HEIGHT',
  fontFamily: 'FONT_FAMILY',
  fontStyle: 'FONT_STYLE'
}

/**
 * Kiwi's field for each binding a text style's record holds beyond a layer's. Figma writes a face
 * bound by weight as FONT_STYLE too, to a number variable, which tells the two apart.
 */
const FACE_FIELDS: ReadonlySet<string> = new Set(['fontStyle', 'fontWeight'])

const TEXT_STYLE_BINDING_FIELDS: Readonly<Record<string, string>> = {
  fontStyle: 'FONT_STYLE',
  fontWeight: 'FONT_STYLE',
  paragraphSpacing: 'PARAGRAPH_SPACING',
  paragraphIndent: 'PARAGRAPH_INDENT'
}

/** Whether a FONT_STYLE entry binds a weight, a number, rather than a style's name. */
function bindsWeight({ variableData: data }: VariableConsumptionEntry): boolean {
  return data?.resolvedDataType === 'FLOAT' || data?.value?.fontStyleValue?.asFloat !== undefined
}

/** The text style field a record's entry binds where a layer's table has none. */
function textStyleBindingField(entry: VariableConsumptionEntry): string | undefined {
  if (entry.variableField === 'FONT_STYLE') return bindsWeight(entry) ? 'fontWeight' : 'fontStyle'
  if (entry.variableField === 'PARAGRAPH_SPACING') return 'paragraphSpacing'
  if (entry.variableField === 'PARAGRAPH_INDENT') return 'paragraphIndent'
  return undefined
}

/**
 * The scene fields a record's entry speaks for: a layer's field, and for a text style the face
 * and paragraph fields too. FONT_STYLE stands for the face whether bound by style or by weight.
 */
export function consumptionEntryFields(
  entry: VariableConsumptionEntry,
  textStyle: boolean
): string[] {
  if (textStyle && entry.variableField === 'FONT_STYLE') return ['fontStyle', 'fontWeight']
  const field = entry.variableField && VARIABLE_BINDING_FIELDS_INVERSE[entry.variableField]
  if (field) return [field]
  if (!textStyle) return []
  const styleField = textStyleBindingField(entry)
  return styleField ? [styleField] : []
}

/** A text style record's binding that a layer's table does not read, by variable ID. */
export function resolveTextStyleConsumptionEntry(
  entry: VariableConsumptionEntry
): { field: string; variableId: string } | undefined {
  const field = textStyleBindingField(entry)
  const guid = field ? linearVariableExpression(entry.variableData)?.reference?.guid : undefined
  return field && guid ? { field, variableId: guidToString(guid) } : undefined
}

export const VARIABLE_BINDING_FIELDS_INVERSE: Record<string, string> = Object.fromEntries(
  Object.entries(VARIABLE_BINDING_FIELDS).map(([field, kiwiField]) => [kiwiField, field])
)

export const VARIABLE_CONSUMPTION_MAPS = [
  'variableConsumptionMap',
  'parameterConsumptionMap'
] as const

export interface VariableConsumptionSource extends Record<string, unknown> {
  variableConsumptionMap?: { entries?: VariableConsumptionEntry[] }
  parameterConsumptionMap?: unknown
}

/** Modern parameter entries follow legacy entries and can explicitly clear them. */
/**
 * A bound opacity is authored as a percentage and stored as a unit fraction, so every
 * conversion between the two forms goes through this factor.
 */
const OPACITY_UNIT_PER_PERCENT = 0.01

/** Only an alias, a font style wrapping one, or an expression carries a reference to resolve. */
export function referencesVariable(data: VariableConsumptionEntry['variableData']): boolean {
  const face = data?.dataType === 'FONT_STYLE' ? data.value?.fontStyleValue : undefined
  if (face) return [face.asString, face.asFloat].some((bound) => bound?.dataType === 'ALIAS')
  return data?.dataType === 'ALIAS' || data?.dataType === 'EXPRESSION'
}

/** Stands for a consumption map a record leaves out, as a cache key. */
const NO_MAP = {}

function cacheKey(map: unknown): object {
  return typeof map === 'object' && map !== null ? map : NO_MAP
}

/**
 * Each pair of consumption maps' entries, by the maps: a layer's reader asks for the same record's
 * entries several times, and maps are replaced, never edited in place.
 */
const consumptionEntries = new WeakMap<
  object,
  WeakMap<object, readonly VariableConsumptionEntry[]>
>()

export function variableConsumptionEntries(
  node: VariableConsumptionSource
): readonly VariableConsumptionEntry[] {
  const variables = cacheKey(node.variableConsumptionMap)
  const parameters = cacheKey(node.parameterConsumptionMap)
  let byParameters = consumptionEntries.get(variables)
  const known = byParameters?.get(parameters)
  if (known) return known
  const entries = readConsumptionEntries(node)
  if (!byParameters) consumptionEntries.set(variables, (byParameters = new WeakMap()))
  byParameters.set(parameters, entries)
  return entries
}

function readConsumptionEntries(node: VariableConsumptionSource): VariableConsumptionEntry[] {
  const parameters = node.parameterConsumptionMap as
    | { entries?: VariableConsumptionEntry[] }
    | undefined
  const fields = new Map<string, VariableConsumptionEntry>()
  const unkeyed: VariableConsumptionEntry[] = []
  for (const entry of [
    ...(node.variableConsumptionMap?.entries ?? []),
    ...(parameters?.entries ?? [])
  ]) {
    if (entry.variableField) fields.set(entry.variableField, entry)
    else unkeyed.push(entry)
  }
  return [...unkeyed, ...fields.values()]
}

/**
 * `base`'s entries with `patch`'s laid over them, a field's later entry taking its earlier one's
 * place; `undefined` when `patch` has none.
 */
function mergedVariableConsumptionEntries(
  base: VariableConsumptionSource,
  patch: VariableConsumptionSource
): VariableConsumptionEntry[] | undefined {
  const incoming = variableConsumptionEntries(patch)
  if (incoming.length === 0) return undefined
  const entries: VariableConsumptionEntry[] = []
  const byField = new Map<string, number>()
  for (const entry of [...variableConsumptionEntries(base), ...incoming]) {
    const at = entry.variableField ? byField.get(entry.variableField) : undefined
    if (at !== undefined) {
      entries[at] = entry
      continue
    }
    if (entry.variableField) byField.set(entry.variableField, entries.length)
    entries.push(entry)
  }
  return entries
}

/** `base`'s consumption map with `patch`'s entries laid over it, each entry a copy. */
export function mergeVariableConsumptionMaps(
  base: VariableConsumptionSource,
  patch: VariableConsumptionSource
): Record<string, unknown> {
  const entries = mergedVariableConsumptionEntries(base, patch)
  // VariableDataMap carries nothing but its entries, so the merged list is the whole map.
  return entries
    ? { parameterConsumptionMap: { entries: entries.map((entry) => cloneRecord(entry)) } }
    : {}
}

/**
 * `mergeVariableConsumptionMaps` for a layer the reader builds, sharing the entries rather than
 * copying them: the reader replaces entries and never changes one in place.
 */
export function shareVariableConsumptionMaps(
  base: VariableConsumptionSource,
  patch: VariableConsumptionSource
): Record<string, unknown> {
  const entries = mergedVariableConsumptionEntries(base, patch)
  return entries ? { parameterConsumptionMap: { entries } } : {}
}

export function claimedVariableMaps(
  layer: VariableConsumptionSource,
  claim: VariableConsumptionSource
): Record<string, unknown> {
  return { ...shareVariableConsumptionMaps(layer, claim), ...mergeVariableModeMaps(layer, claim) }
}

const VARIABLE_TYPES = [
  'COLOR',
  'FLOAT',
  'STRING',
  'BOOLEAN'
] as const satisfies readonly VariableType[]

function isVariableType(type: string | undefined): type is VariableType {
  return VARIABLE_TYPES.some((known) => known === type)
}

export function entryNamesVariable(entry: VariableConsumptionEntry, variableId: string): boolean {
  let named = false
  visitVariableReferences(entry.variableData, (reference) => {
    named ||= reference.guid !== undefined && guidToString(reference.guid) === variableId
  })
  return named
}

function archivedVariableType(
  sources: readonly VariableConsumptionSource[],
  variableId: string
): VariableType | undefined {
  const types: Array<string | undefined> = []
  const collect = (reference: { guid?: GUID }, data: { resolvedDataType?: string }) => {
    if (reference.guid !== undefined && guidToString(reference.guid) === variableId) {
      types.push(data.resolvedDataType)
    }
  }
  for (const source of sources) {
    for (const entry of variableConsumptionEntries(source)) {
      visitVariableReferences(entry.variableData, collect)
    }
  }
  return types.find(isVariableType)
}

function singleTypeOfField(field: string): VariableType | undefined {
  if (isNumericVariableBindingField(field)) {
    return 'FLOAT'
  }
  if (field === 'fontFamily' || field === 'fontStyle') {
    return 'STRING'
  }
  return undefined
}

function boundVariable(
  node: SceneNode,
  field: string,
  variableId: string,
  graph: SceneGraph
): Pick<Variable, 'id' | 'type'> | undefined {
  const held = graph.variables.get(variableId)
  if (held) {
    return held
  }
  const type =
    archivedVariableType([effectiveFigmaRawNodeFields(node)], variableId) ??
    singleTypeOfField(field)
  return type && { id: variableId, type }
}

export function variableBindingEntry(
  field: string,
  node: SceneNode,
  graph: SceneGraph,
  ids?: Map<string, GUID>,
  multiplier = 1,
  expression = false
): VariableConsumptionEntry | undefined {
  const variableField = VARIABLE_BINDING_FIELDS[field]
  if (!variableField) {
    return undefined
  }
  const variableId = node.boundVariables[field]
  if (!variableId) {
    return { variableField }
  }
  const variable = boundVariable(node, field, variableId, graph)
  return variable && consumptionEntry(variableField, variable, graph, ids, multiplier, expression)
}

/** Kiwi's field for each text field a range of characters binds, where Kiwi has one. */
export const TEXT_RUN_BINDING_FIELDS = {
  fontFamily: 'FONT_FAMILY',
  fontStyle: 'FONT_STYLE',
  fontSize: 'FONT_SIZE',
  letterSpacing: 'LETTER_SPACING',
  lineHeight: 'LINE_HEIGHT',
  paragraphSpacing: 'PARAGRAPH_SPACING',
  paragraphIndent: 'PARAGRAPH_INDENT'
} as const satisfies Partial<Record<TextBindableField, string>>

const TEXT_RUN_BINDING_FIELDS_INVERSE: Partial<Record<string, TextBindableField>> =
  invert(TEXT_RUN_BINDING_FIELDS)

/** The entries a range of characters' bindings are written with, in its style override. */
/** The type each text run field's variable holds; a face bound by weight shows in the record. */
const TEXT_RUN_FIELD_TYPES: Readonly<Record<keyof typeof TEXT_RUN_BINDING_FIELDS, VariableType>> = {
  fontFamily: 'STRING',
  fontStyle: 'STRING',
  fontSize: 'FLOAT',
  letterSpacing: 'FLOAT',
  lineHeight: 'FLOAT',
  paragraphSpacing: 'FLOAT',
  paragraphIndent: 'FLOAT'
}

export function isTextRunBindingField(
  field: string
): field is keyof typeof TEXT_RUN_BINDING_FIELDS {
  return Object.hasOwn(TEXT_RUN_BINDING_FIELDS, field)
}

/**
 * The style overrides of the text a layer was read with. They stay in its record after the text
 * is rewritten, and name the type of each variable its ranges bound.
 */
function savedTextRuns(node: SceneNode): VariableConsumptionSource[] {
  const textData = node.source.fig.rawNodeFields.textData
  const table = isPlainObject(textData) ? textData.styleOverrideTable : undefined
  return Array.isArray(table) ? table.filter(isPlainObject) : []
}

/**
 * A range's bindings as Figma writes them. A variable the file does not hold, such as one of a
 * library, keeps its binding with the type the record saved or the field holds.
 */
export function textRunVariableEntries(
  node: SceneNode,
  bound: TextBoundVariables,
  graph: SceneGraph,
  ids?: Map<string, GUID>
): VariableConsumptionEntry[] {
  return Object.entries(bound).flatMap(([field, variableId]) => {
    if (!variableId || !isTextRunBindingField(field)) return []
    const variable = graph.variables.get(variableId) ?? {
      id: variableId,
      type: archivedVariableType(savedTextRuns(node), variableId) ?? TEXT_RUN_FIELD_TYPES[field]
    }
    return [consumptionEntry(TEXT_RUN_BINDING_FIELDS[field], variable, graph, ids)]
  })
}

/** The text fields a style override binds, by variable ID. */
export function textRunVariableBindings(override: VariableConsumptionSource): TextBoundVariables {
  const bound: TextBoundVariables = {}
  for (const entry of variableConsumptionEntries(override)) {
    const field = entry.variableField && TEXT_RUN_BINDING_FIELDS_INVERSE[entry.variableField]
    const guid = field ? linearVariableExpression(entry.variableData)?.reference?.guid : undefined
    if (field && guid) bound[field] = guidToString(guid)
  }
  return bound
}

/**
 * How a record names a variable it uses, as Figma writes it: a library variable by its key,
 * even where the file holds a copy of it, and a local one by its record.
 */
export function variableAlias(
  graph: SceneGraph,
  variableId: string,
  ids?: ReadonlyMap<string, GUID>
): { guid: GUID } | { assetRef: { key: string; version?: string } } {
  const variable = graph.variables.get(variableId)
  if (variable?.key) {
    return {
      assetRef: { key: variable.key, ...(variable.version ? { version: variable.version } : {}) }
    }
  }
  return { guid: ids?.get(variableId) ?? stringToGuid(variableId) }
}

function consumptionEntry(
  variableField: string,
  variable: Pick<Variable, 'id' | 'type'>,
  graph: SceneGraph,
  ids?: Map<string, GUID>,
  multiplier = 1,
  expression = false
): VariableConsumptionEntry {
  if (!Number.isFinite(multiplier)) throw new Error('Non-finite variable binding multiplier')
  const alias = {
    dataType: 'ALIAS',
    resolvedDataType: variable.type,
    value: { alias: variableAlias(graph, variable.id, ids) }
  }
  if (variableField === 'FONT_STYLE') {
    // Figma wraps a face's variable: a style's name as a string, a weight as a number.
    const fontStyleValue = variable.type === 'FLOAT' ? { asFloat: alias } : { asString: alias }
    return {
      variableField,
      variableData: {
        dataType: 'FONT_STYLE',
        resolvedDataType: 'FONT_STYLE',
        value: { fontStyleValue }
      }
    }
  }
  // Figma's layer panel tests a variable bound to visibility with IS_TRUTHY, and writes a number
  // or boolean bound to text content as STRINGIFY.
  let conversion: 'IS_TRUTHY' | 'STRINGIFY' | undefined
  if (variableField === 'VISIBLE') conversion = 'IS_TRUTHY'
  else if (variableField === 'TEXT_DATA' && variable.type !== 'STRING') conversion = 'STRINGIFY'
  if (conversion) {
    return {
      variableField,
      variableData: {
        dataType: 'EXPRESSION',
        resolvedDataType: conversion === 'IS_TRUTHY' ? 'BOOLEAN' : 'STRING',
        value: {
          expressionValue: { expressionFunction: conversion, expressionArguments: [alias] }
        }
      }
    }
  }
  if (variable.type !== 'FLOAT' || (!expression && multiplier === 1))
    return { variableField, variableData: alias }
  return { variableField, variableData: multipliedVariableData(alias, multiplier) }
}

function numericBindingUnit(field: string, distanceScale: number): number {
  if (field === 'opacity') return OPACITY_UNIT_PER_PERCENT
  if (field === 'rotation') return 1
  return distanceScale
}

export function overrideVariableBindingEntry(
  field: string,
  target: SceneNode,
  owner: SceneNode,
  graph: SceneGraph,
  ids?: Map<string, GUID>
): VariableConsumptionEntry | undefined {
  const units = numericBindingUnit(field, owner.componentScale)
  const multiplier =
    target.variableBindingScales[field] === undefined
      ? 1
      : target.variableBindingScales[field] / units
  return variableBindingEntry(field, target, graph, ids, multiplier)
}

export function exportedVariableConsumptionEntries(
  node: SceneNode,
  graph: SceneGraph,
  ids?: Map<string, GUID>
): VariableConsumptionEntry[] {
  const textStyle = node.sharedStyleType === 'TEXT'
  const fields = new Set(Object.keys(node.boundVariables))
  // A field the saved record binds and the layer no longer does gets an entry that clears it.
  for (const entry of variableConsumptionEntries(effectiveFigmaRawNodeFields(node))) {
    if (!referencesVariable(entry.variableData)) continue
    for (const field of consumptionEntryFields(entry, textStyle)) fields.add(field)
  }
  const entries = [...fields].flatMap((field) => {
    const styleField = textStyle ? TEXT_STYLE_BINDING_FIELDS[field] : undefined
    if (styleField) {
      // One FONT_STYLE entry holds the face, bound by weight or by style.
      const face = 'fontWeight' in node.boundVariables ? 'fontWeight' : 'fontStyle'
      const boundField = FACE_FIELDS.has(field) ? face : field
      const variableId = node.boundVariables[boundField]
      if (!variableId) return [{ variableField: styleField }]
      const variable = boundVariable(node, boundField, variableId, graph)
      return variable ? [consumptionEntry(styleField, variable, graph, ids)] : []
    }
    const multiplier =
      (node.variableBindingScales[field] ?? 1) /
      (field === 'opacity' ? OPACITY_UNIT_PER_PERCENT : 1)
    const entry = variableBindingEntry(
      field,
      node,
      graph,
      ids,
      multiplier,
      node.type === 'INSTANCE' && node.componentScale !== 1
    )
    return entry ? [entry] : []
  })
  return uniqBy(entries, (entry) => entry.variableField)
}

export interface ResolvedVariableConsumption {
  field: string
  variableId: string
  multiplier: number
}

export function resolveVariableConsumptionEntry(
  entry: VariableConsumptionEntry
): ResolvedVariableConsumption | undefined {
  const field = entry.variableField
    ? VARIABLE_BINDING_FIELDS_INVERSE[entry.variableField]
    : undefined
  if (!field) return undefined
  const data = staticVariableData(entry.variableData)
  const expression = linearVariableExpression(data)
  if (data?.value?.expressionValue && !expression?.reference)
    throw new Error('Variable expression must contain one alias')
  const guid = expression?.reference?.guid
  return guid
    ? { field, variableId: guidToString(guid), multiplier: expression.multiplier }
    : undefined
}

export function sourceVariableBindingScales(
  source: VariableConsumptionSource & { effects?: readonly KiwiEffect[] }
): Record<string, number> {
  const scales: Record<string, number> = {}
  for (const entry of variableConsumptionEntries(source)) {
    const binding = resolveVariableConsumptionEntry(entry)
    if (binding && isNumericVariableBindingField(binding.field)) {
      scales[binding.field] =
        binding.multiplier * (binding.field === 'opacity' ? OPACITY_UNIT_PER_PERCENT : 1)
    }
  }
  return { ...scales, ...effectBindingScalesFromKiwi(source.effects) }
}

/** Omit identity conversions: most unscaled scopes need only percentage opacity units. */
export function numericVariableAssignmentScales(layoutScale = 1): Record<string, number> {
  if (layoutScale === 1) return {}
  return Object.fromEntries(
    Object.entries(numericVariableBindingScales(VARIABLE_BINDING_FIELDS, layoutScale)).filter(
      ([, scale]) => scale !== 1
    )
  )
}

/** Translate Figma numeric bindings into persistent scene-unit conversions. */
export function numericVariableBindingScales(
  bindings: Record<string, string>,
  layoutScale: number,
  declarationScales: Partial<Record<string, number>> = {}
): Record<string, number> {
  const scales: Record<string, number> = {}
  for (const field of Object.keys(bindings)) {
    if (!isNumericVariableBindingField(field)) continue
    scales[field] = declarationScales[field] ?? numericBindingUnit(field, layoutScale)
  }
  return scales
}

export function resolvedNumericBindingUpdate(
  field: string,
  value: number
): Partial<SceneNode> | undefined {
  if (field === 'opacity')
    return { opacity: Math.max(0, Math.min(1, value * OPACITY_UNIT_PER_PERCENT)) }
  return isNumericVariableBindingField(field)
    ? { [field]: boundNumberValue(field, value) }
    : undefined
}
