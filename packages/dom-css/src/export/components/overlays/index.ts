import { allElements, PLACEMENT } from '#dom-css/behaviours/states/layers'
import {
  ownerVariants,
  restLayerOf,
  stateStyles,
  type StateStylesOptions
} from '#dom-css/behaviours/states/model'
import type { StateElement, StateNode, StateStyles } from '#dom-css/behaviours/states/types'
import { compact } from 'es-toolkit/array'
import { upperFirst } from 'es-toolkit/string'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourProperties,
  isOverlayKind,
  listingPart,
  readListingPart,
  textBinding,
  type Behaviour
} from '@open-pencil/scene-graph/behaviours'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'

import { freeStyles } from '../fields'
import type { ComponentElement, ComponentNode } from '../model'
import type { RepeatedPart } from '../repeats'
import {
  placementByProperty,
  placementOf,
  type OverlayPlacement,
  type PlacementByProperty
} from './placement'

export {
  placementAttributes,
  type OverlayPlacement,
  type OverlaySide,
  type PlacementAttribute
} from './placement'
export { placeTrigger } from './trigger'

/** What an overlay generates beyond its parts: where its content opens, and a select's label. */
export interface OverlayModel {
  /**
   * Where the content opens, as the open variant draws it beside the trigger. Null for a dialog,
   * which the app places, and for content the design does not draw beside its trigger.
   */
  placement: OverlayPlacement | null
  /** Where the content opens for each value of a variant property, when one moves it. */
  placementBy: PlacementByProperty | null
  /** The words a select's trigger shows until a value is chosen. */
  placeholder: string | null
}

/** The condition an open overlay shows under, which Reka and Radix mark its root with. */
const OPEN = { type: 'state', value: 'open' } as const

/** The element of `root`'s tree whose children hold `element`, if any. */
function parentOf(root: StateElement, element: StateElement): StateElement | undefined {
  return allElements(root).find((item) => item.children.includes(element))
}

/** Puts `next` where `current` is in `root`'s tree. */
function replace(root: StateElement, current: StateElement, next: StateElement): void {
  const parent = parentOf(root, current)
  if (parent) parent.children = parent.children.map((child) => (child === current ? next : child))
}

/** Whether a layer draws anything of its own: a visible fill, stroke, or effect. */
function paints(node: SceneNode): boolean {
  return [...node.fills, ...node.strokes, ...node.effects].some((paint) => paint.visible)
}

/**
 * Drops the frames the design places the content with, which draw nothing and hold only the
 * content: Reka and Radix place it, in a portal, so in code they would only be empty boxes.
 */
function unwrapContent(
  graph: SceneGraph,
  styles: StateStyles,
  content: StateElement,
  parts: ReadonlyMap<StateElement, string>
): void {
  for (;;) {
    const wrapper = parentOf(styles.root, content)
    if (!wrapper || wrapper === styles.root || parts.has(wrapper)) return
    if (wrapper.children.length !== 1) return
    const node = graph.getNode(restLayerOf(graph, styles, wrapper) ?? '')
    if (!node || paints(node)) return
    replace(styles.root, wrapper, content)
  }
}

/**
 * Drops where the design places the content, which Reka and Radix place. Content the design
 * positions still places the layers it holds, as their containing block.
 */
function freePlacement(content: StateElement): void {
  const positioned = Object.hasOwn(content.base, 'position') && content.base.position !== 'static'
  freeStyles(content, PLACEMENT)
  if (positioned) content.base = { ...content.base, position: 'relative' }
}

/**
 * Styles the content as its open variants draw it, since it is mounted only while open, and
 * selects it from itself, since in a portal it is no longer inside the root. What a variant
 * property changes is tested on the content, which takes the property's attribute too; the
 * root's interaction states and flags are left out, as the content cannot see them.
 */
function openContent(
  graph: SceneGraph,
  set: SceneNode,
  styles: StateStyles,
  content: StateElement,
  options: StateStylesOptions
): { content: StateElement; restId: string | null } {
  const open = stateStyles(graph, set, { ...options, holding: OPEN })
  const drawn = open && allElements(open.root).find((element) => element.key === content.key)
  const portal = drawn ?? content
  if (drawn) replace(styles.root, content, drawn)
  for (const element of allElements(portal))
    element.rules = element.rules
      .filter((rule) => rule.conditions.every((condition) => condition.type === 'prop'))
      .map((rule) => ({ ...rule, on: portal }))
  return { content: portal, restId: open && drawn ? open.restId : null }
}

