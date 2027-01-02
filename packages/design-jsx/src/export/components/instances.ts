import { elementProps } from '#design-jsx/elements/index'
import { designJSXHelpers } from '#design-jsx/helpers/index'
import { countBy, isEmptyObject, isEqual } from 'es-toolkit'

import { es } from '@open-pencil/emit'
import type {
  ComponentPropertyDefinition,
  ComponentPropertyReference,
  SceneGraph,
  SceneNode
} from '@open-pencil/scene-graph'
import { componentPropertyDefinitions } from '@open-pencil/scene-graph/components'
import {
  INSTANCE_OVERRIDE_FIELDS,
  instanceLayerId,
  instanceLayerLineage,
  instanceLayerSource,
  instanceMainComponent,
  isSwappedCopy,
  overrideTarget,
  pathStartsWith
} from '@open-pencil/scene-graph/instances'
import {
  forEachInstanceOverride,
  overriddenPluginDataEntry
} from '@open-pencil/scene-graph/instances/overrides'
import { instanceSlotFrames, ownsSlotContent } from '@open-pencil/scene-graph/slots'

import { collectProps, positionProps } from '../props'
import { evaluatedValue, plainValue, type JSXProp, type JSXValue } from '../value'
import { variableReferences, type VariableExport } from '../variables'
import { componentReferences, type ComponentReference } from './references'

/**
 * The fields `overrides` writes for a layer inside an instance, as it sets them. Bindings and
 * pinned modes name variables by ID, which another graph does not have.
 */
const WRITTEN_OVERRIDE_FIELDS = new Set<string>(
  INSTANCE_OVERRIDE_FIELDS.filter(
    (field) => field !== 'boundVariables' && field !== 'variableModes'
  )
)

/** The fields an assignment to the property a layer binds changes, which the assignment writes. */
const ASSIGNED_FIELDS: Record<ComponentPropertyReference['field'], readonly string[]> = {
  TEXT: ['text', 'styleRuns', 'textParagraphs'],
  VISIBLE: ['visible'],
  INSTANCE_SWAP: ['componentId', 'sourceComponentId', 'name'],
  SLOT_CONTENT: []
}

/** A name an instance can take as a prop: a JSX name design JSX gives no meaning of its own. */
function isPropName(name: string): boolean {
  return es.isIdentifierName(name) && !elementProps('instance').has(name)
}

function descendants(graph: SceneGraph, node: SceneNode): SceneNode[] {
  return graph.getChildren(node.id).flatMap((child) => [child, ...descendants(graph, child)])
}

/**
 * The fields overridden on the layers of `instance`, by layer ID. Its outermost instance records
 * them, and so does each layer it copies: a copy of a nested instance shows what the component
 * holding that instance overrides in it, which a new instance of its own would not.
 */
function overriddenLayerFields(graph: SceneGraph, instance: SceneNode): Map<string, Set<string>> {
  const overridden = new Map<string, Set<string>>()
  const target = overrideTarget(graph, instance)
  if (!target) return overridden
  for (const layer of [instance, ...instanceLayerLineage(graph, instance)]) {
    const recorded = overrideTarget(graph, layer)
    if (!recorded) continue
    forEachInstanceOverride(recorded.owner.instanceOverrides, (path, field) => {
      if (!pathStartsWith(path, recorded.path) || path.length === recorded.path.length) return
      const id = instanceLayerId(target.owner.id, [
        ...target.path,
        ...path.slice(recorded.path.length)
      ])
      overridden.set(id, (overridden.get(id) ?? new Set()).add(field))
    })
  }
  return overridden
}

/**
 * What the instance's layers override, as `overrides` sets it: `{ 'Label:fills': [...] }`,
 * keyed by the name each layer has in a new instance. An override equal to the component's value
 * is written too, so the layer keeps it when the component changes. A renamed layer is renamed
 * last, so the keys before it still find it. A nested instance swapped to another component is
 * written as `{ 'Icon:component': 'Heart' }`, first, so the keys after it find the layers the swap
 * brings. Null when an override cannot be written that way: one inside a nested instance, a
 * binding, or a layer whose name another layer of the instance shares.
 */
