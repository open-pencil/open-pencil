import {
  CLEARED_STYLE,
  type OverrideField,
  SCENE_OVERRIDE_FIELDS
} from '#fig/instance-overrides/fields'
import { compact } from 'es-toolkit'
import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  forEachInstanceOverride,
  getInstanceOverride,
  overriddenAssignmentId,
  overriddenBindingField
} from '@open-pencil/scene-graph/instances/overrides'
import type { GUID, Vector } from '@open-pencil/scene-graph/primitives'
import { scaleNodeChanges } from '@open-pencil/scene-graph/scaling'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import { paintBindingTarget } from '@open-pencil/scene-graph/variables'

import { instanceExportAddress } from '../instance/geometry'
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
  isDescendantOf,
  type KiwiNodeChange,
  type KiwiSymbolOverridePayload,
  type SceneNodeToKiwiContext
} from './context'
import { fillsOwnSizingAxis } from './fill-sizing'
import { asResolved, exportedNode } from './resolved-bindings'
import { claimedVariableModes } from './variable-modes'

function unscaledRootSize(instance: SceneNode, target: SceneNode): Vector {
  const scale = instance.componentScale
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid instance uniform scale')
  return { x: target.width / scale, y: target.height / scale }
}

function exportedSwapOverride(
  { context, owner, target }: ClaimInput,
  path: GUID[],
  counter: { value: number }
): KiwiSymbolOverridePayload | undefined {
  if (target.type !== 'INSTANCE' || !target.componentId) return undefined
  // A structural swap would take precedence over a nested instance's own assignment.
  const ref = target.componentPropertyReferences.find((item) => item.field === 'INSTANCE_SWAP')
  if (
    ref &&
    owner.componentPropertyAssignments[ref.propertyId] === target.componentId &&
    context.componentPropertyDefinitionsById.get(ref.propertyId)?.type === 'INSTANCE_SWAP'
  )
    return undefined
  const component = getOrCreateNodeGuid(context, target.componentId, counter)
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
  const scale = instance.componentScale
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid instance uniform scale')
  return { [raw]: value / scale }
}

interface ClaimInput {
  context: SceneNodeToKiwiContext
  instance: SceneNode
  owner: SceneNode
  target: SceneNode
  /** The recorded override value, when the override stored one. */
  value: unknown
  /** The target's own record, written once however many of its fields are claimed. */
  nodeFields: () => KiwiNodeChange
}

/**
 * The claim an instance override serializes to, by the kind of its scene field. This is the
 * export side of the same registry materialization records claims from.
 */
function registryClaim(
  field: keyof SceneNode,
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
  { context, instance, owner }: Pick<ClaimInput, 'context' | 'instance' | 'owner'>,
  writeNodeFields: NodeFieldsWriter,
  target: SceneNode
): KiwiNodeChange {
  const scale = instance.componentScale
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid instance uniform scale')
  // Serialize the entire text record against the authored string, including ranges and lines.
  const literal =
    target.boundVariables.text &&
    (getInstanceOverride(instance.instanceOverrides, instance.id, target.id, 'textFallback') ??
      getInstanceOverride(owner.instanceOverrides, owner.id, target.id, 'textFallback'))
  if (typeof literal === 'string' && literal !== target.text)
    target = asResolved(context, { ...target, text: literal })
  if (scale === 1) {
    return writeNodeFields(target)
  }
  return writeNodeFields(
    asResolved(context, { ...target, ...scaleNodeChanges(target, 1 / scale, false) })
  )
}

/** A nested instance also records the layers its properties drive. Writing an inherited
 * value again on the outer instance would turn it into a higher-priority layer edit. */
function inheritedPropertyLayer(
  { context, instance, owner, target }: ClaimInput,
  { kind, scene }: OverrideField
): boolean {
  if (owner.id === instance.id || (kind !== 'text' && kind !== 'visible')) return false
  const field = kind === 'text' ? 'TEXT' : 'VISIBLE'
  const ref = target.componentPropertyReferences.find((item) => item.field === field)
  const claims = instance.instanceOverrides.descendants.get(target.id)
  const bound = kind === 'text' && target.boundVariables.text
  if (
    bound
      ? claims?.has('textFallback') || claims?.has('text')
      : !ref || !Object.hasOwn(owner.componentPropertyAssignments, ref.propertyId)
  )
    return false
  const sourceId = claims?.get('sourceComponentId')
  const source = typeof sourceId === 'string' && context.graph.getNode(sourceId)
  return (
    !!source &&
    (!bound || bound === source.boundVariables.text) &&
    scene.every((key) => isEqual(target[key], source[key]))
  )
}

