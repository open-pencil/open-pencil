import { mapValues } from 'es-toolkit'

import { resolvedVariantDefinition } from '../components/variants'
import type { SceneGraph } from '../graph'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { ComponentPropertyDefinition, SceneNode } from '../types'
import {
  behaviourContract,
  interactionStatesOf,
  type BehaviourKind,
  type InteractionState
} from './kinds'
import type {
  Behaviour,
  BehaviourBooleanBinding,
  BehaviourInteractionStates,
  BehaviourNumberSettings
} from './schema'

export const DEFAULT_NUMBER_SETTINGS: BehaviourNumberSettings = {
  min: 0,
  max: 100,
  step: 1,
  default: 50
}

/** A boolean value's binding, if the behaviour has one. */
export function booleanBinding(
  behaviour: Behaviour,
  valueId: string
): BehaviourBooleanBinding | undefined {
  return Object.hasOwn(behaviour.booleans, valueId) ? behaviour.booleans[valueId] : undefined
}

/** The slot property a part is bound to, if any. */
export function partBinding(behaviour: Behaviour, partId: string): string | undefined {
  return Object.hasOwn(behaviour.parts, partId) ? behaviour.parts[partId] : undefined
}

/** The text property a text value is bound to, if any. */
export function textBinding(behaviour: Behaviour, valueId: string): string | undefined {
  return Object.hasOwn(behaviour.texts, valueId) ? behaviour.texts[valueId].propertyId : undefined
}

/** A number value's range, if the behaviour has one. */
export function numberSettings(
  behaviour: Behaviour,
  valueId: string
): BehaviourNumberSettings | undefined {
  return Object.hasOwn(behaviour.numbers, valueId) ? behaviour.numbers[valueId] : undefined
}

/** A new behaviour of a kind, its number values at their defaults and nothing bound. */
export function emptyBehaviour(kind: BehaviourKind): Behaviour {
  const contract = behaviourContract(kind)
  const numbers = Object.fromEntries(
    contract.values
      .filter((value) => value.type === 'number')
      .map((value) => [value.id, { ...DEFAULT_NUMBER_SETTINGS }])
  )
  return { kind, booleans: {}, texts: {}, numbers, parts: {} }
}

/**
 * The node that keeps the behaviour: a component set for its variants, otherwise the main
 * component itself.
 */
export function behaviourOwner(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  if (node.type === 'COMPONENT_SET') return node
  if (node.type !== 'COMPONENT') return undefined
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  return parent?.type === 'COMPONENT_SET' ? parent : node
}

/** The behaviour a component or component set keeps, or null when it has none or it is unreadable. */
export function readBehaviour(owner: Pick<SceneNode, 'pluginData'>): Behaviour | null {
  return readPluginData(owner.pluginData, OPEN_PENCIL_PLUGIN_DATA.behaviour) ?? null
}

/** The owner's plugin data with the behaviour set, or removed when null. */
export function withBehaviour(
  owner: Pick<SceneNode, 'pluginData'>,
  behaviour: Behaviour | null
): SceneNode['pluginData'] {
  return withPluginData(owner.pluginData, OPEN_PENCIL_PLUGIN_DATA.behaviour, behaviour ?? undefined)
}

/**
 * Component properties the behaviour can bind to: the owner's, with a set's variant values and
 * defaults read from its variants, and a set's variants' own.
 */
export function behaviourProperties(
  graph: SceneGraph,
  owner: SceneNode
): ComponentPropertyDefinition[] {
  const isSet = owner.type === 'COMPONENT_SET'
  const own = isSet
    ? owner.componentPropertyDefinitions.map((definition) =>
        resolvedVariantDefinition(graph, owner, definition)
      )
    : owner.componentPropertyDefinitions
  const variants = isSet
    ? owner.childIds.flatMap((id) => graph.getNode(id)?.componentPropertyDefinitions ?? [])
    : []
  const seen = new Set<string>()
  return [...own, ...variants].filter((definition) => {
    if (seen.has(definition.id)) return false
    seen.add(definition.id)
    return true
  })
}

