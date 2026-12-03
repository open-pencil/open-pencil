import { findKey } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourOwner,
  behaviourToSpec,
  readBehaviour,
  readListingPart,
  textBinding,
  type BehaviourKind,
  type BehaviourSpec
} from '@open-pencil/scene-graph/behaviours'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'

import { REKA_ELEMENTS, rekaRole } from '.'
import { itemProps } from '../export/components/instances'
import type { ComponentReference } from '../export/components/references'
import type { JSXProp, JSXValue } from '../export/value'

/** The Reka namespace and element a kind's component is written as. */
const ROOTS: Record<BehaviourKind, [namespace: string, element: string]> = {
  button: ['Button', 'Root'],
  toggle: ['Toggle', 'Root'],
  switch: ['Switch', 'Root'],
  checkbox: ['Checkbox', 'Root'],
  radio: ['RadioGroup', 'Item'],
  radioGroup: ['RadioGroup', 'Root'],
  toggleGroup: ['ToggleGroup', 'Root'],
  slider: ['Slider', 'Root'],
  progress: ['Progress', 'Root'],
  tabs: ['Tabs', 'Root'],
  tab: ['Tabs', 'Tab'],
  collapsible: ['Collapsible', 'Root'],
  accordion: ['Accordion', 'Root'],
  numberField: ['NumberField', 'Root'],
  textField: ['TextField', 'Root'],
  textarea: ['Textarea', 'Root'],
  popover: ['Popover', 'Root'],
  tooltip: ['Tooltip', 'Root'],
  hoverCard: ['HoverCard', 'Root'],
  dropdownMenu: ['DropdownMenu', 'Root'],
  select: ['Select', 'Root'],
  dialog: ['Dialog', 'Root']
}

/** How the layers of a component with a behaviour are written as Reka elements. */
export interface RekaExport {
  /** Element names by layer id: the root, its parts, its input, and repeated parts. */
  tags: Map<string, string>
  /** Props a layer adds: the root's behaviour, an item's component. */
  props: Map<string, JSXProp[]>
  /** Containers JSX leaves implicit, written as their children alone. */
  flatten: Set<string>
}

/** The element a part is written as in a namespace, such as `Thumb` for a switch's thumb. */
function elementFor(namespace: string, match: (role: ReturnType<typeof rekaRole>) => boolean) {
  const parts = REKA_ELEMENTS[namespace] ?? {}
  const found = Object.keys(parts).find((element) => match(rekaRole(`${namespace}.${element}`)))
  return found ? `${namespace}.${found}` : undefined
}

/** The element in a namespace whose root is the kind an item's component behaves as, if any. */
function itemElement(graph: SceneGraph, namespace: string, component: SceneNode) {
  const owner = behaviourOwner(graph, component)
  const kind = owner && readBehaviour(owner)?.kind
  return kind
    ? elementFor(namespace, (role) => role?.role === 'root' && role.kind === kind)
    : undefined
}

function rootProps(graph: SceneGraph, owner: SceneNode): JSXProp[] {
  const behaviour = readBehaviour(owner)
  if (!behaviour) return []
  const spec = behaviourToSpec(graph, owner, behaviour)
  const props: JSXProp[] = []
  const valueProp = (value: NonNullable<typeof spec.values>[string]): JSXValue =>
    typeof value === 'string' ? value : { property: value.property, on: value.on, off: value.off }
  for (const [valueId, value] of Object.entries(spec.values ?? {})) {
    if (Object.hasOwn(behaviour.texts, valueId)) continue
    const name = valueId === 'value' ? 'modelValue' : valueId
    props.push([name, valueProp(value)])
  }
  const range = spec.numbers?.value
  if (range) {
    for (const key of ['min', 'max', 'step'] as const) {
      const value = range[key]
      if (value !== undefined) props.push([key, value])
    }
    if (range.default !== undefined) props.push(['defaultValue', range.default])
  }
  if (spec.states)
    props.push(['states', typeof spec.states === 'string' ? spec.states : spec.states.property])
  if (spec.transition) props.push(['transition', transitionProp(spec.transition)])
  return props
}

type TransitionSpec = NonNullable<BehaviourSpec['transition']>

/**
 * A transition as the `transition` prop writes it: variables by name, a preset easing by its
 * name, a custom curve as CSS, and a custom spring as its physics.
 */
