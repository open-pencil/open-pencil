import {
  CLEARED_STYLE,
  type OverrideField,
  SCENE_OVERRIDE_FIELDS
} from '#fig/instance-overrides/fields'
import { compact, isEqual } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  applySyncedStrokeLines,
  instanceLayerSource,
  instanceScope,
  type InstanceField,
  overrideValueChanges,
  parseInstanceLayerId,
  propertyDrivenFields
} from '@open-pencil/scene-graph/instances'
import {
  instanceOverridesAt,
  overriddenAssignmentId,
  overriddenBindingField,
  overriddenPluginDataEntry
} from '@open-pencil/scene-graph/instances/overrides'
import type { GUID, Vector } from '@open-pencil/scene-graph/primitives'
import { scaleFieldValue, scaleNodeChanges } from '@open-pencil/scene-graph/scaling'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import { paintBindingTarget } from '@open-pencil/scene-graph/variables'

import { forEachExportedOverride, instanceExportAddress } from '../instance/geometry'
import { mergedPluginRecords } from '../plugin-data'
import { mergeVariableConsumptionMaps, overrideVariableBindingEntry } from '../variable/bindings'
import { mergeVariableModeClaims } from '../variable/maps'
import { nestedPropertyAssignments } from './assignments/nested'
import { componentPropAssignment } from './assignments/values'
import {
  createFillPaints,
  createStrokePaints,
  getOrCreateNodeGuid,
  exportedStyleReference,
  instanceGuidResolver,
  type KiwiNodeChange,
  type KiwiSymbolOverridePayload,
  type SceneNodeToKiwiContext
} from './context'
import { fillsOwnSizingAxis } from './fill-sizing'
import { missingComponentSwappedIn } from './missing-component'
import { asResolved, exportedNode } from './resolved-bindings'
import { claimedVariableModes } from './variable-modes'

/** The instance's uniform scale, which claims divide out to write the component's space. */
function validScale(instance: SceneNode): number {
  const scale = instance.componentScale
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid instance uniform scale')
  return scale
}

function unscaledRootSize(instance: SceneNode, target: SceneNode): Vector {
  const scale = validScale(instance)
  return { x: target.width / scale, y: target.height / scale }
}

function exportedSwapOverride(
  context: SceneNodeToKiwiContext,
  target: SceneNode,
  path: GUID[] | undefined,
  counter: { value: number }
): KiwiSymbolOverridePayload | undefined {
  if (!path || target.type !== 'INSTANCE') {
    return undefined
  }
  const component = target.componentId
    ? getOrCreateNodeGuid(context, target.componentId, counter)
    : missingComponentSwappedIn(context, target)
  return component ? { guidPath: { guids: path }, overriddenSymbolID: component } : undefined
}

function assignmentOverride(
  context: SceneNodeToKiwiContext,
  target: SceneNode,
  propertyId: string,
  path: GUID[],
  counter: { value: number }
): KiwiSymbolOverridePayload | undefined {
  const assigned =
    target.type === 'INSTANCE' && Object.hasOwn(target.componentPropertyAssignments, propertyId)
  const assignment = assigned
    ? componentPropAssignment(
        context,
        target,
        propertyId,
        target.componentPropertyAssignments[propertyId],
        counter
      )
    : null
  return assignment
    ? { guidPath: { guids: path }, componentPropAssignments: [assignment] }
    : undefined
}

/**
 * Layout modes are dimensionless; sizing modes map to Figma's implicit-size vocabulary, and an
 * axis the layer fills stays fixed, since Figma applies the override over the fill.
 */
function layoutModeClaim(
  raw: string,
  value: unknown,
  graph: SceneGraph,
  target: SceneNode
): Record<string, unknown> | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  if (raw === 'stackPrimarySizing' || raw === 'stackCounterSizing') {
    const hugs = value === 'HUG' && !fillsOwnSizingAxis(graph, target, raw)
    return { [raw]: hugs ? 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE' : 'FIXED' }
  }
  return { [raw]: value }
}

/** Layout distances are placed-space lengths; claims are written in the owner's pre-scale space. */
function componentLengthClaim(
  raw: string,
  value: unknown,
  instance: SceneNode
): Record<string, number> | undefined {
  if (typeof value !== 'number') return undefined
  return { [raw]: value / validScale(instance) }
}

