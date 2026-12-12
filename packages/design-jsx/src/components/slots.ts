import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { componentPropertyDefinitions } from '@open-pencil/scene-graph/components'
import { instanceSlotFrames, slotPropertyId, type SlotScope } from '@open-pencil/scene-graph/slots'

import { DESIGN_JSX_SUPPORTED_PROPERTIES } from '../definitions'
import { FRAGMENT, isTreeNode, resolveToTree, type TreeNode } from '../tree'
import { namedDefinition } from './assignments'

/** A slot of a new instance and the layers written for it. */
export interface SlotFill {
  slot: Extract<SlotScope, { kind: 'slot' }>
  content: TreeNode[]
}

/** The layers a slot's value holds: a fragment's children, or the element itself. */
function slotContent(value: TreeNode): TreeNode[] {
  return value.type === FRAGMENT ? value.children.filter(isTreeNode) : [value]
}

/** The layers written between an `<Instance>`'s tags; text there is an error, blank text not. */
function instanceChildren(tree: TreeNode): TreeNode[] {
  if (tree.children.some((child) => typeof child === 'string' && child.trim() !== ''))
    throw new Error('<Instance> holds layers, not text: put the text in a <Text>')
  return tree.children.filter(isTreeNode)
}

/**
 * The slots of `instance` its `<Instance>` fills: the layers between its tags fill its only
 * slot, and an element under a slot's name, `Body={<Text>Hi</Text>}`, fills that slot. Content
 * with no slot to go in is an error, so nothing written is lost.
 */
export function instanceSlotFills(
  graph: SceneGraph,
  instance: SceneNode,
  tree: TreeNode
): SlotFill[] {
  const children = instanceChildren(tree)
  const named = Object.entries(tree.props).flatMap(([name, value]) => {
    if (DESIGN_JSX_SUPPORTED_PROPERTIES.has(name)) return []
    const element = resolveToTree(value)
    return element ? [[name, element] as const] : []
  })
  if (children.length === 0 && named.length === 0) return []
  const definitions = componentPropertyDefinitions(graph, instance).filter(
    (definition) => definition.type === 'SLOT'
  )
  const frames = instanceSlotFrames(graph, instance)
  const slotOf = (propertyId: string): SlotFill['slot'] | undefined => {
    const frame = frames.find((item) => slotPropertyId(item) === propertyId)
    return frame && { kind: 'slot', frame, instance, propertyId }
  }
  const fills: SlotFill[] = named.map(([name, value]) => {
    const definition = namedDefinition(definitions, name)
    const slot = definition && slotOf(definition.id)
    if (!slot) throw new Error(`<Instance> of ${instance.name} has no slot named ${name}`)
    return { slot, content: slotContent(value) }
  })
  if (children.length === 0) return fills
  if (definitions.length !== 1) {
    const names = definitions.map((definition) => definition.name).join(', ')
    throw new Error(
      definitions.length === 0
        ? `<Instance> of ${instance.name} has no slot for the layers inside it`
        : `<Instance> of ${instance.name} has several slots (${names}); fill each by name, as ${definitions[0].name}={<Text>…</Text>}`
    )
  }
  const slot = slotOf(definitions[0].id)
  if (!slot) throw new Error(`<Instance> of ${instance.name} has no slot for the layers inside it`)
  if (fills.some((fill) => fill.slot.propertyId === slot.propertyId))
    throw new Error(
      `<Instance> fills ${definitions[0].name} twice: write its layers inside the tags or under its name, not both`
    )
  return [...fills, { slot, content: children }]
}
