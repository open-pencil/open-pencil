import { elementPath } from '#dom-css/behaviours/states/layers'
import type { StateElement } from '#dom-css/behaviours/states/types'
import { isShadowCarrier } from '#dom-css/shadow-carrier'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { behaviourOwner, findLayerByPath } from '@open-pencil/scene-graph/behaviours'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'

import type { ComponentElement, ComponentModel, ComponentNode, GeneratedKind } from './model'
import { placementOnly, referenceValues, shownText, type UsedLayer } from './references'
import { slugValues, textOf, type ChoiceModel } from './repeats'

/** Groups whose items are their own primitive inside the group, as Reka and Radix have them. */
export const GROUP_ITEMS = {
  radioGroup: 'radioGroupItem',
  toggleGroup: 'toggleGroupItem',
  accordion: 'accordionItem'
} as const

export type GroupKind = keyof typeof GROUP_ITEMS
export type ItemKind = (typeof GROUP_ITEMS)[GroupKind]

export const isGroup = (kind: string): kind is GroupKind => Object.hasOwn(GROUP_ITEMS, kind)

/** Builds the component of a group's items, named for the group. */
export type ItemBuilder = (owner: SceneNode) => ComponentModel | null

/**
 * A group's items: the component they share, generated as the group's item primitive, and
 * each item in the items slot as a use of it with the value it stands for. The group chooses
 * among those values, starting on the item the design draws on, or none.
 */
export function groupItems(
  graph: SceneGraph,
  variantIds: readonly string[],
  itemsElement: StateElement | undefined,
  build: ItemBuilder
): { item: ComponentModel; used: Map<StateElement, UsedLayer>; choice: ChoiceModel } | null {
  const elements = (itemsElement?.children ?? []).filter(
    (child): child is StateElement => child.type === 'element' && !isShadowCarrier(child)
  )
  const instances = elements.map((element) => {
    const path = elementPath(element)
    const node = variantIds
      .map((id) => findLayerByPath(graph, id, path))
      .find((found) => found?.type === 'INSTANCE')
    const main = node && instanceMainComponent(graph, node)
    return node && main ? { node, owner: behaviourOwner(graph, main) } : null
  })
  const owner = instances.find((instance) => instance?.owner)?.owner
  const item = owner && build(owner)
  if (!owner || !item) return null

  // An item is named by its label property when it has one, else by the words it reads.
  const label = item.texts.at(0)
  const values = slugValues(
    elements.map((element, index) => {
      const node = instances[index]?.node
      return (label && node && shownText(graph, node, label.id)) || textOf(element)
    })
  )
  const used = new Map<StateElement, UsedLayer>()
  let chosen: string | null = null
  for (const [index, element] of elements.entries()) {
    const instance = instances[index]
    const value = values.at(index)
    if (instance?.owner?.id !== owner.id || value === undefined) continue
    const { props, model } = referenceValues(graph, instance.node, item)
    if (model) chosen ??= value
    used.set(element, {
      type: 'reference',
      component: item.name,
      props: [{ name: 'value', value }, ...props],
      model: null
    })
    element.children = []
    placementOnly(element)
  }
  return { item, used, choice: { options: values, default: chosen } }
}

const holdsPart = (node: ComponentNode, part: string): boolean =>
  node.type === 'element' &&
  (node.part === part || node.children.some((child) => holdsPart(child, part)))

/** Whether a layer is an accordion item's header, the heading its trigger is in. */
export function isAccordionHeader(node: ComponentElement, kind: GeneratedKind): boolean {
  return kind === 'accordionItem' && node.part === 'header'
}

/**
 * Whether a node is an accordion item's trigger that Radix and Reka need a heading put around:
 * one in an item whose design draws no header part.
 */
export function needsOwnHeader(
  node: ComponentNode,
  kind: GeneratedKind,
  tree: ComponentElement
): boolean {
  return (
    kind === 'accordionItem' &&
    node.type === 'element' &&
    node.part === 'trigger' &&
    !holdsPart(tree, 'header')
  )
}