interface ClaimInput {
  context: SceneNodeToKiwiContext
  instance: SceneNode
  target: SceneNode
  /** The target's own record, written once however many of its fields are claimed. */
  nodeFields: () => KiwiNodeChange
}

/**
 * The claim an instance override serializes to, by the kind of its scene field. This is the
 * export side of the same registry materialization records claims from.
 */
function registryClaim(
  field: InstanceField,
  input: ClaimInput
): Omit<KiwiSymbolOverridePayload, 'guidPath'> | undefined {
  const entries = SCENE_OVERRIDE_FIELDS.get(field)
  if (!entries) return undefined
  const claims = compact(
    entries.map(({ raw, field: definition }) => rawClaim(raw, definition, field, input))
  )
  return claims.length > 0 ? Object.assign({}, ...claims) : undefined
}

/** Writes the style fields of a layer as its own record does. */
export type NodeFieldsWriter = (node: SceneNode) => KiwiNodeChange

/** A layer's record in its component's coordinates, which instance claims are written in. */
function unscaledNodeFields(
  context: SceneNodeToKiwiContext,
  writeNodeFields: NodeFieldsWriter,
  instance: SceneNode,
  target: SceneNode
): KiwiNodeChange {
  const scale = validScale(instance)
  if (scale === 1) {
    return writeNodeFields(target)
  }
  return writeNodeFields(
    asResolved(context, { ...target, ...scaleNodeChanges(target, 1 / scale, false) })
  )
}

/** One raw field of a claim, serialized by the kind of its scene field. */
function rawClaim(
  raw: string,
  definition: OverrideField,
  field: InstanceField,
  { context, instance, target, nodeFields }: ClaimInput
): Omit<KiwiSymbolOverridePayload, 'guidPath'> | undefined {
  switch (definition.kind) {
    case 'node': {
      const record = nodeFields()
      const claimed = raw in record ? record[raw] : definition.absent
      return claimed === undefined ? undefined : { [raw]: claimed }
    }
    case 'scalar':
      // A length, such as a font size, is claimed in the component's space, as it scales.
      return { [raw]: scaleFieldValue(field, target[field], 1 / validScale(instance)) }
    case 'visible':
      return { visible: target.visible }
    case 'text': {
      // The characters with their styled ranges and lines, as the layer's own record writes them;
      // the claimed layer shows the recorded text unless an assignment outranks it.
      return { textData: { ...nodeFields().textData, characters: target.text } }
    }
    case 'text-style':
      return {
        styleIdForText: target.textStyleId
          ? exportedStyleReference(context, target.textStyleId, 'TEXT')
          : structuredClone(CLEARED_STYLE)
      }
    case 'paint':
      return raw === 'fillPaints'
        ? { fillPaints: createFillPaints(context, target) }
        : { strokePaints: createStrokePaints(context, target) }
    case 'size':
      return { size: unscaledRootSize(instance, target) }
    case 'layout-distance':
      return componentLengthClaim(raw, target[field], instance)
    case 'layout-mode':
      return layoutModeClaim(raw, target[field], context.graph, target)
    case 'variable-modes': {
      const modes = claimedVariableModes(context, target)
      return modes.entries.length > 0 ? { variableModeBySetMap: modes } : undefined
    }
    default:
      return undefined
  }
}

function paintBindingOverride(
  context: SceneNodeToKiwiContext,
  target: SceneNode,
  bindingField: string
): Partial<Pick<KiwiSymbolOverridePayload, 'fillPaints' | 'strokePaints'>> | undefined {
  const paint = paintBindingTarget(bindingField)
  if (paint?.list === 'fills') return { fillPaints: createFillPaints(context, target) }
  if (paint?.list === 'strokes') return { strokePaints: createStrokePaints(context, target) }
  return undefined
}

/** A binding override is a paint claim for paint colours and a consumption entry otherwise. */
function bindingClaim(
  { context, instance, target }: ClaimInput,
  bindingField: string
): Omit<KiwiSymbolOverridePayload, 'guidPath'> | undefined {
  const paints = paintBindingOverride(context, target, bindingField)
  if (paints) return paints
  const entry = overrideVariableBindingEntry(
    bindingField,
    target,
    instance,
    context.graph,
    context.varIdToGuid
  )
  return entry ? { parameterConsumptionMap: { entries: [entry] } } : undefined
}