function layerOverrides(
  graph: SceneGraph,
  instance: SceneNode,
  reference: ComponentReference
): Record<string, JSXValue> | null {
  const layers = descendants(graph, instance)
  const sources = new Map(layers.map((layer) => [layer.id, instanceLayerSource(graph, layer)]))
  const names = countBy(layers, (layer) => sources.get(layer.id)?.name ?? '')
  const overridden = overriddenLayerFields(graph, instance)
  const swaps: Array<[string, JSXValue]> = []
  const fields: Array<[string, JSXValue]> = []
  const renames: Array<[string, JSXValue]> = []
  for (const [layerId, layerFields] of overridden) {
    const layer = graph.getNode(layerId)
    const source = sources.get(layerId)
    if (!layer || !sources.has(layerId)) continue
    const assigned = new Set(
      layer.componentPropertyReferences.flatMap((reference) => ASSIGNED_FIELDS[reference.field])
    )
    for (const field of layerFields) {
      // Design JSX writes no plugin data, an instance's or its layers'.
      if (
        assigned.has(field) ||
        overriddenPluginDataEntry(field) ||
        swapsMissingComponents(layer, source, field)
      ) {
        continue
      }
      // A swap is written as the component the nested instance shows, before the keys that name
      // the layers it brings.
      if (layer.type === 'INSTANCE' && field === 'componentId') {
        const component = layer.componentId ? graph.getNode(layer.componentId) : undefined
        if (!source || !component || names[source.name] !== 1) return null
        swaps.push([`${source.name}:component`, reference.of(component)])
        continue
      }
      if (followsSwap(graph, layer, source, field)) continue
      if (layer.type === 'INSTANCE' || !source || !WRITTEN_OVERRIDE_FIELDS.has(field)) return null
      if (names[source.name] !== 1) return null
      const value: unknown = layer[field as keyof SceneNode]
      const entry: [string, JSXValue] = [`${source.name}:${field}`, plainValue(value)]
      if (field === 'name') renames.push(entry)
      else fields.push(entry)
    }
  }
  return Object.fromEntries([...swaps, ...fields, ...renames])
}

/** Whether a recorded swap is from one missing component to another, neither of which has a name. */
function swapsMissingComponents(
  layer: SceneNode,
  source: SceneNode | undefined,
  field: string
): boolean {
  return field === 'componentId' && layer.componentId === null && source?.componentId === null
}

/**
 * Whether a nested instance's recorded field is one rendering its swap gives it again: the name
 * of the component it shows, or a value the layer it copies has too. The instance's outermost
 * instance records these with the swap.
 */
function followsSwap(
  graph: SceneGraph,
  layer: SceneNode,
  source: SceneNode | undefined,
  field: string
): boolean {
  // Without a swap, a value that only happens to match the component's is the user's, which a new
  // instance would not keep once the component changes.
  if (layer.type !== 'INSTANCE' || !isSwappedCopy(graph, layer)) return false
  if (field === 'name')
    return layer.name === (layer.componentId && graph.getNode(layer.componentId)?.name)
  return !!source && isEqual(Reflect.get(layer, field), Reflect.get(source, field))
}

function assignedValue(
  graph: SceneGraph,
  definition: ComponentPropertyDefinition,
  value: string,
  reference: ComponentReference
): JSXValue {
  if (definition.type === 'BOOLEAN') return value === 'true'
  if (definition.type !== 'INSTANCE_SWAP') return value
  const component = graph.getNode(value)
  return component ? reference.of(component) : value
}

/**
 * The layers an instance writes between its tags: what its only slot holds once the instance
 * owns it, and none while it owns no slot. Null when its own slot content cannot be written that
 * way, so the instance is written as the frame it draws: in a component with several slots, or
 * a slot it emptied, which a childless `<Instance>` would give its default content back.
 */
export function instanceSlotLayers(graph: SceneGraph, instance: SceneNode): SceneNode[] | null {
  const owned = instanceSlotFrames(graph, instance).filter((frame) => ownsSlotContent(graph, frame))
  if (owned.length === 0) return []
  const slots = componentPropertyDefinitions(graph, instance).filter(
    (definition) => definition.type === 'SLOT'
  )
  if (slots.length !== 1 || owned.length !== 1) return null
  const layers = graph.getChildren(owned[0].id)
  return layers.length > 0 ? layers : null
}

/**
 * The values an instance gives its component's properties, by name, as `<Instance>` takes them:
 * as props where the name can be one, else in `properties`. Defaults and slots, whose content is
 * written as layers (`instanceSlotLayers`), are left out. Null when one names a property whose
 * name another shares: a render gives properties new IDs, so only the name finds one.
 */
function assignmentProps(
  graph: SceneGraph,
  instance: SceneNode,
  reference: ComponentReference
): JSXProp[] | null {
  const definitions = componentPropertyDefinitions(graph, instance)
  const names = countBy(definitions, (definition) => definition.name)
  const props: JSXProp[] = []
  const properties: Record<string, JSXValue> = {}
  for (const [id, value] of Object.entries(instance.componentPropertyAssignments)) {
    const definition = definitions.find((item) => item.id === id)
    if (!definition || definition.type === 'VARIANT' || definition.type === 'SLOT') continue
    if (value === definition.defaultValue) continue
    if (names[definition.name] !== 1) return null
    const written = assignedValue(graph, definition, value, reference)
    if (isPropName(definition.name)) props.push([definition.name, written])
    else properties[definition.name] = written
  }
  return Object.keys(properties).length > 0 ? [...props, ['properties', properties]] : props
}

