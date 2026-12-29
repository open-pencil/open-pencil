import { uniq } from 'es-toolkit/array'

import type {
  ComponentPropertyReferenceField,
  ComponentPropertyDefinition,
  ComponentPropertyType,
  SceneGraph,
  SceneNode
} from '@open-pencil/scene-graph'
import { componentAssetKey } from '@open-pencil/scene-graph/asset-keys'
import {
  applyComponentPropertyValue,
  recordAssignmentOverride,
  componentPropertyDefinitions as sharedComponentPropertyDefinitions,
  removeComponentProperty,
  createComponentPropertyId,
  exposedInstances,
  instanceExposureIssue,
  resolveComponentPropertyValue,
  resolvedVariantDefinition
} from '@open-pencil/scene-graph/components'
import { cloneNodeProps } from '@open-pencil/scene-graph/copy'

import { becomesComponent, componentWrapProps } from '#core/editor/components/create'
import { measurePropertyText } from '#core/editor/components/properties'
import { wrapNodes } from '#core/editor/structure/container-wrap'
import { graphOf } from '#core/figma-api/graph'

import { assertProxyEditable, raw, updateNode } from './accessors/utils'
import type { NodeProxyInternals, ProxyThis } from './accessors/utils'
import type { FigmaNodeProxy } from './proxy'
import {
  assertSlotSettings,
  figmaSlotSettings,
  mergeSlotSettings,
  type FigmaSlotSettings
} from './slots'
import { addVariantAxis, editVariantAxis, switchVariant, variantPropertiesOf } from './variants'

export { combineComponentsAsVariants } from './variants'

type InstanceSwapPreferredValue = { type: 'COMPONENT' | 'COMPONENT_SET'; key: string }

interface FigmaComponentPropertyDefinition {
  type: ComponentPropertyType
  defaultValue: string | boolean
  preferredValues?: InstanceSwapPreferredValue[]
  variantOptions?: string[]
  description?: string
  slotSettings?: FigmaSlotSettings
}

interface FigmaComponentProperty {
  type: ComponentPropertyType
  value: string | boolean
  preferredValues?: InstanceSwapPreferredValue[]
  variantOptions?: string[]
}

interface FigmaComponentProperties {
  [propertyName: string]: FigmaComponentProperty
}

export function exposeInstanceSwap(
  graph: SceneGraph,
  slots: ReadonlyArray<FigmaNodeProxy>,
  candidates: ReadonlyArray<FigmaNodeProxy>,
  propertyName = 'Instance'
): SceneNode {
  if (slots.length === 0) throw new Error('Provide at least one instance to expose')
  if (candidates.length === 0) throw new Error('Provide at least one candidate component')
  const name = propertyName.trim()
  if (!name) throw new Error('Property name must not be empty')
  const slotNodes = slots.map((slot) => graph.getNode(slot.id))
  if (new Set(slotNodes.map((node) => node?.id)).size !== slotNodes.length)
    throw new Error('exposeInstanceSwap requires distinct INSTANCE nodes')
  if (!slotNodes.every((node): node is SceneNode => node?.type === 'INSTANCE'))
    throw new Error('exposeInstanceSwap requires INSTANCE nodes')
  if (
    slotNodes.some((node) =>
      node.componentPropertyReferences.some((ref) => ref.field === 'INSTANCE_SWAP')
    )
  )
    throw new Error('Instance already has an INSTANCE_SWAP property')
  const candidateNodes = candidates.map((candidate) => graph.getNode(candidate.id))
  if (
    !candidateNodes.every(
      (node): node is SceneNode => node?.type === 'COMPONENT' || node?.type === 'COMPONENT_SET'
    )
  )
    throw new Error('Candidates must be COMPONENT or COMPONENT_SET nodes')
  const candidateIds = uniq(candidateNodes.map((node) => node.id))
  if (candidateIds.length !== candidateNodes.length) throw new Error('Candidates must be distinct')
  const host = findPropertyHost(graph, slotNodes[0].parentId)
  if (!host) throw new Error('Instance must be nested inside a COMPONENT or COMPONENT_SET')
  if (host.componentPropertyDefinitions.some((definition) => definition.name === name))
    throw new Error(`A component property named "${name}" already exists`)
  if (!slotNodes.every((node) => findPropertyHost(graph, node.parentId)?.id === host.id))
    throw new Error('All instances must belong to the same component or component set')
  const definition: ComponentPropertyDefinition = {
    id: createComponentPropertyId(),
    name,
    type: 'INSTANCE_SWAP',
    defaultValue: slotNodes[0].componentId ?? candidateIds[0],
    preferredValues: candidateIds
  }
  graph.updateNode(host.id, {
    componentPropertyDefinitions: [...host.componentPropertyDefinitions, definition]
  })
  for (const node of slotNodes) {
    graph.updateNode(node.id, {
      componentPropertyReferences: [
        ...node.componentPropertyReferences,
        { propertyId: definition.id, field: 'INSTANCE_SWAP' }
      ]
    })
  }
  return host
}