/** One raw field of a claim, serialized by the kind of its scene field. */
function rawClaim(
  raw: string,
  definition: OverrideField,
  field: keyof SceneNode,
  input: ClaimInput
): Omit<KiwiSymbolOverridePayload, 'guidPath'> | undefined {
  if (inheritedPropertyLayer(input, definition)) return undefined
  const { context, instance, owner, target, nodeFields } = input
  switch (definition.kind) {
    case 'node': {
      const record = nodeFields()
      const claimed = raw in record ? record[raw] : definition.absent
      return claimed === undefined ? undefined : { [raw]: claimed }
    }
    case 'scalar':
      return definition.length
        ? componentLengthClaim(raw, target[field], instance)
        : { [raw]: target[field] }
    case 'visible':
      return { visible: target.visible }
    case 'text': {
      const { textData } = nodeFields()
      // Only a characters claim carries a string. A bound record already uses its fallback.
      if (!target.boundVariables.text && typeof input.value === 'string')
        return { textData: { ...textData, characters: input.value } }
      return { textData }
    }
    case 'text-style':
      return {
        styleIdForText: target.textStyleId
          ? exportedStyleReference(context, target.textStyleId)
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
      const modes = claimedVariableModes(context, instance, owner, target)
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
      record = unscaledNodeFields(claimed, claimed.writeNodeFields, target)
      claimed.records.set(target.id, record)
    }
    return record
  }
  const input: ClaimInput = { ...claimed, target, nodeFields }
  if (field === 'textFallback') field = 'text'
  if (field === 'componentId') return exportedSwapOverride(input, path, counter)
  const assignedPropertyId = overriddenAssignmentId(field)
  if (assignedPropertyId !== undefined) {
    return assignmentOverride(input.context, input.target, assignedPropertyId, path, counter)
  }
  const binding = overriddenBindingField(field)
  const claim =
    binding === null ? registryClaim(field as keyof SceneNode, input) : bindingClaim(input, binding)
  return claim && { guidPath: { guids: path }, ...claim }
}

/** Every override recorded on this instance and on instances inside it, as full-path claims. */
export function serializeRuntimePropertyOverrides(
  context: SceneNodeToKiwiContext,
  instance: SceneNode,
  localIdCounter: { value: number },
  writeNodeFields: NodeFieldsWriter
): KiwiSymbolOverridePayload[] {
  const result: KiwiSymbolOverridePayload[] = []
  const resolveGuid = instanceGuidResolver(context, localIdCounter)
  // A layer with several overridden fields is addressed once; the resolver keeps the GUIDs it makes.
  const targets = new Map<string, { target: SceneNode; path: GUID[] } | undefined>()
  const findTarget = (targetId: string) => {
    const target = context.graph.getNode(targetId)
    if (!target || (target.id !== instance.id && !isDescendantOf(context, targetId, instance.id)))
      return undefined
    const path = instanceExportAddress(context.graph, instance, target, resolveGuid)
    return path ? { target, path } : undefined
  }
  const resolveTarget = (owner: SceneNode, nodeId: string) => {
    const targetId = nodeId || owner.id
    if (!targets.has(targetId)) targets.set(targetId, findTarget(targetId))
    const found = targets.get(targetId)
    return found && { target: found.target, path: [...found.path] }
  }
  const visit = (node: SceneNode): void => {
    if (node.type === 'INSTANCE') {
      // Different owners can supply different text fallbacks for the same layer.
      const records = new Map<string, KiwiNodeChange>()
      forEachInstanceOverride(node.instanceOverrides, (nodeId, field, value) => {
        const resolved = resolveTarget(node, nodeId)
        if (!resolved) return
        const claim = overrideClaim(
          {
            context,
            instance,
            owner: node,
            target: resolved.target,
            value,
            records,
            writeNodeFields
          },
          field,
          resolved.path,
          localIdCounter
        )
        if (claim) result.push(claim)
      })
    }
    if (node.type === 'INSTANCE' && node.id !== instance.id) {
      const resolved = resolveTarget(node, node.id)
      const assignments = resolved
        ? nestedPropertyAssignments(context, instance, node, localIdCounter)
        : []
      if (resolved && assignments.length > 0)
        result.push({ guidPath: { guids: resolved.path }, componentPropAssignments: assignments })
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
        ...mergedAssignments(symbolOverrides[existingIndex], override)
      }
  }
}