/**
 * Required values and parts that are unbound, or bound to a property the component no longer
 * has, by value or part id; `states` when the interaction states lost their variant property.
 */
export function missingBindings(
  graph: SceneGraph,
  owner: SceneNode,
  behaviour: Behaviour
): string[] {
  const contract = behaviourContract(behaviour.kind)
  const properties = new Map(
    behaviourProperties(graph, owner).map((definition) => [definition.id, definition])
  )
  const bound = (propertyId: string | undefined, type: ComponentPropertyDefinition['type'][]) => {
    const definition = propertyId ? properties.get(propertyId) : undefined
    return !!definition && type.includes(definition.type)
  }
  const values = contract.values
    .filter((value) => value.required)
    .filter((value) =>
      value.type === 'text'
        ? !bound(textBinding(behaviour, value.id), ['TEXT'])
        : value.type === 'boolean' &&
          !bound(booleanBinding(behaviour, value.id)?.propertyId, ['VARIANT', 'BOOLEAN'])
    )
    .map((value) => value.id)
  const parts = contract.parts
    .filter((part) => part.required && !bound(partBinding(behaviour, part.id), ['SLOT']))
    .map((part) => part.id)
  const states =
    behaviour.states && !bound(behaviour.states.propertyId, ['VARIANT']) ? ['states'] : []
  return [...values, ...parts, ...states]
}

/**
 * Optional parts the contract recommends that are unbound, or bound to a slot the component no
 * longer has, by part id: a dialog without a title. Unlike `missingBindings`, the behaviour
 * works without them.
 */
export function recommendedBindings(
  graph: SceneGraph,
  owner: SceneNode,
  behaviour: Behaviour
): string[] {
  const slots = new Set(
    behaviourProperties(graph, owner)
      .filter((definition) => definition.type === 'SLOT')
      .map((definition) => definition.id)
  )
  return behaviourContract(behaviour.kind)
    .parts.filter((part) => part.recommended)
    .filter((part) => !slots.has(partBinding(behaviour, part.id) ?? ''))
    .map((part) => part.id)
}

/** Variant value names that usually mean each interaction state, compared case-insensitively. */
const STATE_NAMES: Record<InteractionState, readonly string[]> = {
  rest: ['default', 'rest', 'idle', 'normal', 'enabled'],
  hover: ['hover', 'hovered', 'hovering'],
  pressed: ['pressed', 'active', 'down', 'pressing'],
  focus: ['focus', 'focused', 'focus visible', 'focus-visible'],
  disabled: ['disabled', 'inactive'],
  invalid: ['invalid', 'error']
}

/**
 * A kind of control's interaction states for a variant property, each mapped to the value whose
 * name means it, such as `Hover` or `Pressed`; states without such a value are left unset.
 */
export function guessInteractionStates(
  kind: BehaviourKind,
  propertyId: string,
  values: readonly string[]
): BehaviourInteractionStates {
  const states: BehaviourInteractionStates = { propertyId }
  for (const state of interactionStatesOf(kind)) {
    const match = values.find((value) => STATE_NAMES[state].includes(value.trim().toLowerCase()))
    if (match) states[state] = match
  }
  return states
}

/**
 * The behaviour with every component property id it binds renamed by `rename`, for formats that
 * give properties new ids on write, such as `.fig` with its GUIDs.
 */
export function renameBehaviourProperties(
  behaviour: Behaviour,
  rename: (propertyId: string) => string
): Behaviour {
  return {
    ...behaviour,
    booleans: mapValues(behaviour.booleans, (binding) => ({
      ...binding,
      propertyId: rename(binding.propertyId)
    })),
    texts: mapValues(behaviour.texts, (binding) => ({ propertyId: rename(binding.propertyId) })),
    parts: mapValues(behaviour.parts, rename),
    ...(behaviour.states
      ? { states: { ...behaviour.states, propertyId: rename(behaviour.states.propertyId) } }
      : {})
  }
}