/**
 * Moves the parts drawn in the content, such as a dialog's title, onto the content drawn open,
 * which took its place: each to its layer there.
 */
function reparts(parts: Map<StateElement, string>, from: StateElement, to: StateElement): void {
  const drawn = new Map(allElements(to).map((element) => [element.key, element]))
  for (const element of allElements(from)) {
    const part = parts.get(element)
    const next = drawn.get(element.key)
    if (!part || !next) continue
    parts.delete(element)
    parts.set(next, part)
  }
}

/**
 * The items a menu's content or a select's viewport, or its content without one, lists, each a
 * child of it or of a group in it, as its contract names them; children marked as a group,
 * label, or separator are those parts instead. A select's item stands for the words it reads,
 * which become the select's value, and the one layer in it that reads them all is its item
 * text, which the trigger shows.
 */
function contentItems(
  behaviour: Behaviour,
  parts: Map<StateElement, string>,
  repeated: Map<StateElement, RepeatedPart>,
  layerOf: (element: StateElement) => SceneNode | undefined
): void {
  const frameOf = (partId: string) => [...parts].find(([, part]) => part === partId)?.[0]
  const listing = listingPart(behaviour.kind, (partId) => !!frameOf(partId))
  const list = listing && frameOf(listing.id)
  const item = listing?.children
  if (!item || !list) return
  const visit = (parent: StateElement, inGroup: boolean) => {
    for (const child of parent.children) {
      if (child.type !== 'element') continue
      const layer = layerOf(child)
      const part = layer && readListingPart(layer)
      if (part === 'group') {
        repeated.set(child, { part })
        visit(child, true)
        continue
      }
      // Radix's select label reads the group it names, and fails outside one.
      if (part === 'label' && behaviour.kind === 'select' && !inGroup) continue
      if (part) {
        repeated.set(child, { part })
        continue
      }
      if (behaviour.kind !== 'select') {
        repeated.set(child, { part: item })
        continue
      }
      const value = shownWords(child)
      repeated.set(child, { part: item, value })
      const texts = child.children.filter(
        (layer): layer is StateElement => layer.type === 'element' && shownWords(layer) === value
      )
      if (texts.length === 1) parts.set(texts[0], ITEM_TEXT)
    }
  }
  visit(list, false)
}

/** The words a layer shows at rest, leaving out the layers other states draw in its place. */
function shownWords(node: StateNode): string {
  if (node.type === 'text') return node.text.trim()
  if (node.base.display === 'none') return ''
  return compact(node.children.map(shownWords)).join(' ')
}

/** The layer of a select's item that reads its words, which Reka and Radix show once chosen. */
export const ITEM_TEXT = 'itemText'

/** The words a select shows until a value is chosen: its value's text property's default. */
function placeholderOf(graph: SceneGraph, set: SceneNode, behaviour: Behaviour): string | null {
  if (behaviour.kind !== 'select') return null
  const property = textBinding(behaviour, 'value')
  const definition = behaviourProperties(graph, set).find((item) => item.id === property)
  return typeof definition?.defaultValue === 'string' ? definition.defaultValue : null
}

// Radix and Reka place a dialog's content as it is, and other content in a fixed, transformed
// wrapper: a stacking context, inside which a shadow blends with nothing.
export function wrappedContentLayers(
  graph: SceneGraph,
  set: SceneNode,
  behaviour: Behaviour | null
): Set<string> {
  const slot =
    behaviour && isOverlayKind(behaviour.kind) && behaviour.kind !== 'dialog'
      ? behaviour.parts.content
      : undefined
  const layers = new Set<string>()
  if (!slot) {
    return layers
  }
  const visit = (node: SceneNode) => {
    if (slotPropertyId(node) === slot) {
      layers.add(node.id)
    }
    graph.getChildren(node.id).forEach(visit)
  }
  ownerVariants(graph, set).forEach(visit)
  return layers
}