function overrideClaim(
  claimed: Omit<ClaimInput, 'nodeFields'> & {
    records: Map<string, KiwiNodeChange>
    writeNodeFields: NodeFieldsWriter
  },
  field: string,
  path: GUID[],
  counter: { value: number }
): KiwiSymbolOverridePayload | undefined {
  const target = exportedNode(claimed.context, claimed.target)
  const nodeFields = () => {
    let record = claimed.records.get(target.id)
    if (!record) {
      record = unscaledNodeFields(
        claimed.context,
        claimed.writeNodeFields,
        claimed.instance,
        target
      )
      claimed.records.set(target.id, record)
    }
    return record
  }
  const input: ClaimInput = { ...claimed, target, nodeFields }
  if (field === 'componentId')
    return exportedSwapOverride(input.context, input.target, path, counter)
  const assignedPropertyId = overriddenAssignmentId(field)
  if (assignedPropertyId !== undefined) {
    return assignmentOverride(input.context, input.target, assignedPropertyId, path, counter)
  }
  const binding = overriddenBindingField(field)
  const claim =
    binding === null ? registryClaim(field as InstanceField, input) : bindingClaim(input, binding)
  return claim && { guidPath: { guids: path }, ...claim }
}

/**
 * The paint lists a layer binds a color in. A variable's color replaces a bound paint where the
 * layer sits, opacity included, so the layer shows it as recorded only until the color changes,
 * and a claim writes the paint as the layer draws it.
 */
function boundPaintLists(layer: SceneNode): Set<string> {
  const lists = new Set<string>()
  for (const field of Object.keys(layer.boundVariables)) {
    const paint = paintBindingTarget(field)
    if (paint) lists.add(paint.list)
  }
  return lists
}

/**
 * A layer as its claims write it: with the values its owner records for it, as a sync shows
 * them, so a claim says what the instance overrides rather than what the copy holds now. A field
 * a component property drives claims what the property shows, as the sync leaves it. The
 * instance itself is its own record.
 */
function claimedLayer(graph: SceneGraph, instance: SceneNode, target: SceneNode): SceneNode {
  const path = parseInstanceLayerId(target.id)?.path
  const owner = graph.getNode(instanceScope(instance).owner)
  if (target === instance || !path || !owner) return target
  const source = instanceLayerSource(graph, target)
  const driven = source ? propertyDrivenFields(graph, target, source) : new Set<string>()
  const shownPaints = boundPaintLists(target)
  const recorded = overrideValueChanges(
    instanceOverridesAt(owner.instanceOverrides, path),
    target.componentScale,
    target.boundVariables,
    (field) => driven.has(field) || shownPaints.has(field)
  )
  // Recorded strokes hold the line values of when they were recorded; recorded line fields since
  // win, as a new copy draws them, and a bound one shows what its variable resolves to.
  applySyncedStrokeLines(
    target,
    recorded,
    (field) => Object.hasOwn(recorded, field) || Object.hasOwn(target.boundVariables, field)
  )
  const differs = Object.entries(recorded).some(
    ([field, value]) => !isEqual(value, target[field as keyof SceneNode])
  )
  return differs ? { ...target, ...recorded } : target
}

function writtenOnlyOnOwnRecord(context: SceneNodeToKiwiContext, field: string): boolean {
  const propertyId = overriddenAssignmentId(field)
  const isSlot =
    propertyId !== undefined &&
    context.componentPropertyDefinitionsById.get(propertyId)?.type === 'SLOT'
  return field === 'componentId' || isSlot
}

/**
 * Every override this instance records, as full-path claims, and the property values it gives
 * the nested instances it holds.
 */
