import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourFromSpec,
  behaviourOwner,
  behaviourToSpec,
  emptyBehaviour,
  groupLabel,
  LISTING_PARTS,
  listingEntries,
  listingFrame,
  listingPlace,
  listingTwins,
  missingBindings,
  readBehaviour,
  recommendedBindings,
  withBehaviour,
  withListingPart,
  type Behaviour,
  type BehaviourKind,
  type BehaviourNumberSettings,
  type BehaviourSpec,
  type ListingEntry,
  type ListingPart
} from '@open-pencil/scene-graph/behaviours'
import { createComponentPropertyId } from '@open-pencil/scene-graph/components'
import { createSlotProperty, slotOwner, slotPropertyId } from '@open-pencil/scene-graph/slots'

/** A node as scripts pass it: a Figma API node, or its id. */
export type NodeRef = { readonly id: string } | string

export function nodeOf(graph: SceneGraph, ref: NodeRef): SceneNode {
  const id = typeof ref === 'string' ? ref : ref.id
  const node = graph.getNode(id)
  if (!node) throw new Error(`No node ${id}`)
  return node
}

/** The component or component set that keeps a node's behaviour: a variant's set, or itself. */
function ownerOf(graph: SceneGraph, ref: NodeRef): SceneNode {
  const node = nodeOf(graph, ref)
  const owner = behaviourOwner(graph, node)
  if (!owner) throw new Error(`${node.name} is not a main component or component set`)
  return owner
}

/**
 * Make a frame of a main component a slot, as Create slot does, and return the slot property's
 * name; a frame that already is one keeps its slot.
 */
export function makeSlot(graph: SceneGraph, ref: NodeRef): string {
  const frame = nodeOf(graph, ref)
  if (!slotPropertyId(frame) && !createSlotProperty(graph, frame.id, createComponentPropertyId()))
    throw new Error(
      `${frame.name} cannot become a slot: it must be a frame inside a main component`
    )
  const id = slotPropertyId(nodeOf(graph, frame.id))
  const owner = slotOwner(graph, frame)
  return owner?.componentPropertyDefinitions.find((item) => item.id === id)?.name ?? frame.name
}

/**
 * A component's behaviour as scripts edit it, in the style of the Figma API: properties read the
 * current behaviour by name, and every change is written to the document at once.
 */
export class BehaviourHandle {
  constructor(
    private readonly graph: SceneGraph,
    private readonly ownerId: string,
    /** The variant whose layers the listing names, for a set: the one asked about, if any. */
    private readonly variantId?: string
  ) {}

  private get owner(): SceneNode {
    return nodeOf(this.graph, this.ownerId)
  }

  private get stored(): Behaviour {
    const behaviour = readBehaviour(this.owner)
    if (!behaviour) throw new Error(`${this.owner.name} no longer has a behaviour`)
    return behaviour
  }

  private write(behaviour: Behaviour | null): void {
    this.graph.updateNode(this.ownerId, { pluginData: withBehaviour(this.owner, behaviour) })
  }

  private change(edit: (spec: BehaviourSpec) => BehaviourSpec): this {
    this.write(behaviourFromSpec(this.graph, this.owner, edit(this.spec)))
    return this
  }

  /** The id of the component or component set that keeps the behaviour. */
  get id(): string {
    return this.ownerId
  }

  get kind(): BehaviourKind {
    return this.stored.kind
  }

  /** The behaviour with properties and slots by name, as `openpencil.setBehaviour` takes it. */
  get spec(): BehaviourSpec {
    return behaviourToSpec(this.graph, this.owner, this.stored)
  }

  /** Required values and parts still unbound, by id, as the Behaviour section's chip counts them. */
  get missing(): string[] {
    return missingBindings(this.graph, this.owner, this.stored)
  }

  /**
   * Optional parts still unbound that the control is better with, by id: a dialog's title, which
   * names it to assistive technology. They never keep the behaviour from being complete.
   */
  get recommended(): string[] {
    return recommendedBindings(this.graph, this.owner, this.stored)
  }

  /** The variant property that draws interaction states, by name, or null for none. */
  get states(): string | null {
    const states = this.spec.states
    if (!states) return null
    return typeof states === 'string' ? states : states.property
  }

  set states(property: string | null) {
    this.change(({ states: _states, ...spec }) => (property ? { ...spec, states: property } : spec))
  }

  /**
   * How the control eases between states: `{ duration, easing }`, the duration in seconds or
   * `{ variable }` naming a TIMING variable, the easing a CSS easing, an easing name such as
   * `OUT_CUBIC`, or `{ variable }` naming an EASING variable. Null changes state at once.
   */
  get transition(): NonNullable<BehaviourSpec['transition']> | null {
    return this.spec.transition ?? null
  }

  set transition(transition: BehaviourSpec['transition'] | null) {
    this.change(({ transition: _transition, ...spec }) =>
      transition ? { ...spec, transition } : spec
    )
  }

  /**
   * Hold a boolean or text value in the property named `property`; for a variant property,
   * `on` and `off` name its values, guessed from names like On and Off when left out.
   */
  bindValue(valueId: string, property: string, values: { on?: string; off?: string } = {}): this {
    return this.change((spec) => ({
      ...spec,
      values: { ...spec.values, [valueId]: { property, ...values } }
    }))
  }

  /** Set a number value's range: its minimum, maximum, step, and default. */
  setNumber(valueId: string, settings: Partial<BehaviourNumberSettings>): this {
    return this.change((spec) => ({
      ...spec,
      numbers: { ...spec.numbers, [valueId]: { ...spec.numbers?.[valueId], ...settings } }
    }))
  }