function transitionProp(transition: TransitionSpec): JSXValue {
  const { duration, easing } = transition
  return {
    duration: typeof duration === 'object' ? { variable: duration.variable } : duration,
    easing: easingProp(easing)
  }
}

function easingProp(easing: TransitionSpec['easing']): JSXValue | undefined {
  if (easing === undefined || typeof easing === 'string') return easing
  if ('variable' in easing) return { variable: easing.variable }
  const { bezier, spring } = easing
  if (easing.easing === 'CUSTOM_CUBIC' && bezier)
    return `cubic-bezier(${bezier.x1}, ${bezier.y1}, ${bezier.x2}, ${bezier.y2})`
  if (!spring || easing.easing !== 'CUSTOM_SPRING') return easing.easing
  return {
    easing: easing.easing,
    spring: {
      stiffness: spring.stiffness,
      damping: spring.damping,
      mass: spring.mass,
      type: spring.type,
      platform: spring.platform
    }
  }
}

/** A part's slot frame as its element, and its children as the repeated parts or items. */
function exportPart(
  graph: SceneGraph,
  namespace: string,
  layer: SceneNode,
  partId: string,
  result: RekaExport,
  componentRef: ComponentReference
): void {
  const tag = elementFor(namespace, (role) => role?.role === 'part' && role.part === partId)
  const repeated = elementFor(
    namespace,
    (role) => role?.role === 'repeat' && role.container === partId
  )
  if (tag) result.tags.set(layer.id, tag)
  else result.flatten.add(layer.id)
  const listed = (parentId: string) => {
    for (const child of graph.getChildren(parentId)) {
      // A menu's group, label, or separator is written as one, and a group's children are its
      // items again.
      const listing = readListingPart(child)
      const listingTag =
        listing &&
        elementFor(namespace, (role) => role?.role === 'listing' && role.part === listing)
      if (listingTag) {
        result.tags.set(child.id, listingTag)
        if (listing === 'group') listed(child.id)
        continue
      }
      if (repeated) result.tags.set(child.id, repeated)
      const item = child.type === 'INSTANCE' ? instanceMainComponent(graph, child) : undefined
      const tag = item && itemElement(graph, namespace, item)
      if (!item || !tag) continue
      // A group's items and a tab list's tabs are written as the namespace's element of their
      // component's kind, `RadioGroup.Item` or `Tabs.Tab`, naming their component and variant,
      // and what the item changes in it; an item whose changes cannot be written is written as
      // a layer.
      const props = itemProps(graph, child, item, componentRef)
      if (!props) continue
      result.tags.set(child.id, tag)
      result.props.set(child.id, props)
    }
  }
  listed(layer.id)
}

/** Every layer below a node, depth first. */
function descendants(graph: SceneGraph, node: SceneNode): SceneNode[] {
  return graph.getChildren(node.id).flatMap((child) => [child, ...descendants(graph, child)])
}

/**
 * How a main component or component set with a behaviour is written: `Switch.Root` and its
 * `Switch.Thumb`, `TextField.Input`, tab triggers and panels, and a group's items as
 * `RadioGroup.Item of="…"`. Null for other layers.
 */
export function rekaExport(
  graph: SceneGraph,
  owner: SceneNode,
  componentRef: ComponentReference
): RekaExport | null {
  const behaviour = readBehaviour(owner)
  if (!behaviour || (owner.type !== 'COMPONENT' && owner.type !== 'COMPONENT_SET')) return null
  const [namespace, element] = ROOTS[behaviour.kind]
  const result: RekaExport = {
    tags: new Map([[owner.id, `${namespace}.${element}`]]),
    props: new Map([[owner.id, rootProps(graph, owner)]]),
    flatten: new Set()
  }
  const textIds = new Map(
    Object.keys(behaviour.texts).map((valueId) => [textBinding(behaviour, valueId), valueId])
  )
  for (const layer of descendants(graph, owner)) {
    if (layer.type === 'INSTANCE') continue
    const partId = findKey(behaviour.parts, (id) => id === slotPropertyId(layer))
    if (partId) {
      exportPart(graph, namespace, layer, partId, result, componentRef)
      continue
    }
    const reference = layer.componentPropertyReferences.find((item) => item.field === 'TEXT')
    const valueId = reference && textIds.get(reference.propertyId)
    if (layer.type === 'TEXT' && valueId) {
      const tag = elementFor(
        namespace,
        (role) => role?.role === 'input' && role.valueId === valueId
      )
      if (tag) result.tags.set(layer.id, tag)
    }
  }
  return result
}