export function serializeRuntimePropertyOverrides(
  context: SceneNodeToKiwiContext,
  instance: SceneNode,
  localIdCounter: { value: number },
  writeNodeFields: NodeFieldsWriter
): KiwiSymbolOverridePayload[] {
  const result: KiwiSymbolOverridePayload[] = []
  const resolveGuid = instanceGuidResolver(context, localIdCounter)
  // A layer with several overridden fields is addressed once; the resolver keeps the GUIDs it makes.
  const addresses = new Map<string, GUID[] | undefined>()
  const addressOf = (target: SceneNode): GUID[] | undefined => {
    if (!addresses.has(target.id))
      addresses.set(target.id, instanceExportAddress(instance, target, resolveGuid))
    const address = addresses.get(target.id)
    return address && [...address]
  }
  const records = new Map<string, KiwiNodeChange>()
  const claimed = new Map<string, SceneNode>()
  const claimedOf = (target: SceneNode): SceneNode => {
    let layer = claimed.get(target.id)
    if (!layer) {
      layer = claimedLayer(context.graph, instance, target)
      claimed.set(target.id, layer)
    }
    return layer
  }
  forEachExportedOverride(context.graph, instance, (target, field, value) => {
    if (target === instance && writtenOnlyOnOwnRecord(context, field)) return
    const address = addressOf(target)
    if (!address) return
    const entry = overriddenPluginDataEntry(field)
    if (entry) {
      // Figma removes an entry by claiming it with an empty value.
      const claimed = typeof value === 'string' ? value : ''
      const pluginData = [{ pluginID: entry.pluginId, key: entry.key, value: claimed }]
      result.push({ guidPath: { guids: address }, pluginData })
      return
    }
    const claim = overrideClaim(
      { context, instance, target: claimedOf(target), records, writeNodeFields },
      field,
      address,
      localIdCounter
    )
    if (claim) result.push(claim)
  })
  const visit = (node: SceneNode): void => {
    if (node.type === 'INSTANCE' && node.id !== instance.id) {
      const address = addressOf(node)
      const assignments = address ? nestedPropertyAssignments(context, node, localIdCounter) : []
      if (address && assignments.length > 0)
        result.push({ guidPath: { guids: address }, componentPropAssignments: assignments })
    }
    // Slot content the instance owns carries its own values; it has no component address.
    if (ownsSlotContent(context.graph, node)) return
    for (const child of context.graph.getChildren(node.id)) visit(child)
  }
  visit(instance)
  return result
}

function overridePathKey(payload: KiwiSymbolOverridePayload): string | null {
  const guids = payload.guidPath?.guids
  return guids?.length
    ? guids.map(({ sessionID, localID }) => `${sessionID}:${localID}`).join('/')
    : null
}

function assignmentKey(assignment: unknown): string {
  const defID =
    typeof assignment === 'object' && assignment !== null && 'defID' in assignment
      ? assignment.defID
      : undefined
  return JSON.stringify(defID ?? assignment)
}

function mergedAssignments(
  earlier: KiwiSymbolOverridePayload,
  later: KiwiSymbolOverridePayload
): KiwiSymbolOverridePayload {
  const before = earlier.componentPropAssignments
  const after = later.componentPropAssignments
  if (!Array.isArray(before) || !Array.isArray(after)) {
    return {}
  }
  const byProperty = new Map<string, unknown>()
  for (const assignment of [...before, ...after]) {
    byProperty.set(assignmentKey(assignment), assignment)
  }
  return { componentPropAssignments: [...byProperty.values()] }
}

/** An instance's record holds one list for every plugin-data entry it changes on a layer. */
function mergedPluginClaims(
  earlier: KiwiSymbolOverridePayload,
  later: KiwiSymbolOverridePayload
): Pick<KiwiSymbolOverridePayload, 'pluginData'> {
  if (!earlier.pluginData || !later.pluginData) return {}
  return { pluginData: mergedPluginRecords(earlier.pluginData, later.pluginData) }
}

export function mergeOverrides(
  symbolOverrides: KiwiSymbolOverridePayload[],
  newOverrides: KiwiSymbolOverridePayload[]
): void {
  // The last override at each path, indexed once: instances can carry thousands of overrides.
  const lastAt = new Map<string, number>()
  symbolOverrides.forEach((existing, index) => {
    const key = overridePathKey(existing)
    if (key) lastAt.set(key, index)
  })
  for (const override of newOverrides) {
    const pathKey = overridePathKey(override)
    const existingIndex = pathKey ? (lastAt.get(pathKey) ?? -1) : -1
    if (existingIndex < 0) {
      if (pathKey) lastAt.set(pathKey, symbolOverrides.length)
      symbolOverrides.push(override)
    } else
      symbolOverrides[existingIndex] = {
        ...symbolOverrides[existingIndex],
        ...override,
        ...mergeVariableConsumptionMaps(symbolOverrides[existingIndex], override),
        ...mergeVariableModeClaims(symbolOverrides[existingIndex], override),
        ...mergedAssignments(symbolOverrides[existingIndex], override),
        ...mergedPluginClaims(symbolOverrides[existingIndex], override)
      }
  }
}