/**
 * Readies an overlay's markup for Reka and Radix, which render its content in a portal while
 * open and place it beside the trigger: the content drawn open, free of the frames and offsets
 * that place it in the design, with the items it lists. Returns where the content opens and a
 * select's placeholder; null for an owner that is no overlay.
 */
export function overlayModel(
  graph: SceneGraph,
  set: SceneNode,
  behaviour: Behaviour | null,
  styles: StateStyles,
  {
    parts,
    repeated
  }: { parts: Map<StateElement, string>; repeated: Map<StateElement, RepeatedPart> },
  options: StateStylesOptions
): OverlayModel | null {
  if (!behaviour || !isOverlayKind(behaviour.kind)) return null
  const drawn = [...parts].find(([, part]) => part === 'content')?.[0]
  const placeholder = placeholderOf(graph, set, behaviour)
  if (!drawn) return { placement: null, placementBy: null, placeholder }
  const { content, restId } = openContent(graph, set, styles, drawn, options)
  reparts(parts, drawn, content)
  unwrapContent(graph, styles, content, parts)
  freePlacement(content)
  // The content's layers are the open variant's, where the design draws it open.
  const drawnIn = { ...styles, restId: restId ?? styles.restId }
  contentItems(behaviour, parts, repeated, (element) =>
    graph.getNode(restLayerOf(graph, drawnIn, element) ?? '')
  )
  styles.portal = content
  // A dialog opens where the app places it.
  const placed = behaviour.kind !== 'dialog'
  return {
    placement: placed ? placementOf(graph, restId, behaviour) : null,
    placementBy: placed ? placementByProperty(graph, set, behaviour) : null,
    placeholder
  }
}

/**
 * Gives the content the root's variant props as attributes, which its styles test on it, as
 * the root's are out of its reach in a portal.
 */
export function bindContent(node: ComponentNode, root: ComponentElement): void {
  if (node.type !== 'element') return
  if (node.part === 'content')
    node.bindings = root.bindings.filter((binding) => binding.type === 'prop')
  for (const child of node.children) bindContent(child, root)
}

/** A renderless part Reka and Radix put around one of an overlay's elements. */
export type OverlayWrapper =
  | 'provider'
  | 'root'
  | 'trigger'
  | 'portal'
  | 'title'
  | 'description'
  | 'itemText'

/** The wrappers that render the element they hold as their own (`asChild`). */
export const AS_CHILD: ReadonlySet<OverlayWrapper> = new Set([
  'trigger',
  'title',
  'description',
  'itemText'
])

/**
 * The renderless parts around one of an overlay's elements, outermost first. The root, whose
 * element is the design's own, sits in the overlay's root, and a tooltip's in its provider too;
 * the trigger is the design's element or the button it holds as the trigger's child, except a
 * select's, which is Radix's and Reka's own button; the content opens in a portal; a dialog's
 * title and description name the design's elements to assistive technology.
 */
export function overlayWrappers(node: ComponentNode, kind: string): OverlayWrapper[] {
  const part = node.type === 'element' || node.type === 'reference' ? node.part : null
  if (part === 'root') return kind === 'tooltip' ? ['provider', 'root'] : ['root']
  if (part === 'trigger') return kind === 'select' ? [] : ['trigger']
  if (part === 'content') return ['portal']
  if (part === 'title' || part === 'description' || part === ITEM_TEXT) return [part]
  return []
}

const WRAPPER_PARTS: Record<OverlayWrapper, string> = {
  provider: 'Provider',
  root: 'Root',
  trigger: 'Trigger',
  portal: 'Portal',
  title: 'Title',
  description: 'Description',
  itemText: 'ItemText'
}

/**
 * A renderless part's name as Reka and Radix give it: in the namespace named after the overlay's
 * kind, `Popover` or `HoverCard`, and the part's own name, `Root`.
 */
export function overlayPart(
  kind: string,
  wrapper: OverlayWrapper
): { namespace: string; part: string } {
  return { namespace: upperFirst(kind), part: WRAPPER_PARTS[wrapper] }
}

/**
 * Whether an element is a select's item whose content goes in the library's item text as a
 * whole, holding no one layer that reads its words.
 */
export const holdsItemText = (node: ComponentElement, component: { kind: string }) =>
  component.kind === 'select' &&
  node.part === 'item' &&
  !node.children.some((child) => child.type === 'element' && child.part === ITEM_TEXT)