function findPropertyHost(graph: SceneGraph, nodeId: string | null): SceneNode | null {
  let current = nodeId ? graph.getNode(nodeId) : null
  let fallback: SceneNode | null = null
  while (current) {
    if (current.type === 'COMPONENT_SET') return current
    if (current.type === 'COMPONENT' && !fallback) fallback = current
    current = current.parentId ? graph.getNode(current.parentId) : null
  }
  return fallback
}

function propertyName(definition: ComponentPropertyDefinition): string {
  return definition.type === 'VARIANT' ? definition.name : `${definition.name}#${definition.id}`
}

function preferredValues(graph: SceneGraph, ids: string[]): InstanceSwapPreferredValue[] {
  return ids.flatMap((id) => {
    const node = graph.getNode(id)
    return node && (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET')
      ? [{ type: node.type, key: componentAssetKey(node) }]
      : []
  })
}

/**
 * Preferred values as the document keeps them: a component that has published no key is named by
 * its ID, as the key `component.key` gives for it is derived from that.
 */
function storedPreferredValues(
  graph: SceneGraph,
  values: readonly InstanceSwapPreferredValue[]
): string[] {
  const keys = new Set(values.map(({ key }) => key))
  const ids = new Map<string, string>()
  for (const node of graph.getAllNodes()) {
    if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET') continue
    if (node.componentKey !== null || node.sourceLibraryKey !== null) continue
    const key = componentAssetKey(node)
    if (keys.has(key)) ids.set(key, node.id)
  }
  return values.map(({ key }) => ids.get(key) ?? key)
}

function propertyMetadata(
  target: ProxyThis,
  definition: ComponentPropertyDefinition,
  includeVariantOptions: boolean
): Pick<
  FigmaComponentPropertyDefinition,
  'preferredValues' | 'variantOptions' | 'description' | 'slotSettings'
> {
  const metadata: Pick<
    FigmaComponentPropertyDefinition,
    'preferredValues' | 'variantOptions' | 'description' | 'slotSettings'
  > = {}
  if (definition.description) metadata.description = definition.description
  if (definition.slotSettings) metadata.slotSettings = figmaSlotSettings(definition.slotSettings)
  if (definition.preferredValues) {
    metadata.preferredValues = preferredValues(graphOf(target), definition.preferredValues)
  }
  if (includeVariantOptions && definition.variantOptions) {
    metadata.variantOptions = [...definition.variantOptions]
  }
  return metadata
}
function definitions(
  target: ProxyThis,
  internals: NodeProxyInternals
): Record<string, FigmaComponentPropertyDefinition> {
  const node = raw(target, internals)
  if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET') return {}
  const scene = graphOf(target)
  const resolved =
    node.type === 'COMPONENT_SET'
      ? node.componentPropertyDefinitions.map((item) =>
          resolvedVariantDefinition(scene, node, item)
        )
      : node.componentPropertyDefinitions
  return Object.fromEntries(
    resolved.map((definition) => [
      propertyName(definition),
      {
        type: definition.type,
        defaultValue:
          definition.type === 'BOOLEAN'
            ? definition.defaultValue === 'true'
            : definition.defaultValue,
        ...propertyMetadata(target, definition, true)
      }
    ])
  )
}

function componentProperties(
  target: ProxyThis,
  internals: NodeProxyInternals
): FigmaComponentProperties {
  const node = raw(target, internals)
  if (node.type !== 'INSTANCE') return {}
  // A variant value is the instance's own variant, as Figma reports it, not an assignment.
  const variant = variantPropertiesOf(graphOf(target), node)
  return Object.fromEntries(
    sharedComponentPropertyDefinitions(graphOf(target), node).map((definition) => {
      const own =
        definition.type === 'VARIANT' && variant && Object.hasOwn(variant, definition.name)
          ? variant[definition.name]
          : undefined
      const assigned = node.componentPropertyAssignments[definition.id] ?? definition.defaultValue
      const value = own ?? assigned
      return [
        propertyName(definition),
        {
          type: definition.type,
          value: definition.type === 'BOOLEAN' ? value === 'true' : value,
          ...propertyMetadata(target, definition, false)
        }
      ]
    })
  )
}

function findDefinition(
  target: ProxyThis,
  internals: NodeProxyInternals,
  name: string
): ComponentPropertyDefinition | null {
  const node = raw(target, internals)
  const defs =
    node.type === 'INSTANCE'
      ? sharedComponentPropertyDefinitions(graphOf(target), node)
      : node.componentPropertyDefinitions
  return (
    defs.find(
      (definition) =>
        propertyName(definition) === name ||
        (definition.type === 'VARIANT' && definition.name === name)
    ) ?? null
  )
}

function editPropertyDefinitions(
  target: ProxyThis,
  internals: NodeProxyInternals,
  propertyNameValue: string,
  changes: {
    name?: string
    defaultValue?: string | boolean
    preferredValues?: InstanceSwapPreferredValue[]
    description?: string
    slotSettings?: FigmaSlotSettings
  }
): string {
  const node = raw(target, internals)
  if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET')
    throw new Error('editComponentProperty() can only be called on components')
  const definition = findDefinition(target, internals, propertyNameValue)
  if (!definition && node.type === 'COMPONENT_SET')
    throw new Error('in editComponentProperty: Invalid variant property name')
  if (!definition) throw new Error(`Unknown component property: ${propertyNameValue}`)
  if (definition.type === 'VARIANT') {
    assertProxyEditable(target, internals)
    return editVariantAxis(graphOf(target), node, definition, changes)
  }
  if (
    changes.defaultValue !== undefined &&
    !['BOOLEAN', 'TEXT', 'INSTANCE_SWAP'].includes(definition.type)
  ) {
    throw new Error(`defaultValue is not supported for ${definition.type} properties`)
  }
  const updatedName = changes.name?.trim()
  if (updatedName === '') throw new Error('Property name must not be empty')
  const updated: ComponentPropertyDefinition = { ...definition }
  if (updatedName) updated.name = updatedName
  if (changes.defaultValue !== undefined) {
    updated.defaultValue =
      definition.type === 'BOOLEAN'
        ? String(changes.defaultValue === true || changes.defaultValue === 'true')
        : String(changes.defaultValue)
  }
  if (changes.preferredValues) {
    updated.preferredValues = storedPreferredValues(graphOf(target), changes.preferredValues)
  }
  if (changes.description !== undefined) updated.description = changes.description
  assertSlotSettings(definition.type, changes.slotSettings)
  if (changes.slotSettings)
    updated.slotSettings = mergeSlotSettings(definition.slotSettings, changes.slotSettings)
  updateNode(target, internals, {
    componentPropertyDefinitions: node.componentPropertyDefinitions.map((item) =>
      item.id === definition.id ? updated : item
    )
  })
  return propertyName(updated)
}
function propertyReferenceField(field: string): ComponentPropertyReferenceField {
  if (field === 'mainComponent') return 'INSTANCE_SWAP'
  if (field === 'slotContentId') return 'SLOT_CONTENT'
  return field === 'characters' ? 'TEXT' : 'VISIBLE'
}

/**
 * Definitions a layer's references can name: those of the component it is part of, or of the
 * instance's component when it is a layer of an instance.
 */
function referableDefinitions(g: SceneGraph, node: SceneNode): ComponentPropertyDefinition[] {
  let owner = node.parentId ? g.getNode(node.parentId) : undefined
  while (owner && owner.type !== 'CANVAS') {
    if (owner.type === 'INSTANCE') return sharedComponentPropertyDefinitions(g, owner)
    if (owner.type === 'COMPONENT') {
      const set = owner.parentId ? g.getNode(owner.parentId) : undefined
      return [
        ...owner.componentPropertyDefinitions,
        ...(set?.type === 'COMPONENT_SET' ? set.componentPropertyDefinitions : [])
      ]
    }
    owner = owner.parentId ? g.getNode(owner.parentId) : undefined
  }
  return []
}

/** Figma's names: `slotContentId` is what a slot frame reports for its slot property. */
function propertyReferenceName(field: ComponentPropertyReferenceField): string {
  if (field === 'INSTANCE_SWAP') return 'mainComponent'
  if (field === 'SLOT_CONTENT') return 'slotContentId'
  return field === 'TEXT' ? 'characters' : 'visible'
}
function applyProperty(
  target: ProxyThis,
  node: SceneNode,
  definition: ComponentPropertyDefinition,
  value: string | boolean
): void {
  const scene = graphOf(target)
  const result = applyComponentPropertyValue(scene, node.id, definition, String(value))
  if (!result) throw new Error(`Unable to apply component property: ${propertyName(definition)}`)
  recordAssignmentOverride(scene, node.id, definition.id)
  measurePropertyText({ graph: scene }, node.id, definition)
}
export function installComponentPropertyAccessors(
  prototype: object,
  internals: NodeProxyInternals
): void {
  Object.defineProperties(prototype, {
    componentPropertyDefinitions: {
      get(this: ProxyThis) {
        return definitions(this, internals)
      }
    },
    componentPropertyReferences: {
      get(this: ProxyThis) {
        const node = raw(this, internals)
        // Any layer in a component or instance, and a component itself, has references, as in
        // Figma (desktop 126); anything else, a placed instance included, has none.
        const holder = node.parentId
          ? graphOf(this).closest(
              node.parentId,
              (ancestor) => ancestor.type === 'COMPONENT' || ancestor.type === 'INSTANCE'
            )
          : undefined
        if (node.type !== 'COMPONENT' && !holder) return null
        // References name properties by key, `Name#id`, as componentPropertyDefinitions does.
        const definitions = referableDefinitions(graphOf(this), node)
        return Object.fromEntries(
          node.componentPropertyReferences.map((reference) => {
            const definition = definitions.find((item) => item.id === reference.propertyId)
            return [
              propertyReferenceName(reference.field),
              definition ? propertyName(definition) : reference.propertyId
            ]
          })
        )
      },
      set(this: ProxyThis, value: Record<string, string> | null) {
        if (value === null) {
          updateNode(this, internals, { componentPropertyReferences: [] })
          return
        }
        const definitions = referableDefinitions(graphOf(this), raw(this, internals))
        updateNode(this, internals, {
          componentPropertyReferences: Object.entries(value).map(([field, key]) => ({
            propertyId:
              definitions.find((definition) => propertyName(definition) === key)?.id ?? key,
            field: propertyReferenceField(field)
          }))
        })
      }
    },
    componentProperties: {
      get(this: ProxyThis) {
        return componentProperties(this, internals)
      }
    },
    variantProperties: {
      get(this: ProxyThis) {
        return variantPropertiesOf(graphOf(this), raw(this, internals))
      }
    },
    isExposedInstance: {
      get(this: ProxyThis) {
        const node = raw(this, internals)
        if (node.type !== 'INSTANCE') return false
        if (node.isExposedInstance) return true
        // A copy inside an instance reports what its source in the component says.
        const owner = node.parentId
          ? graphOf(this).closest(node.parentId, (item) => item.type === 'INSTANCE')
          : undefined
        return !!owner && exposedInstances(graphOf(this), owner).includes(node)
      },
      set(this: ProxyThis, value: boolean) {
        const node = raw(this, internals)
        if (node.type !== 'INSTANCE')
          throw new Error('isExposedInstance is only supported on instances')
        const issue = instanceExposureIssue(graphOf(this), node)
        if (issue === 'not-in-component')
          throw new Error(
            'Instance must be contained within a component or component set to be exposed.'
          )
        if (issue === 'not-primary') throw new Error('Can only expose primary instances.')
        if (value && issue)
          throw new Error(
            'Can only expose instances that have exposed nested instances or children with component property references.'
          )
        updateNode(this, internals, { isExposedInstance: value })
      }
    },
    exposedInstances: {
      get(this: ProxyThis) {
        const node = raw(this, internals)
        const api = this[internals.api] as { wrapNode(id: string): FigmaNodeProxy }
        return exposedInstances(graphOf(this), node).map((item) => api.wrapNode(item.id))
      }
    },
    setProperties: {
      value(this: ProxyThis, properties: Record<string, string | boolean>) {
        const node = raw(this, internals)
        if (node.type !== 'INSTANCE')
          throw new Error('setProperties() can only be called on instances')
        // Figma checks every name and the variant they make before changing anything.
        const values = Object.entries(properties).map(([name, value]) => {
          const definition = findDefinition(this, internals, name)
          if (!definition)
            throw new Error(
              `in setProperties: Could not find a component property with name: '${name}'`
            )
          return { definition, value }
        })
        const scene = graphOf(this)
        const unresolved = values.find(
          ({ definition, value }) =>
            definition.type === 'INSTANCE_SWAP' &&
            !resolveComponentPropertyValue(scene, String(value))
        )
        if (unresolved)
          throw new Error(
            `Unable to apply component property: ${propertyName(unresolved.definition)}`
          )
        const variant = values.filter(({ definition }) => definition.type === 'VARIANT')
        if (variant.length > 0) switchVariant(scene, node, variant)
        for (const { definition, value } of values) {
          if (definition.type !== 'VARIANT') applyProperty(this, node, definition, value)
        }
      }
    },
    addComponentProperty: {
      value(
        this: ProxyThis,
        name: string,
        type: ComponentPropertyType,
        defaultValue: string | boolean,
        options?: {
          preferredValues?: InstanceSwapPreferredValue[]
          description?: string
          slotSettings?: FigmaSlotSettings
        }
      ) {
        const node = raw(this, internals)
        if (type === 'VARIANT') {
          assertProxyEditable(this, internals)
          return addVariantAxis(graphOf(this), node, name.trim(), String(defaultValue)).name
        }
        if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET')
          throw new Error('addComponentProperty() can only be called on components')
        // A variant's properties are its set's, as Figma keeps them (desktop 126).
        const parent = node.parentId ? graphOf(this).getNode(node.parentId) : undefined
        if (node.type === 'COMPONENT' && parent?.type === 'COMPONENT_SET')
          throw new Error(
            'in addComponentProperty: Can only set component property definitions on a product component'
          )
        const definition: ComponentPropertyDefinition = {
          id: createComponentPropertyId(),
          name: name.trim(),
          type,
          defaultValue:
            type === 'BOOLEAN'
              ? String(defaultValue === true || defaultValue === 'true')
              : String(defaultValue)
        }
        if (options?.preferredValues) {
          definition.preferredValues = storedPreferredValues(graphOf(this), options.preferredValues)
        }
        if (options?.description !== undefined) definition.description = options.description
        assertSlotSettings(type, options?.slotSettings)
        if (type === 'SLOT') {
          definition.preferredValues ??= []
          definition.slotSettings = mergeSlotSettings(undefined, options?.slotSettings ?? {})
        }
        updateNode(this, internals, {
          componentPropertyDefinitions: [...node.componentPropertyDefinitions, definition]
        })
        return propertyName(definition)
      }
    },
    editComponentProperty: {
      value(
        this: ProxyThis,
        name: string,
        changes: {
          name?: string
          defaultValue?: string | boolean
          preferredValues?: InstanceSwapPreferredValue[]
          description?: string
          slotSettings?: FigmaSlotSettings
        }
      ) {
        return editPropertyDefinitions(this, internals, name, changes)
      }
    },
    deleteComponentProperty: {
      value(this: ProxyThis, name: string) {
        const node = raw(this, internals)
        if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET')
          throw new Error('deleteComponentProperty() can only be called on components')
        const definition = findDefinition(this, internals, name)
        // Figma keeps a variant axis: deleting one reads as a name it does not know.
        if (!definition || definition.type === 'VARIANT')
          throw new Error('in deleteComponentProperty: Invalid component property name')
        removeComponentProperty(graphOf(this), node.id, definition.id)
      }
    }
  })
}
/**
 * Makes a component from a layer as Figma's `createComponentFromNode` does: a frame or group
 * becomes a new component with its look and children in its place in the stack, and any other
 * layer is wrapped; see `becomesComponent`. Unlike the canvas command, the component takes a new id.
 */
export function componentFromNode(graph: SceneGraph, node: SceneNode, parentId: string): SceneNode {
  const index = graph.getNode(parentId)?.childIds.indexOf(node.id) ?? -1
  if (!becomesComponent(node)) {
    return wrapNodes(
      graph,
      'COMPONENT',
      [node],
      parentId,
      index < 0 ? undefined : index,
      componentWrapProps([node])
    )
  }
  const component = graph.createNode('COMPONENT', parentId, {
    ...cloneNodeProps(node, null),
    type: 'COMPONENT'
  })
  for (const childId of node.childIds) graph.reparentNode(childId, component.id)
  if (index >= 0) graph.insertChildAt(component.id, parentId, index)
  graph.deleteNode(node.id)
  return component
}
