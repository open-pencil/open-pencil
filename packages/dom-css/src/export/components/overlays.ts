import { allElements, PLACEMENT } from '#dom-css/behaviours/states/layers'
import { restLayerOf, stateStyles } from '#dom-css/behaviours/states/model'
import type { StateElement, StateStyles } from '#dom-css/behaviours/states/types'
import { maxBy } from 'es-toolkit/array'
import { upperFirst } from 'es-toolkit/string'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourProperties,
  isOverlayKind,
  partBinding,
  textBinding,
  type Behaviour
} from '@open-pencil/scene-graph/behaviours'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'

import type { SceneGraphToDesignOptions } from '../projection'
import { freeStyles } from './fields'
import type { ComponentElement, ComponentNode } from './model'

/** The sides Reka and Radix open an overlay's content on, beside its trigger. */
export type OverlaySide = 'top' | 'right' | 'bottom' | 'left'

/** Where an overlay's content opens beside its trigger, as Reka and Radix place it. */
export interface OverlayPlacement {
  side: OverlaySide
  /** The gap between the trigger and the content, in pixels. */
  sideOffset: number
  /** How the content lines up with the trigger along that side, when the design lines it up. */
  align: 'start' | 'center' | 'end' | null
}

/** What an overlay generates beyond its parts: where its content opens, and a select's label. */
export interface OverlayModel {
  /**
   * Where the content opens, as the open variant draws it beside the trigger. Null for a dialog,
   * which the app places, and for content the design does not draw beside its trigger.
   */
  placement: OverlayPlacement | null
  /** The words a select's trigger shows until a value is chosen. */
  placeholder: string | null
}

/** How far apart two edges may be drawn and still line up, in pixels. */
const ALIGNED = 0.5

/** The condition an open overlay shows under, which Reka and Radix mark its root with. */
const OPEN = { type: 'state', value: 'open' } as const

const near = (a: number, b: number) => Math.abs(a - b) <= ALIGNED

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
  options: Pick<SceneGraphToDesignOptions, 'vectorElement'>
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
 * A trigger's look while open, which tests the trigger: Reka and Radix mark it open too, where
 * the root that would carry the state renders no element of its own.
 */
function openTrigger(trigger: StateElement | undefined): void {
  if (!trigger) return
  for (const element of allElements(trigger))
    for (const rule of element.rules)
      if (!rule.on && rule.conditions.every((condition) => condition.type === 'state'))
        rule.on = trigger
}

/** A layer's box on the canvas. */
function boxOf(graph: SceneGraph, node: SceneNode): Rect {
  const at = graph.getAbsolutePosition(node.id)
  return { x: at.x, y: at.y, width: node.width, height: node.height }
}

/** The frame of `variant` that draws a part, the slot frame the behaviour binds it to. */
function partFrame(
  graph: SceneGraph,
  variant: SceneNode,
  behaviour: Behaviour,
  part: string
): SceneNode | undefined {
  const slot = partBinding(behaviour, part)
  return graph
    .flattenTree(variant.id)
    .map(({ node }) => node)
    .find((node) => slot !== undefined && slotPropertyId(node) === slot)
}

/** How the content lines up with the trigger along a side: their starts, middles, or ends. */
function alignment(
  start: number,
  size: number,
  triggerStart: number,
  triggerSize: number
): OverlayPlacement['align'] {
  if (near(start, triggerStart)) return 'start'
  if (near(start + size / 2, triggerStart + triggerSize / 2)) return 'center'
  if (near(start + size, triggerStart + triggerSize)) return 'end'
  return null
}

/** Where the content opens beside the trigger, as the open variant draws them. */
function placementOf(
  graph: SceneGraph,
  variantId: string | null,
  behaviour: Behaviour
): OverlayPlacement | null {
  const variant = variantId ? graph.getNode(variantId) : undefined
  const trigger = variant && partFrame(graph, variant, behaviour, 'trigger')
  const content = variant && partFrame(graph, variant, behaviour, 'content')
  if (!trigger || !content) return null
  const t = boxOf(graph, trigger)
  const c = boxOf(graph, content)
  const gaps: [OverlaySide, number][] = [
    ['bottom', c.y - (t.y + t.height)],
    ['top', t.y - (c.y + c.height)],
    ['right', c.x - (t.x + t.width)],
    ['left', t.x - (c.x + c.width)]
  ]
  // Content drawn over its trigger opens nowhere beside it.
  const beside = maxBy(
    gaps.filter(([, gap]) => gap > -ALIGNED),
    ([, gap]) => gap
  )
  if (!beside) return null
  const [side, gap] = beside
  const across = side === 'top' || side === 'bottom'
  return {
    side,
    sideOffset: Math.max(0, Math.round(gap)),
    align: across ? alignment(c.x, c.width, t.x, t.width) : alignment(c.y, c.height, t.y, t.height)
  }
}

/** The words a select shows until a value is chosen: its value's text property's default. */
function placeholderOf(graph: SceneGraph, set: SceneNode, behaviour: Behaviour): string | null {
  if (behaviour.kind !== 'select') return null
  const property = textBinding(behaviour, 'value')
  const definition = behaviourProperties(graph, set).find((item) => item.id === property)
  return typeof definition?.defaultValue === 'string' ? definition.defaultValue : null
}

/**
 * Readies an overlay's markup for Reka and Radix, which render its content in a portal while
 * open and place it beside the trigger: the content drawn open, free of the frames and offsets
 * that place it in the design, and the trigger's open look on the trigger. Returns where the
 * content opens and a select's placeholder; null for an owner that is no overlay.
 */
export function overlayModel(
  graph: SceneGraph,
  set: SceneNode,
  behaviour: Behaviour | null,
  styles: StateStyles,
  parts: Map<StateElement, string>,
  options: Pick<SceneGraphToDesignOptions, 'vectorElement'>
): OverlayModel | null {
  if (!behaviour || !isOverlayKind(behaviour.kind)) return null
  const partOf = (id: string) => [...parts].find(([, part]) => part === id)?.[0]
  const placeholder = placeholderOf(graph, set, behaviour)
  openTrigger(partOf('trigger'))
  const drawn = partOf('content')
  if (!drawn) return { placement: null, placeholder }
  const { content, restId } = openContent(graph, set, styles, drawn, options)
  parts.delete(drawn)
  parts.set(content, 'content')
  unwrapContent(graph, styles, content, parts)
  freePlacement(content)
  styles.portal = content
  return {
    placement: behaviour.kind === 'dialog' ? null : placementOf(graph, restId, behaviour),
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
export type OverlayWrapper = 'provider' | 'root' | 'trigger' | 'portal'

/**
 * The renderless parts around one of an overlay's elements, outermost first. The root, whose
 * element is the design's own, sits in the overlay's root, and a tooltip's in its provider too;
 * the trigger is the design's element as the trigger's child, so the button it holds is not
 * nested in another, except a select's, which is Radix's and Reka's own button; the content
 * opens in a portal.
 */
export function overlayWrappers(node: ComponentElement, kind: string): OverlayWrapper[] {
  if (node.part === 'root') return kind === 'tooltip' ? ['provider', 'root'] : ['root']
  if (node.part === 'trigger') return kind === 'select' ? [] : ['trigger']
  if (node.part === 'content') return ['portal']
  return []
}

const WRAPPER_PARTS: Record<OverlayWrapper, string> = {
  provider: 'Provider',
  root: 'Root',
  trigger: 'Trigger',
  portal: 'Portal'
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
