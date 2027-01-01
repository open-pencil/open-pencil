import { readBehaviour, renameBehaviourProperties, withBehaviour } from '../behaviours/model'
import { mapTransitionVariables, transitionVariableIds } from '../behaviours/transition'
import { cloneNodeProps } from '../copy'
import { parseOverridePathKey } from '../instances/layer-ids'
import { overriddenBindingField, remapInstanceOverrideState } from '../instances/overrides'
import { transferredReference } from '../instances/own-content'
import { interactionVariableIds, mapInteractionReferences } from '../interactions'
import { keyframeVariableIds, mapKeyframeVariables } from '../motion/variables'
import { referencedStyleIds } from '../shared-styles'
import { mapSlideVariables, slideVariableIds } from '../slides/motion'
import { styleRunReferences } from '../text/references'
import type { ComponentPropertyType, SceneNode } from '../types'
import { requireTransferReference as required } from './references'
import { remappedResourceReferences } from './resources'
import type { VariableTransferReferences } from './variables'

export function semanticTransferReferences(node: SceneNode): string[] {
  const runs = styleRunReferences(node.styleRuns)
  const behaviour = readBehaviour(node)
  return [
    ...(node.componentId ? [node.componentId] : []),
    ...Object.values(node.boundVariables),
    ...(behaviour ? transitionVariableIds(behaviour) : []),
    ...interactionVariableIds(node.interactions),
    ...slideVariableIds(node),
    ...keyframeVariableIds(node),
    ...runs.variables,
    ...referencedStyleIds(node),
    ...Object.entries(node.componentPropertyAssignments).flatMap(([id, value]) => [id, value]),
    ...node.componentPropertyReferences.map((reference) => reference.propertyId),
    ...node.componentPropertyDefinitions.flatMap((definition) => [
      definition.id,
      ...(definition.type === 'INSTANCE_SWAP' && definition.defaultValue
        ? [definition.defaultValue]
        : [])
    ]),
    ...[...node.instanceOverrides.layers.keys()].flatMap(parseOverridePathKey),
    ...[
      ...node.instanceOverrides.self,
      ...[...node.instanceOverrides.layers.values()].flatMap((fields) => [...fields])
    ].flatMap(([field, value]) =>
      typeof value === 'string' &&
      (field === 'componentId' || overriddenBindingField(field) !== null)
        ? [value]
        : []
    )
  ]
}

export interface NodeTransferReferences extends VariableTransferReferences {
  nodes: ReadonlyMap<string, string>
  styles: ReadonlyMap<string, string>
  properties: ReadonlyMap<string, string>
  propertyTypes: ReadonlyMap<string, ComponentPropertyType>
}

export interface NodeTransferOptions {
  /**
   * Let go of a binding to a variable the transfer does not carry, such as one a file kept after
   * the variable was deleted, and keep the layer's own value, as transitions and keyframes are.
   * Without it such a binding is refused, as checking a prepared transfer needs.
   */
  releaseUncarriedVariables?: boolean
}

/** Prepare runtime references without rewriting original format identities or ordinary text. */
export function prepareNodeTransfer(
  source: SceneNode,
  refs: NodeTransferReferences,
  options: NodeTransferOptions = {}
): Partial<SceneNode> {
  const node = (id: string) => required(refs.nodes, id, 'node')
  const variable = options.releaseUncarriedVariables
    ? (id: string) => refs.variables.get(id)
    : (id: string) => required(refs.variables, id, 'variable')
  const property = (id: string) => required(refs.properties, id, 'property')
  const style = (id: string) => required(refs.styles, id, 'style')
  // A text link to a layer the transfer leaves behind keeps naming it.
  const link = (id: string) => refs.nodes.get(id) ?? id
  const propertyValue = (id: string, value: string): string => {
    const type = refs.propertyTypes.get(id)
    if (!type) throw new Error(`Missing property transfer type: ${id}`)
    return type === 'INSTANCE_SWAP' && value ? node(value) : value
  }
  const values = (entries: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(entries).map(([id, value]) => [property(id), propertyValue(id, value)])
    )
  const result = cloneNodeProps(source, null)
  result.componentId = source.componentId ? node(source.componentId) : null
  result.instanceOverrides = remapInstanceOverrideState(source.instanceOverrides, {
    node,
    variable,
    collection: (id) => refs.collections.get(id),
    property: (id) => refs.properties.get(id),
    swapProperty: (id) => refs.propertyTypes.get(id) === 'INSTANCE_SWAP',
    // A value kept for a layer a variant switch removed may name a component nothing brings
    // along; it keeps naming it, as a text link to a layer left behind does.
    swapValue: (id) => refs.nodes.get(id) ?? id,
    style: (id) => refs.styles.get(id) ?? id,
    mode: (id) => refs.modes.get(id) ?? id,
    link,
    target: link
  })
  Object.assign(
    result,
    remappedResourceReferences(source, {
      variable,
      collection: (id) => required(refs.collections, id, 'collection'),
      mode: (id) => required(refs.modes, id, 'mode'),
      style,
      layer: link
    })
  )
  // A connector keeps the layers it was attached to when they are left behind; the end becomes
  // free where nothing by that ID exists, as a pasted Figma connector does.
  for (const field of ['connectorStart', 'connectorEnd'] as const) {
    const endpoint = result[field]
    if (endpoint?.nodeId) endpoint.nodeId = refs.nodes.get(endpoint.nodeId) ?? endpoint.nodeId
  }
  result.componentPropertyDefinitions = source.componentPropertyDefinitions.map((definition) => ({
    ...structuredClone(definition),
    id: property(definition.id),
    defaultValue: propertyValue(definition.id, definition.defaultValue)
  }))
  // A reference to a property that neither the transfer nor its destination defines names nothing.
  result.componentPropertyReferences = source.componentPropertyReferences.flatMap((reference) => {
    const propertyId = refs.properties.get(reference.propertyId)
    return propertyId ? [transferredReference(reference, propertyId, refs.nodes)] : []
  })
  result.componentPropertyAssignments = values(source.componentPropertyAssignments)
  // A behaviour's bindings follow the properties the copy brings, as references do, and its
  // transition the variables; a variable it left behind is let go, and the transition keeps its
  // own value. A binding to a property the copy does not define keeps naming it.
  const behaviour = readBehaviour(source)
  if (behaviour)
    result.pluginData = withBehaviour(
      source,
      mapTransitionVariables(
        renameBehaviourProperties(behaviour, (id) => refs.properties.get(id) ?? id),
        (id) => refs.variables.get(id)
      )
    )
  // So do a slide's transition and a layer's animation.
  if (slideVariableIds(source).length > 0)
    Object.assign(
      result,
      mapSlideVariables(source, (id) => refs.variables.get(id))
    )
  // An interaction goes to the copy of its layer, and keeps naming one left behind.
  if (source.interactions.length > 0)
    result.interactions = mapInteractionReferences(source.interactions, {
      target: link,
      variable: (id) => refs.variables.get(id)
    })
  // So do a layer's keyframes.
  if (keyframeVariableIds(source).length > 0)
    Object.assign(
      result,
      mapKeyframeVariables(source, (id) => refs.variables.get(id))
    )
  // Variant values are keyed by display names, unlike definition-ID assignments.
  result.componentPropertyValues = { ...source.componentPropertyValues }
  return result
}
