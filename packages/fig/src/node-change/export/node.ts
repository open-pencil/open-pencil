import { variantSet } from '#fig/document/component/links'
import type { ComponentPropDef, DerivedSymbolOverride } from '#fig/instance-overrides/types'
import { effectiveFigmaRawNodeFields, effectiveFigmaSourcePayload } from '#fig/source-metadata'
/* eslint-disable max-lines */
import { compact } from 'es-toolkit/array'

import type { Effect as KiwiEffect, NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type {
  ComponentPropertyDefinition,
  ComponentPropertyReferenceField,
  LayoutGrid,
  SceneGraph,
  SceneNode,
  VariantPropSpec
} from '@open-pencil/scene-graph'
import { variantOptions } from '@open-pencil/scene-graph/components'
import {
  DEFAULT_STROKE_MITER_LIMIT,
  DEFAULT_STROKE_WEIGHT
} from '@open-pencil/scene-graph/constants'
import { isGeneratedFrame } from '@open-pencil/scene-graph/generated'
import { unusedKeptComponents } from '@open-pencil/scene-graph/instances'
import {
  layoutGridAlignment,
  layoutGridColor,
  layoutGridCount,
  layoutGridPattern
} from '@open-pencil/scene-graph/layout'
import { siblingOrderKeys } from '@open-pencil/scene-graph/order-keys'
import { OPEN_PENCIL_PLUGIN_DATA, withPluginData } from '@open-pencil/scene-graph/plugin-data'
import type { GUID, Matrix, Vector } from '@open-pencil/scene-graph/primitives'
import { appendAll } from '@open-pencil/std/arrays'

import type { FigBlobTable } from '../blobs'
import { exportCanvasGuides } from '../canvas-guides'
import {
  derivedOutlines,
  instanceExportAddress,
  snapshotInstanceGeometry
} from '../instance/geometry'
import { serializeMotionPresets } from '../motion/presets/write'
import { serializeKeyframeTracks, serializeMotionTimeline } from '../motion/write'
import { modeledEffectIndexes } from '../paint'
import {
  applyExportSettingsPluginData,
  applyLibrarySourcePluginData,
  applyShapeTrackPluginData,
  applyTextPathBoxPluginData,
  mergePluginData,
  serializePluginRelaunchData
} from '../plugin-data'
import { serializeRelativeSizes } from '../relative-size'
import { serializeSlide } from '../slides'
import { serializeNodeStatus } from '../status'
import {
  componentPropAssignment,
  componentPropertyValue,
  componentPropertyVariableValue
} from './assignments/values'
import {
  applyColorVariableBinding,
  bindKiwiEffects,
  createEffects,
  createFillPaints,
  createStrokePaints,
  getOrCreateNodeGuid,
  exportedStyleReference,
  instanceGuidResolver,
  claimNewGuid,
  getOrCreatePropertyGuid,
  parseGuidOrNull,
  resolveInstanceComponentId,
  type KiwiNodeChange,
  type KiwiSymbolOverridePayload,
  type SceneNodeToKiwiContext
} from './context'
import { generatedFrameRecord, writesGeneratedFrame } from './generated'
import { writeOwnInstanceName } from './instance-name'
import { mergeOverrides, serializeRuntimePropertyOverrides } from './override-claims'
import { boundPropertyGuid, variantPropertyCopies, writtenSetProperties } from './property-copies'
import { exportedNode } from './resolved-bindings'
import { shaderEffectFrameRecord, withShaderEffectPlacement } from './shader-effects'
import { hiddenSlotAssignments, slotDefinitionFields } from './slots'
import { serializeText } from './text'
import { applyVariableModes } from './variable-modes'

export type { KiwiNodeChange, SceneNodeToKiwiContext } from './context'

const siblingOrderKeyCache = new WeakMap<object, Map<string, { keyById: Map<string, string> }>>()

/**
 * A layer's `parentIndex.position`: its imported key where that still orders it after the
 * previous sibling, otherwise a key between its neighbours, so a round trip keeps the keys
 * Figma wrote instead of renumbering every sibling.
 *
 * Canvas children are excluded. Shared styles and variable records are written to the
 * internal canvas by other passes that continue the keys already there, and an imported
 * key would collide with them, so those keep the caller's running index.
 */
function exportOrderKey(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  childIndex: number
): string {
  const decided = context.orderKeys?.get(node.id)
  if (decided) return decided
  const parentId = node.parentId
  if (!parentId) return context.fractionalPosition(childIndex)
  const parent = context.graph.getNode(parentId)
  if (!parent || parent.type === 'CANVAS') return context.fractionalPosition(childIndex)
  let cache = siblingOrderKeyCache.get(context)
  if (!cache) {
    cache = new Map()
    siblingOrderKeyCache.set(context, cache)
  }
  let entry = cache.get(parentId)
  if (!entry) {
    const siblings = context.graph.getChildren(parentId).filter((child) => !child.internalOnly)
    const keys = siblingOrderKeys(siblings.map((sibling) => sibling.source.orderKey))
    // Keyed by id: this runs once per child, so a scan per child would cost the parent O(n²).
    entry = { keyById: new Map(siblings.map((sibling, index) => [sibling.id, keys[index]])) }
    cache.set(parentId, entry)
  }
  return entry.keyById.get(node.id) ?? context.fractionalPosition(childIndex)
}

type KiwiBooleanOperation = NonNullable<NodeChange['booleanOperation']>

function toKiwiBooleanOperation(operation: SceneNode['booleanOperation']): KiwiBooleanOperation {
  return operation === 'EXCLUDE' ? 'XOR' : (operation ?? 'UNION')
}

function componentPropertyTypeForKiwi(type: string) {
  if (type === 'BOOLEAN') return 'BOOL'
  return type
}

const FIGMA_PAYLOAD_VARIABLE_MAP_FIELDS = new Set([
  'variableConsumptionMap',
  'parameterConsumptionMap'
])
const FIGMA_PAYLOAD_PAINT_VARIABLE_FIELDS = new Set(['colorVar', 'opacityVar'])

const SUPPORTED_VARIABLE_DATA_TYPES = new Set([
  'BOOLEAN',
  'FLOAT',
  'STRING',
  'ALIAS',
  'COLOR',
  'SYMBOL_ID',
  'TEXT_DATA',
  'PROP_REF'
])

interface FigmaPayloadVariableMap {
  entries?: unknown[]
}

interface FigmaPayloadVariableMapEntry {
  variableData?: { dataType?: string; value?: { propRefValue?: unknown } }
}

function isFigmaPayloadVariableMap(value: unknown): value is FigmaPayloadVariableMap {
  return !!value && typeof value === 'object' && !Array.isArray(value) && 'entries' in value
}

function isFigmaPayloadVariableMapEntry(value: unknown): value is FigmaPayloadVariableMapEntry {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isSupportedVariableMapEntry(value: unknown): boolean {
  if (!isFigmaPayloadVariableMapEntry(value)) return false
  const entry = value
  const dataType = entry.variableData?.dataType
  return (
    (typeof dataType === 'string' && SUPPORTED_VARIABLE_DATA_TYPES.has(dataType)) ||
    !!entry.variableData?.value?.propRefValue
  )
}

function isPropRefVariableMapEntry(value: unknown): boolean {
  if (!isFigmaPayloadVariableMapEntry(value)) return false
  const entry = value
  return entry.variableData?.dataType === 'PROP_REF' || !!entry.variableData?.value?.propRefValue
}

function materializeSafeVariableMap(
  value: unknown,
  blobs: FigBlobTable,
  options: MaterializeFigmaPayloadOptions,
  predicate: (value: unknown) => boolean
): unknown {
  if (!isFigmaPayloadVariableMap(value)) return undefined
  const entries = value.entries?.filter(predicate) ?? []
  if (entries.length === 0) return undefined
  return { entries: entries.map((entry) => materializeFigmaPayload(entry, blobs, options)) }
}

interface MaterializeFigmaPayloadOptions {
  includePaintVariables?: boolean
  includeVariableMaps?: boolean
}

function materializeFigmaBlob(
  value: { __openPencilFigmaBlob?: Uint8Array | Record<string, number> },
  blobs: FigBlobTable
): number {
  const blob = value.__openPencilFigmaBlob
  return blobs.add(blob instanceof Uint8Array ? blob : new Uint8Array(Object.values(blob ?? {})))
}

function normalizeFigmaPayloadValue(key: string, value: unknown): unknown {
  if (key === 'stackCounterAlignItems' && value === 'STRETCH') return 'MIN'
  if (
    (key === 'stackJustify' ||
      key === 'stackPrimaryAlignItems' ||
      key === 'stackCounterAlign' ||
      key === 'stackCounterAlignItems') &&
    value === 'SPACE_EVENLY'
  ) {
    return 'SPACE_BETWEEN'
  }
  return value
}

function materializeFigmaPayload(
  value: unknown,
  blobs: FigBlobTable,
  options: MaterializeFigmaPayloadOptions = {}
): unknown {
  if (value instanceof Uint8Array) return value
  if (Array.isArray(value))
    return value.map((item) => materializeFigmaPayload(item, blobs, options))
  if (!value || typeof value !== 'object') return value
  if ('__openPencilFigmaBlob' in value) {
    return materializeFigmaBlob(
      value as { __openPencilFigmaBlob?: Uint8Array | Record<string, number> },
      blobs
    )
  }

  const materialized: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (FIGMA_PAYLOAD_PAINT_VARIABLE_FIELDS.has(key) && !options.includePaintVariables) continue
    if (FIGMA_PAYLOAD_VARIABLE_MAP_FIELDS.has(key)) {
      const variableMap = materializeSafeVariableMap(
        child,
        blobs,
        options,
        options.includeVariableMaps ? isSupportedVariableMapEntry : isPropRefVariableMapEntry
      )
      if (variableMap !== undefined) materialized[key] = variableMap
      continue
    }
    materialized[key] = normalizeFigmaPayloadValue(
      key,
      materializeFigmaPayload(child, blobs, options)
    )
  }
  return materialized
}

/**
 * Fields that are ALWAYS set by explicit serialization and must NOT be
 * overwritten by rawNodeFields (which may contain stale Figma defaults).
 * rawNodeFields is a fallback for fields NOT covered by the explicit path.
 *
 * Additionally, applyRawFigmaNodeFields skips any key already present on `nc`,
 * so conditionally-set fields (fontVariations, derivedTextData, strokeJoin,
 * strokeWeight, miterLimit, etc.) are automatically protected when set.
 *
 * NOTE: fillGeometry, strokeGeometry, and vectorData are deliberately NOT
 * listed here. When nodeForGeometryExport suppresses explicit serialization
 * (because raw geometry exists), rawNodeFields must supply these fields.
 */
const RAW_FIELDS_OVERRIDE_BLOCKLIST = new Set([
  // Fields that are structurally dangerous if overwritten by stale raw data:
  'pageType',
  'derivedSymbolData',
  'derivedSymbolDataLayoutVersion',
  'sourceLibraryKey',
  'minSize',
  'maxSize',
  // Variable consumption maps: explicit serialization always sets these when
  // bindings exist, and our VARIABLE_BINDING_FIELDS mapping may produce different
  // kiwi field names than the original raw data for library variable references.
  'variableConsumptionMap',
  'parameterConsumptionMap'
])

/**
 * Resize reflowed this path-text node (glyphs regenerated, strokeGeometry
 * cleared). The raw strokeGeometry silhouettes are still at the pre-resize
 * size, so exporting them would paint stale full-size outlines.
 */
function isReflowedStrokedPathText(node: SceneNode): boolean {
  if (node.type !== 'TEXT' || node.textPathData === null) return false
  if ((node.derivedTextGlyphs?.length ?? 0) === 0 || node.textPathBox === null) return false
  if (node.strokeGeometry.length !== 0) return false
  // Only when the node has stroke paint but its baked silhouettes were
  // cleared by reflow (see resize.ts). Fill-only path text (no stroke paint,
  // so strokeGeometry is always empty) is untouched and keeps its raw
  // derivedTextData verbatim.
  //
  // This must key off live node.strokes, not rawNodeFields.strokeGeometry:
  // clearResizedRawGeometry (resize.ts) deletes that raw field on every
  // resize commit, so it's already gone by the time a reflowed node reaches
  // export and can never be used to detect reflow here.
  return node.strokes.length > 0
}

/**
 * An imported path-text node that was edited after import — moving/rotating
 * clears rawTransform (see clearEditedSourceMetadata), so the transform + size
 * are recomputed from the node's post-expand box (exportNodeTransform /
 * exportNodeSize). But the raw derivedTextData + baked silhouettes are still the
 * PRE-expand (un-shifted) payload — exporting them against the shifted box
 * re-triggers the import expand on reimport and drifts the node. Rebuild
 * derivedTextData from the live (shifted) glyphs and re-derive silhouettes,
 * exactly like the reflow path. rawTransform === null is the "edited" signal;
 * pristine nodes keep rawTransform and their raw payload verbatim.
 */
function isEditedPathText(node: SceneNode): boolean {
  return (
    node.type === 'TEXT' &&
    node.textPathData !== null &&
    // "Edited" = the raw transform no longer backs the node. Editing does not
    // clear source.fig.rawTransform directly; effectiveFigmaSourcePayload
    // derives it from source.editedFields, so ask that, not the raw field.
    effectiveFigmaSourcePayload(node).rawTransform === null &&
    (node.derivedTextGlyphs?.length ?? 0) > 0
  )
}

/** The raw fields a node writes, without the ones it writes from its current state instead. */
function writableRawFields(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  localIdCounter: { value: number }
): Record<string, unknown> {
  let rawFields = effectiveFigmaRawNodeFields(node)
  // A variant writes its copies of its set's properties from the set (`variantPropertyCopies`).
  if (variantSet(context.graph, node) && 'componentPropDefs' in rawFields) {
    rawFields = { ...rawFields }
    delete rawFields.componentPropDefs
  } else if (node.type === 'COMPONENT_SET' && Array.isArray(rawFields.componentPropDefs)) {
    // A property whose GUID another record already has is written under a new one. Keep the
    // saved definition's other fields, but give it the ID its variants' specs and copies name.
    const componentPropDefs = rawFields.componentPropDefs.map((def: ComponentPropDef) =>
      def.id
        ? { ...def, id: getOrCreatePropertyGuid(context, guidToString(def.id), localIdCounter) }
        : def
    )
    rawFields = { ...rawFields, componentPropDefs }
  }
  if (isReflowedStrokedPathText(node) || isEditedPathText(node)) {
    // Strip before materializing so the stale blobs never enter the file:
    // silhouettes are re-derived from glyphs by Figma/reimport, and
    // derivedTextData was rebuilt from the reflowed glyphs by
    // serializeTextProps (raw would clobber the new positions).
    rawFields = { ...rawFields }
    delete rawFields.strokeGeometry
    delete rawFields.derivedTextData
  }
  return rawFields
}

function applyRawFigmaNodeFields(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  localIdCounter: { value: number }
): void {
  const rawFields = writableRawFields(context, node, localIdCounter)
  const materialized = materializeFigmaPayload(rawFields, context.blobs, {
    includePaintVariables: true,
    includeVariableMaps: true
  }) as Partial<KiwiNodeChange>
  for (const key of Object.keys(materialized) as (keyof KiwiNodeChange)[]) {
    if (RAW_FIELDS_OVERRIDE_BLOCKLIST.has(String(key))) continue
    // For paint arrays on imported nodes, the raw NC data preserves the
    // original opacity/color.a split (e.g. opacity=0 for invisible strokes).
    // The scene model may lose this distinction for instance children whose
    // strokes are resolved from component overrides. Prefer the raw data,
    // except for a bound color: Figma draws the color a paint saves, so it
    // takes what its variable resolves to now.
    if ((key === 'fillPaints' || key === 'strokePaints') && node.source.id) {
      const paints = materialized[key]
      const current = key === 'fillPaints' ? node.fills : node.strokes
      nc[key] = paints?.map((paint, index) => {
        const field = `${key === 'fillPaints' ? 'fills' : 'strokes'}/${index}/color`
        const bound = applyColorVariableBinding(context, node, paint, field)
        const resolved = node.boundVariables[field] ? current[index] : undefined
        return resolved
          ? { ...bound, color: context.safeColor(resolved.color), opacity: resolved.opacity }
          : bound
      })
      continue
    }
    // Imported effects keep what OpenPencil does not model, and take the node's bindings.
    if (key === 'effects' && node.source.id && materialized.effects) {
      nc.effects = bindKiwiEffects(context, node, materialized.effects, true)
      continue
    }
    if (key === 'derivedTextData' && node.source.id) {
      nc.derivedTextData = materialized.derivedTextData
      continue
    }
    if (key === 'textDecorationFillPaints' && node.source.id) {
      nc.textDecorationFillPaints = materialized.textDecorationFillPaints
      continue
    }
    // Skip any key already set on nc — explicit serialization takes priority
    if (key in nc) continue
    nc[key] = materialized[key]
  }
}

/**
 * Where a main component kept for its instances sat, as Figma's "Restore main component" reads
 * it. A layer deleted since keeps the GUID it was saved under.
 */
function applyDeletedFrom(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  localIdCounter: { value: number }
): void {
  if (node.deletedFrom.length === 0) return
  nc.ancestorPathBeforeDeletion = node.deletedFrom.flatMap((id) => {
    const guid = context.graph.getNode(id)
      ? getOrCreateNodeGuid(context, id, localIdCounter)
      : parseGuidOrNull(id)
    return guid ? [guid] : []
  })
}

function applyInstancePayload(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  localIdCounter: { value: number }
): void {
  if (node.type !== 'INSTANCE' || !node.componentId) return
  const symbolID = getOrCreateNodeGuid(
    context,
    resolveInstanceComponentId(context, node.componentId),
    localIdCounter
  )
  if (symbolID) {
    const symbolData: Record<string, unknown> = { symbolID }
    const symbolOverrides: KiwiSymbolOverridePayload[] = []
    if (node.source.fig.symbolOverrides.length > 0) {
      appendAll(
        symbolOverrides,
        materializeFigmaPayload(node.source.fig.symbolOverrides, context.blobs, {
          includePaintVariables: true,
          includeVariableMaps: true
        }) as KiwiSymbolOverridePayload[]
      )
    }
    mergeOverrides(
      symbolOverrides,
      serializeRuntimePropertyOverrides(context, node, localIdCounter, (target) =>
        overridableNodeFields(context, target)
      )
    )
    const ownPath = instanceExportAddress(
      context.graph,
      node,
      node,
      instanceGuidResolver(context, localIdCounter)
    )
    if (ownPath) writeOwnInstanceName(context.graph, node, ownPath, symbolOverrides)
    if (symbolOverrides.length > 0) symbolData.symbolOverrides = symbolOverrides
    if (!Number.isFinite(node.componentScale) || node.componentScale <= 0)
      throw new Error('Invalid instance uniform scale')
    if (node.componentScale !== 1 || node.source.fig.uniformScaleFactor != null) {
      symbolData.uniformScaleFactor = node.componentScale
    }
    nc.symbolData = symbolData as KiwiNodeChange['symbolData']
  }
  if (
    node.source.fig.componentPropAssignments.length > 0 &&
    !node.source.editedFields.includes('componentPropertyAssignments')
  ) {
    nc.componentPropAssignments = materializeFigmaPayload(
      node.source.fig.componentPropAssignments,
      context.blobs,
      {
        includePaintVariables: true,
        includeVariableMaps: true
      }
    )
  }
  const retainedGeometry = materializeFigmaPayload(
    node.source.fig.derivedSymbolData,
    context.blobs,
    {
      includePaintVariables: true,
      includeVariableMaps: true
    }
  ) as DerivedSymbolOverride[]
  nc.derivedSymbolData = snapshotInstanceGeometry(
    context.graph,
    node,
    instanceGuidResolver(context, localIdCounter),
    retainedGeometry,
    (target) => ({
      size: exportNodeSize(target),
      transform: exportNodeTransform(context, target),
      ...derivedOutlines(context.graph, target, (bytes) =>
        materializeFigmaBlob({ __openPencilFigmaBlob: bytes }, context.blobs)
      )
    })
  )
  if (node.source.fig.derivedSymbolDataLayoutVersion != null) {
    nc.derivedSymbolDataLayoutVersion = node.source.fig.derivedSymbolDataLayoutVersion
  }
}

function componentPropertyPreferredValues(
  definition: ComponentPropertyDefinition,
  context: SceneNodeToKiwiContext
) {
  if (
    (definition.type === 'INSTANCE_SWAP' || definition.type === 'SLOT') &&
    definition.preferredValues?.length
  ) {
    return {
      instanceSwapValues: definition.preferredValues.map((value) => {
        const target = context.graph.getNode(value)
        const key = target?.componentKey || target?.sourceLibraryKey || value
        return { type: 'COMPONENT', key }
      })
    }
  }
  if (definition.type === 'VARIANT' && definition.variantOptions?.length) {
    return { stringValues: [...definition.variantOptions] }
  }
  return undefined
}

function componentPropertyNodeField(field: ComponentPropertyReferenceField): string {
  if (field === 'TEXT') return 'TEXT_DATA'
  if (field === 'INSTANCE_SWAP') return 'OVERRIDDEN_SYMBOL_ID'
  if (field === 'SLOT_CONTENT') return 'SLOT_CONTENT_ID'
  return 'VISIBLE'
}

export function buildComponentPropIndex(
  graph: SceneGraph
): ReadonlyMap<string, ComponentPropertyDefinition> {
  const definitions = new Map<string, ComponentPropertyDefinition>()
  for (const candidate of graph.getAllNodes()) {
    for (const definition of candidate.componentPropertyDefinitions) {
      if (!definitions.has(definition.id)) definitions.set(definition.id, definition)
    }
  }
  return definitions
}

function shouldSerializeRawBackedField(
  node: SceneNode,
  rawField: string,
  hasValue: boolean,
  alreadySerialized = false
): boolean {
  return hasValue && !(rawField in effectiveFigmaRawNodeFields(node)) && !alreadySerialized
}

interface ExportedPropertyReference {
  defID: GUID
  componentPropNodeField: string
}
interface ExportedParameterEntry {
  variableField?: string
  variableData?: {
    value: { propRefValue: { defId: GUID } }
    dataType: string
    resolvedDataType: string
  }
}
function mergeParameterBindings(nc: KiwiNodeChange): void {
  const parameters = nc.parameterConsumptionMap
  const entries = parameters?.entries ?? []
  const fields = new Set(entries.map((entry) => entry.variableField))
  const variables = nc.variableConsumptionMap?.entries ?? []
  if (!variables.length) return
  nc.parameterConsumptionMap = {
    entries: [...variables.filter((entry) => !fields.has(entry.variableField)), ...entries]
  }
}

/**
 * What makes Figma read a frame as a component set (desktop 126 reads one without the flag as a
 * plain frame of loose components), and the order it lists each variant property's values in,
 * which it takes from here rather than from the properties' preferred values.
 */
function applyStateGroup(context: SceneNodeToKiwiContext, set: SceneNode, nc: KiwiNodeChange) {
  nc.isStateGroup = true
  const orders = set.componentPropertyDefinitions.flatMap((definition) =>
    definition.type === 'VARIANT'
      ? [{ property: definition.name, values: variantOptions(context.graph, set, definition) }]
      : []
  )
  if (shouldSerializeRawBackedField(set, 'stateGroupPropertyValueOrders', orders.length > 0))
    nc.stateGroupPropertyValueOrders = orders
}

/**
 * A variant's values as Figma saves them, by its set's variant properties: the values the
 * variant has now, which renaming it or its set's properties changes. Specs it was read with
 * that still say the same are kept in their order, as Figma saved them.
 */
function variantSpecs(context: SceneNodeToKiwiContext, node: SceneNode): VariantPropSpec[] {
  const set = node.parentId ? context.graph.getNode(node.parentId) : undefined
  if (node.type !== 'COMPONENT' || set?.type !== 'COMPONENT_SET') return node.variantPropSpecs
  const current = set.componentPropertyDefinitions.flatMap((definition) =>
    definition.type === 'VARIANT' && Object.hasOwn(node.componentPropertyValues, definition.name)
      ? [{ propDefId: definition.id, value: node.componentPropertyValues[definition.name] }]
      : []
  )
  const stored = node.variantPropSpecs
  const unchanged =
    stored.length === current.length &&
    current.every((spec) =>
      stored.some((saved) => saved.propDefId === spec.propDefId && saved.value === spec.value)
    )
  return unchanged ? stored : current
}

function applyParameterReferences(nc: KiwiNodeChange, refs: ExportedPropertyReference[]): void {
  if (!refs.length) return
  const existing = nc.parameterConsumptionMap as { entries?: ExportedParameterEntry[] } | undefined
  const fields = new Set(refs.map((ref) => ref.componentPropNodeField))
  const entries = (existing?.entries ?? []).filter(
    (entry) => !fields.has(entry.variableField ?? '')
  )
  const types: Record<string, string> = {
    VISIBLE: 'BOOLEAN',
    TEXT_DATA: 'STRING',
    OVERRIDDEN_SYMBOL_ID: 'SYMBOL_ID',
    SLOT_CONTENT_ID: 'SLOT_CONTENT_ID'
  }
  for (const ref of refs)
    entries.push({
      variableField: ref.componentPropNodeField,
      variableData: {
        value: { propRefValue: { defId: ref.defID } },
        dataType: 'PROP_REF',
        resolvedDataType: types[ref.componentPropNodeField]
      }
    })
  nc.parameterConsumptionMap = { entries }
}

/**
 * A component's or set's own property definitions, and a variant's copies of its set's, which
 * it writes from them whatever the file saved.
 */
function applyPropertyDefinitions(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  localIdCounter: { value: number }
): void {
  const copies = variantPropertyCopies(context, node, localIdCounter)
  const set = copies && variantSet(context.graph, node)
  if (copies && set && writtenInSet(context, set, nc)) {
    if (copies.length > 0) nc.componentPropDefs = copies
    return
  }
  if (copies && set) {
    // A variant written outside its set, as a copied variant is, defines its set's properties
    // itself under its copies' GUIDs, which its layers name, as Figma copies one (desktop 126).
    const copied = writtenSetProperties(context, set).filter((def) => def.type !== 'VARIANT')
    nc.componentPropDefs = copied.map((def, index) =>
      propertyDefinitionRecord(context, def, copies[index]?.id, localIdCounter)
    )
    return
  }
  // A set also writes the properties its variants define themselves; see `writtenSetProperties`.
  const definitions =
    node.type === 'COMPONENT_SET'
      ? writtenSetProperties(context, node)
      : node.componentPropertyDefinitions
  const componentPropDefs = definitions.map((def) =>
    propertyDefinitionRecord(context, def, undefined, localIdCounter)
  )
  // The saved definitions lack the ones a set's variants added since, which their copies link
  // to, so the set writes them all.
  const variantsAdded = definitions.length > node.componentPropertyDefinitions.length
  if (
    variantsAdded ||
    shouldSerializeRawBackedField(node, 'componentPropDefs', componentPropDefs.length > 0)
  )
    nc.componentPropDefs = componentPropDefs
}

/** Whether a variant's record goes beneath its set's, which defines what its copies link to. */
function writtenInSet(context: SceneNodeToKiwiContext, set: SceneNode, nc: KiwiNodeChange) {
  const setGuid = context.nodeIdToGuid?.get(set.id)
  const parent = nc.parentIndex?.guid
  return (
    !!setGuid &&
    !!parent &&
    setGuid.sessionID === parent.sessionID &&
    setGuid.localID === parent.localID
  )
}

function propertyDefinitionRecord(
  context: SceneNodeToKiwiContext,
  def: ComponentPropertyDefinition,
  id: GUID | undefined,
  localIdCounter: { value: number }
): Record<string, unknown> {
  const record: Record<string, unknown> = {
    id: id ?? getOrCreatePropertyGuid(context, def.id, localIdCounter),
    name: def.name,
    type: componentPropertyTypeForKiwi(def.type),
    preferredValues: componentPropertyPreferredValues(def, context)
  }
  if (def.type === 'SLOT') Object.assign(record, slotDefinitionFields(def))
  else {
    record.initialValue = componentPropertyValue(
      def.type,
      def.defaultValue,
      context,
      localIdCounter
    )
    record.varValue = componentPropertyVariableValue(
      def.type,
      def.defaultValue,
      context,
      localIdCounter
    )
  }
  if (def.description) record.description = def.description
  return record
}

function applyComponentMetadata(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  localIdCounter: { value: number }
): void {
  if (node.componentKey) nc.componentKey = node.componentKey
  if (node.sourceLibraryKey) nc.sourceLibraryKey = node.sourceLibraryKey
  const publishId = node.publishId ? parseGuidOrNull(node.publishId) : null
  const overrideKey = node.overrideKey ? parseGuidOrNull(node.overrideKey) : null
  if (publishId) nc.publishID = publishId
  if (overrideKey) nc.overrideKey = overrideKey
  if (node.sharedSymbolVersion) nc.sharedSymbolVersion = node.sharedSymbolVersion
  if (node.publishedVersion) nc.publishedVersion = node.publishedVersion
  if (node.type === 'COMPONENT_SET' || node.isPublishable) nc.isPublishable = node.isPublishable
  if (node.type === 'COMPONENT' || node.isSymbolPublishable) {
    nc.isSymbolPublishable = node.isSymbolPublishable
  }
  if (node.isExposedInstance) nc.propsAreBubbled = true
  if (node.symbolDescription) nc.symbolDescription = node.symbolDescription
  if (node.symbolLinks.length > 0) nc.symbolLinks = structuredClone(node.symbolLinks)
  applyPropertyDefinitions(context, node, nc, localIdCounter)

  const parameterRefs = node.componentPropertyReferences.map((ref) => ({
    defID: boundPropertyGuid(context, node, ref.propertyId, localIdCounter),
    componentPropNodeField: componentPropertyNodeField(ref.field)
  }))
  // Figma binds a slot frame only through its parameter map, never a legacy property ref.
  const componentPropRefs = parameterRefs.filter(
    (ref) => ref.componentPropNodeField !== 'SLOT_CONTENT_ID'
  )
  if (shouldSerializeRawBackedField(node, 'componentPropRefs', componentPropRefs.length > 0)) {
    nc.componentPropRefs = componentPropRefs
  }

  applyParameterReferences(nc, parameterRefs)
  const shownAssignments = compact(
    Object.entries(node.componentPropertyAssignments).map(([propertyId, value]) =>
      componentPropAssignment(context, node, propertyId, value, localIdCounter)
    )
  )
  const componentPropAssignments = [
    ...shownAssignments,
    ...hiddenSlotAssignments(node, shownAssignments)
  ]
  if (
    shouldSerializeRawBackedField(
      node,
      'componentPropAssignments',
      componentPropAssignments.length > 0,
      Boolean(nc.componentPropAssignments)
    )
  ) {
    nc.componentPropAssignments = componentPropAssignments
  }

  const variantPropSpecs = variantSpecs(context, node).map((spec) => ({
    propDefId: getOrCreatePropertyGuid(context, spec.propDefId, localIdCounter),
    value: spec.value
  }))
  if (shouldSerializeRawBackedField(node, 'variantPropSpecs', variantPropSpecs.length > 0)) {
    nc.variantPropSpecs = variantPropSpecs
  }
}

/** Whether the node is still saved in the box Figma gave it, not in its own. */
function savedInFigmaBox(node: SceneNode): boolean {
  const payload = effectiveFigmaSourcePayload(node)
  return !!payload.rawSize && !!payload.rawTransform
}

function exportNodeSize(node: SceneNode): Vector {
  // rawSize and rawTransform are a matched pair describing the ORIGINAL Figma
  // box. Once the transform no longer backs the node, exportNodeTransform
  // recomputes it from node dims via computeExportTransform; pairing that with
  // an un-expanded rawSize disagrees about the box (for rotation, a different
  // centre) and the node drifts on reimport. Use rawSize only while the
  // transform still backs it.
  const { rawSize } = effectiveFigmaSourcePayload(node)
  return rawSize && savedInFigmaBox(node) ? { ...rawSize } : { x: node.width, y: node.height }
}

function exportNodeTransform(context: SceneNodeToKiwiContext, node: SceneNode): Matrix {
  const rawTransform = effectiveFigmaSourcePayload(node).rawTransform
  return rawTransform ? { ...rawTransform } : context.computeExportTransform(node)
}

function hasRawGeometryPayload(node: SceneNode): boolean {
  const rawNodeFields = effectiveFigmaRawNodeFields(node)
  return 'fillGeometry' in rawNodeFields || 'strokeGeometry' in rawNodeFields
}

function hasRawVectorPayload(node: SceneNode): boolean {
  return 'vectorData' in effectiveFigmaRawNodeFields(node)
}

const SUPPORTED_NORMALIZED_EFFECT_TYPES = new Set([
  'DROP_SHADOW',
  'INNER_SHADOW',
  'LAYER_BLUR',
  'BACKGROUND_BLUR',
  'FOREGROUND_BLUR',
  'GLASS',
  'NOISE',
  'GRAIN'
])

function hasRawUnsupportedEffects(node: SceneNode): boolean {
  const effects = effectiveFigmaRawNodeFields(node).effects
  return (
    Array.isArray(effects) &&
    effects.some(
      (effect) =>
        effect &&
        typeof effect === 'object' &&
        'type' in effect &&
        !SUPPORTED_NORMALIZED_EFFECT_TYPES.has(String(effect.type))
    )
  )
}

/**
 * `effects` with the record's own effects the scene graph does not model, such as a repeat, put
 * back where they sat among the modeled ones. Editing a layer's effects makes its raw list stale,
 * but those entries were never part of the edit.
 */
function withUnmodeledRawEffects(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  effects: KiwiEffect[]
): KiwiEffect[] {
  const raw = node.source.fig.rawNodeFields.effects
  if (!Array.isArray(raw)) return effects
  const recorded = (
    materializeFigmaPayload({ effects: raw }, context.blobs, {
      includePaintVariables: true
    }) as Partial<KiwiNodeChange>
  ).effects
  if (!recorded) return effects
  const indexes = modeledEffectIndexes(recorded)
  if (!indexes.includes(null)) return effects
  const merged: KiwiEffect[] = []
  let next = 0
  recorded.forEach((effect, index) => {
    if (indexes[index] === null) merged.push(effect)
    else if (next < effects.length) merged.push(effects[next++])
  })
  return merged.concat(effects.slice(next))
}

function nodeForGeometryExport(node: SceneNode): SceneNode {
  if (!hasRawGeometryPayload(node) && !hasRawVectorPayload(node)) return node
  return {
    ...node,
    fillGeometry: hasRawGeometryPayload(node) ? [] : node.fillGeometry,
    strokeGeometry: hasRawGeometryPayload(node) ? [] : node.strokeGeometry,
    vectorNetwork: hasRawVectorPayload(node) ? null : node.vectorNetwork
  }
}

/**
 * A layout guide as the archive stores it: stripes along an axis or a grid, whichever shape it was
 * given in, Figma's plugin names (`COLUMNS`, `count`, `alignment`) or the archive's own.
 */
function kiwiLayoutGrid(grid: LayoutGrid): LayoutGrid {
  const pattern = layoutGridPattern(grid)
  return {
    type: layoutGridAlignment(grid),
    axis: pattern === 'ROWS' ? 'Y' : 'X',
    visible: grid.visible ?? true,
    numSections: layoutGridCount(grid),
    offset: grid.offset ?? 0,
    // Figma's new grid is 10 px, the size the plugin API reports for one without a size.
    sectionSize: grid.sectionSize ?? (grid.pattern === 'GRID' ? 10 : 0),
    gutterSize: grid.gutterSize ?? 0,
    color: layoutGridColor(grid),
    pattern: pattern === 'GRID' ? 'GRID' : 'STRIPES'
  }
}

function applySharedStyleProps(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange
): void {
  const reference = (id: string) => exportedStyleReference(context, id)
  if (node.fillStyleId) nc.styleIdForFill = reference(node.fillStyleId)
  if (node.strokeStyleId) nc.styleIdForStrokeFill = reference(node.strokeStyleId)
  if (node.textStyleId) nc.styleIdForText = reference(node.textStyleId)
  if (node.effectStyleId) nc.styleIdForEffect = reference(node.effectStyleId)
  if (node.gridStyleId) nc.styleIdForGrid = reference(node.gridStyleId)
  if (node.layoutGrids.length > 0) nc.layoutGrids = node.layoutGrids.map(kiwiLayoutGrid)
  if (node.guides.length > 0) nc.guides = exportCanvasGuides(node.guides)
}

/**
 * The dash a record writes: a layer's strokes draw with their own pattern, as they do with their
 * weight and alignment, and a layer without strokes keeps its pattern for the next stroke.
 */
function nodeDashPattern(node: SceneNode): number[] {
  if (node.strokes.length === 0) return node.dashPattern
  return node.strokes[0].dashPattern ?? []
}

function applyNodeVisualProps(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange
): void {
  if (node.independentStrokeWeights) {
    nc.borderStrokeWeightsIndependent = true
    nc.borderTopWeight = node.borderTopWeight
    nc.borderRightWeight = node.borderRightWeight
    nc.borderBottomWeight = node.borderBottomWeight
    nc.borderLeftWeight = node.borderLeftWeight
  }

  if (node.fills.length > 0) nc.fillPaints = createFillPaints(context, node)

  context.serializeCornerRadii(node, nc)
  // Figma draws a polygon or star from its count and inner scale; its clipboard has no geometry.
  if (node.type === 'POLYGON' || node.type === 'STAR') nc.count = node.pointCount
  if (node.type === 'STAR') nc.starInnerScale = node.starInnerRadius

  if (!hasRawUnsupportedEffects(node)) {
    const effects = withUnmodeledRawEffects(
      context,
      node,
      node.effects.length > 0 ? createEffects(context, node) : []
    )
    if (effects.length > 0) nc.effects = effects
  }

  if (node.type === 'TEXT') serializeText(context, node, nc)

  if (node.type !== 'VECTOR') nc.frameMaskDisabled = !node.clipsContent
  applySharedStyleProps(context, node, nc)
  if (node.horizontalConstraint !== 'MIN') nc.horizontalConstraint = node.horizontalConstraint
  if (node.verticalConstraint !== 'MIN') nc.verticalConstraint = node.verticalConstraint
  if (node.strokeCap !== 'NONE') nc.strokeCap = node.strokeCap
  const rawNodeFields = effectiveFigmaRawNodeFields(node)
  // Figma writes the join on every layer, MITER too: a vector's points without a join of their own
  // take it, and without it they have none, which Figma's own network writes reject.
  nc.strokeJoin = node.strokeJoin
  if (node.strokeMiterLimit !== DEFAULT_STROKE_MITER_LIMIT || 'miterLimit' in rawNodeFields) {
    nc.miterLimit = node.strokeMiterLimit
  }
  const dashPattern = nodeDashPattern(node)
  if (dashPattern.length > 0 || 'dashPattern' in rawNodeFields) nc.dashPattern = dashPattern
  if (node.arcData) {
    nc.arcData = {
      startingAngle: node.arcData.startingAngle,
      endingAngle: node.arcData.endingAngle,
      innerRadius: node.arcData.innerRadius
    }
  }
  if (!node.autoRename) nc.autoRename = false
}

/**
 * Import maps TEXT_PATH → TEXT. Re-emit Kiwi type 41 only while path fidelity
 * remains (materialized path data + baked glyphs). After an edit that cannot
 * reflow glyphs, invalidation clears the path data so export falls back to TEXT.
 */
function exportKiwiNodeType(node: SceneNode, context: SceneNodeToKiwiContext): string {
  const isPathText =
    node.textPathData !== null && node.type === 'TEXT' && (node.derivedTextGlyphs?.length ?? 0) > 0
  if (isPathText) return 'TEXT_PATH'
  // A generated frame that lost its template's layers is kept as a frame; see `writesGeneratedFrame`.
  if (isGeneratedFrame(node) && !writesGeneratedFrame(context, node)) return 'FRAME'
  return context.mapToFigmaType(node.type)
}

/**
 * The node a record is written from. Serializing writes plugin data onto the node it is given,
 * and the export reads the live document, so each record gets a copy that lives only while it is
 * written, carrying any plugin data the export renamed.
 */
function nodeToSerialize(context: SceneNodeToKiwiContext, source: SceneNode): SceneNode {
  const resolved = exportedNode(context, source)
  return {
    ...resolved,
    pluginData: context.pluginDataOverrides?.get(source.id) ?? resolved.pluginData
  }
}

/**
 * An instance writes its contents on its own record, as a generated frame writes its sublayers;
 * a caller may write a record alone.
 */
function exportedChildren(node: SceneNode, context: SceneNodeToKiwiContext): SceneNode[] {
  if (
    node.type === 'INSTANCE' ||
    writesGeneratedFrame(context, node) ||
    context.writeChildren === false
  ) {
    return []
  }
  return context.graph
    .getChildren(node.id)
    .filter(
      (child) =>
        !child.internalOnly &&
        child.sharedStyleType === null &&
        !isUnusedDeletedComponent(context.graph, child)
    )
}

/**
 * A deleted main component kept for its instances that none uses any more: a save leaves it out,
 * as Figma's does.
 */
export function isUnusedDeletedComponent(graph: SceneGraph, node: SceneNode): boolean {
  return node.deletedFrom.length > 0 && unusedKeptComponents(graph).has(node.id)
}

/** Stroke geometry and lock state, which a layer's record and its instance claims both write. */
function applyNodeStateProps(node: SceneNode, nc: KiwiNodeChange): void {
  // With strokes, their geometry is the node's. Without, the node keeps its own weight and
  // alignment, written when set or when the source file carried them.
  if (node.strokes.length > 0) {
    nc.strokeWeight = node.strokes[0].weight
    nc.strokeAlign = node.strokes[0].align
  } else {
    const rawNodeFields = effectiveFigmaRawNodeFields(node)
    if (node.strokeWeight !== DEFAULT_STROKE_WEIGHT || 'strokeWeight' in rawNodeFields) {
      nc.strokeWeight = node.strokeWeight
    }
    // Kiwi reads a missing alignment as centered.
    if (node.strokeAlign !== 'CENTER' || 'strokeAlign' in rawNodeFields) {
      nc.strokeAlign = node.strokeAlign
    }
  }
  if (node.locked) nc.locked = true
}

/**
 * The style fields of a layer as its own record writes them, for the instance override claims
 * that carry them. Text is written without derived glyphs: a claim never carries them.
 */
export function overridableNodeFields(
  context: SceneNodeToKiwiContext,
  source: SceneNode
): KiwiNodeChange {
  const node = nodeToSerialize(context, source)
  const nc: KiwiNodeChange = {}
  if (node.blendMode !== 'PASS_THROUGH') nc.blendMode = node.blendMode
  applyNodeStateProps(node, nc)
  applyNodeVisualProps({ ...context, fontDigestMap: undefined }, node, nc)
  context.serializeLayoutProps(node, nc)
  applyVariableModes(context, node, nc)
  return nc
}

export function sceneNodeToKiwiWithContext(
  source: SceneNode,
  parentGuid: GUID,
  childIndex: number,
  localIdCounter: { value: number },
  context: SceneNodeToKiwiContext
): KiwiNodeChange[] {
  const node = withShaderEffectPlacement(nodeToSerialize(context, source))
  const guid =
    getOrCreateNodeGuid(context, node.id, localIdCounter) ??
    claimNewGuid(1, localIdCounter, context.assignedGuidValues)

  const strokePaints = createStrokePaints(context, node)

  const exportType = exportKiwiNodeType(node, context)

  const nc: KiwiNodeChange = {
    guid,
    parentIndex: {
      guid: parentGuid,
      position: exportOrderKey(context, node, childIndex)
    },
    type: exportType,
    name: node.name,
    visible: node.visible,
    opacity: node.opacity,
    phase: 'CREATED',
    size: exportNodeSize(node),
    transform: exportNodeTransform(context, node)
  }
  if (node.sharedStyleType) nc.styleType = node.sharedStyleType
  // Readers take a missing blend mode as pass-through, the layer default.
  if (node.blendMode !== 'PASS_THROUGH') nc.blendMode = node.blendMode
  if (node.type === 'GROUP') {
    nc.resizeToFit = true
  }
  applyNodeStateProps(node, nc)
  applyNodeVisualProps(context, node, nc)
  applyComponentMetadata(context, node, nc, localIdCounter)
  applyDeletedFrom(context, node, nc, localIdCounter)
  applyInstancePayload(context, node, nc, localIdCounter)
  if (node.type === 'COMPONENT_SET') {
    node.pluginData = withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.nodeType, node.type)
    applyStateGroup(context, node, nc)
  }
  if (node.type === 'SPEC')
    node.pluginData = withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.nodeType, node.type)
  if (nc.type === 'CANVAS') nc.pageType = 'DESIGN'
  if (node.type === 'BOOLEAN_OPERATION')
    nc.booleanOperation = toKiwiBooleanOperation(node.booleanOperation)
  if (strokePaints.length > 0) nc.strokePaints = strokePaints

  context.serializeLayoutProps(node, nc)
  context.serializeGeometry(nodeForGeometryExport(node), nc, context.blobs, (id) =>
    exportedStyleReference(context, id)
  )
  context.serializeVariableBindings(node, nc, context.graph, context.varIdToGuid)
  mergeParameterBindings(nc)
  applyRawFigmaNodeFields(context, node, nc, localIdCounter)
  serializeKeyframeTracks(context, node, nc, localIdCounter)
  serializeMotionPresets(context, node, nc, localIdCounter)
  serializeMotionTimeline(node, nc)
  applyVariableModes(context, node, nc)

  applyExportSettingsPluginData(node)
  applyLibrarySourcePluginData(node)
  serializeNodeStatus(node, nc)
  serializeRelativeSizes(node)
  serializeSlide(context, node, nc, localIdCounter)
  applyTextPathBoxPluginData(node, savedInFigmaBox(node))
  applyShapeTrackPluginData(node, context.varIdToGuid)
  const pluginData = mergePluginData(node.pluginData)
  if (pluginData.length > 0) nc.pluginData = pluginData
  if (node.pluginRelaunchData.length > 0) {
    nc.pluginRelaunchData = serializePluginRelaunchData(node.pluginRelaunchData)
  }

  // The frame standing in for the layer makes it transparent before a generated frame copies it.
  const frame = shaderEffectFrameRecord(
    context,
    node,
    nc,
    () => nextSiblingOrderKey(context, node, childIndex),
    localIdCounter
  )
  const result: KiwiNodeChange[] = [generatedFrameRecord(context, node, nc) ?? nc]
  const children = exportedChildren(node, context)
  for (let i = 0; i < children.length; i++) {
    // A child's subtree can hold more records than an engine takes arguments.
    for (const record of context.sceneNodeToKiwi(children[i], guid, i, localIdCounter, context))
      result.push(record)
  }
  if (frame) result.push(frame)
  return result
}

/** The order key of the layer just above `node`, which a record placed above it goes below. */
function nextSiblingOrderKey(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  childIndex: number
): string | null {
  const siblings = node.parentId
    ? context.graph.getChildren(node.parentId).filter((child) => !child.internalOnly)
    : []
  const at = siblings.findIndex((sibling) => sibling.id === node.id)
  const next = at === -1 ? undefined : siblings[at + 1]
  return next ? exportOrderKey(context, next, childIndex + 1) : null
}