  /**
   * Make a slot the part `partId`: a slot property by name, or a frame of the component, which
   * becomes a slot first if it is not one.
   */
  bindPart(partId: string, slot: NodeRef): this {
    const name =
      typeof slot === 'string' && !this.graph.getNode(slot) ? slot : makeSlot(this.graph, slot)
    return this.change((spec) => ({ ...spec, parts: { ...spec.parts, [partId]: name } }))
  }

  /**
   * What a menu's or select's listing holds, in order, with what each layer is in it; null for a
   * kind without a listing or one whose listing part is not bound yet. A set's entries are the
   * layers of the variant asked about, or else of its first variant that has the listing; they
   * are marked alike in every variant.
   */
  get listing(): BehaviourListing | null {
    const owner = this.owner
    const behaviour = this.stored
    const ids = owner.type === 'COMPONENT_SET' ? owner.childIds : [owner.id]
    const candidates = this.variantId ? [this.variantId, ...ids] : ids
    for (const id of candidates) {
      const component = this.graph.getNode(id)
      const found = component && listingFrame(this.graph, component, behaviour)
      if (!found) continue
      const entries = listingTree(this.graph, listingEntries(this.graph, found.frame.id))
      return component.id === owner.id
        ? { part: found.part, entries }
        : { part: found.part, variant: component.id, entries }
    }
    return null
  }

  /** Remove the behaviour; the component keeps its properties and slots. */
  remove(): void {
    this.write(null)
  }

  toJSON() {
    const listing = this.listing
    return {
      id: this.id,
      ...this.spec,
      missing: this.missing,
      recommended: this.recommended,
      ...(listing ? { listing } : {})
    }
  }
}

/** A layer of a listing as `BehaviourHandle.listing` reports it. */
export interface BehaviourListingEntry {
  id: string
  name: string
  role: ListingRole
  /** A group's label: its first child marked as one. */
  labelledBy?: string
  /** A group's own entries. */
  entries?: BehaviourListingEntry[]
}

/** A menu's or select's listing: the part it is bound to and its entries. */
export interface BehaviourListing {
  /** The behaviour part whose slot lists the entries: a menu's content or a select's viewport. */
  part: string
  /** For a component set, the variant whose layers the entries are. */
  variant?: string
  entries: BehaviourListingEntry[]
}

/** The flat entries `listingEntries` reads, with each group's entries inside it. */
function listingTree(graph: SceneGraph, entries: ListingEntry[]): BehaviourListingEntry[] {
  const within = (group?: SceneNode): BehaviourListingEntry[] =>
    entries
      .filter((entry) => entry.group?.id === group?.id)
      .map(({ node, part }) => {
        if (part !== 'group') return { id: node.id, name: node.name, role: part }
        const label = groupLabel(graph, node.id)
        return {
          id: node.id,
          name: node.name,
          role: part,
          ...(label ? { labelledBy: label.id } : {}),
          entries: within(node)
        }
      })
  return within()
}

/** The behaviour a node's component keeps, or null when it has none. */
export function getBehaviour(graph: SceneGraph, ref: NodeRef): BehaviourHandle | null {
  const node = nodeOf(graph, ref)
  const owner = ownerOf(graph, node)
  if (!readBehaviour(owner)) return null
  return new BehaviourHandle(graph, owner.id, owner.id === node.id ? undefined : node.id)
}

/**
 * Give a main component or component set a behaviour, replacing any it has: a kind with
 * nothing bound yet, or a whole spec by name.
 */
export function setBehaviour(
  graph: SceneGraph,
  ref: NodeRef,
  spec: BehaviourKind | BehaviourSpec
): BehaviourHandle {
  const node = nodeOf(graph, ref)
  const owner = ownerOf(graph, node)
  const behaviour =
    typeof spec === 'string' ? emptyBehaviour(spec) : behaviourFromSpec(graph, owner, spec)
  graph.updateNode(owner.id, { pluginData: withBehaviour(owner, behaviour) })
  // A variant's handle reads its own listing, as getBehaviour's does.
  return new BehaviourHandle(graph, owner.id, owner.id === node.id ? undefined : node.id)
}

/** What a layer can be in its menu's or select's listing: an item, or a group, label, or separator. */
export const LISTING_ROLES = ['item', ...LISTING_PARTS] as const

export type ListingRole = ListingPart | 'item'

/** The listing a layer of a main component is an entry of; scripts get an error naming why not. */
function placeOf(graph: SceneGraph, ref: NodeRef) {
  const node = nodeOf(graph, ref)
  const place = listingPlace(graph, node)
  if (!place)
    throw new Error(
      `${node.name} is not in a listing: it must be a child of the slot a dropdown menu or ` +
        'select lists its items in, or of a group there, inside the main component'
    )
  return { node, place }
}

/** What a layer is in its menu's or select's listing. */
export function getListingRole(graph: SceneGraph, ref: NodeRef): ListingRole {
  return placeOf(graph, ref).place.part
}

/**
 * Make a layer of a menu's or select's listing an item, group, label, or separator, with the same
 * layer in the set's other variants.
 */
export function setListingRole(graph: SceneGraph, ref: NodeRef, role: ListingRole): void {
  // Scripts are untyped, so a role is checked before it is stored.
  if (!LISTING_ROLES.includes(role))
    throw new Error(`Unknown listing role ${String(role)}: use ${LISTING_ROLES.join(', ')}`)
  const { node } = placeOf(graph, ref)
  // The same layer in the set's other variants is the same entry.
  for (const layer of listingTwins(graph, node))
    graph.updateNode(layer.id, {
      pluginData: withListingPart(layer, role === 'item' ? undefined : role)
    })
}