/**
 * The component an instance names: its set and variant values, `of="Button" State="On"`, or
 * the variant itself where a value's name cannot be a prop.
 */
export function componentProps(
  graph: SceneGraph,
  component: SceneNode,
  reference: ComponentReference
): JSXProp[] {
  const set = component.parentId ? graph.getNode(component.parentId) : undefined
  const values = Object.entries(component.componentPropertyValues)
  if (set?.type !== 'COMPONENT_SET' || !values.every(([name]) => isPropName(name)))
    return [['of', reference.of(component)]]
  return [['of', reference.of(set)], ...values]
}

/**
 * A group's item as its `Item` props: the component it is of, whether it is hidden, its opacity,
 * the values it gives the component's properties, and what its layers override. The group places
 * the item, so its other layer props are not written. Null when some of that cannot be written,
 * as for `instanceProps`.
 */
export function itemProps(
  graph: SceneGraph,
  item: SceneNode,
  component: SceneNode,
  reference: ComponentReference
): JSXProp[] | null {
  const assignments = assignmentProps(graph, item, reference)
  const overrides = layerOverrides(graph, item, reference)
  // An item is written without children, so it cannot hold slot content of its own.
  if (!assignments || !overrides || instanceSlotLayers(graph, item)?.length !== 0) return null
  return [
    ...componentProps(graph, component, reference),
    ...(item.visible ? [] : [['visible', false] as JSXProp]),
    ...(item.opacity < 1 ? [['opacity', item.opacity] as JSXProp] : []),
    ...assignments,
    ...(isEmptyObject(overrides) ? [] : [['overrides', overrides] as JSXProp])
  ]
}

/**
 * An instance as `<Instance>` props: the component it is of, its own layer's props where they
 * differ from the component's, the values it gives the component's properties, and what its
 * layers override. Its layers are the component's to draw, so they are not written, except the
 * content of its slot (`instanceSlotLayers`). Null when some of that cannot be written, so the
 * instance is written as the frame it draws.
 */
export function instanceProps(
  node: SceneNode,
  graph: SceneGraph,
  variables: VariableExport,
  reference: ComponentReference
): JSXProp[] | null {
  const component = instanceMainComponent(graph, node)
  if (!component) return null
  const assignments = assignmentProps(graph, node, reference)
  const overrides = layerOverrides(graph, node, reference)
  if (!assignments || !overrides || !instanceSlotLayers(graph, node)) return null

  const own = collectProps(node, graph, variables, reference)
  const inherited = collectProps(component, graph, variables, reference)
  const placement = new Set(
    [...positionProps(node, graph), ...positionProps(component, graph)].map(([name]) => name)
  )
  placement.add('name')
  // A prop the component sets and the instance leaves at its default cannot be written.
  if (inherited.some(([name]) => !placement.has(name) && !own.some(([key]) => key === name)))
    return null
  const differs = own.filter(
    ([name, value]) =>
      placement.has(name) ||
      !inherited.some(([key, inheritedValue]) => key === name && isEqual(value, inheritedValue))
  )
  const bound = differs.find(([name]) => name === 'of')
  return [
    ...differs.filter(([name]) => name === 'name'),
    ...(bound ? [bound] : componentProps(graph, component, reference)),
    ...differs.filter(([name]) => name !== 'name' && name !== 'of'),
    ...assignments,
    ...(Object.keys(overrides).length > 0 ? [['overrides', overrides] as JSXProp] : [])
  ]
}

/**
 * The props `Instance()` takes to draw `node` again: its `<Instance>` props, their helper calls
 * evaluated. Null when some cannot be, such as a value bound to a variable that only exported
 * JSX declares, or when props alone cannot draw it, as for an instance with slot content.
 */
export function instanceElementProps(
  graph: SceneGraph,
  node: SceneNode
): Record<string, unknown> | null {
  if (instanceSlotLayers(graph, node)?.length !== 0) return null
  const props = instanceProps(node, graph, variableReferences(graph), componentReferences(graph))
  if (!props) return null
  const helpers = designJSXHelpers([])
  const entries = props.map(([name, value]) => [name, evaluatedValue(value, helpers)] as const)
  return entries.some(([, value]) => value === undefined) ? null : Object.fromEntries(entries)
}
