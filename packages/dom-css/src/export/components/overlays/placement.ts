import { ownerVariants } from '#dom-css/behaviours/states/model'
import { groupBy, maxBy } from 'es-toolkit/array'
import { mapValues } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { es } from '@open-pencil/emit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourProperties,
  booleanBinding,
  partBinding,
  type Behaviour
} from '@open-pencil/scene-graph/behaviours'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'

import type { ComponentModel } from '../model'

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

/** Where the content opens for each value of the variant property that moves it. */
export interface PlacementByProperty {
  property: string
  values: Record<string, OverlayPlacement>
}

/** How far apart two edges may be drawn and still line up, in pixels. */
const ALIGNED = 0.5

const near = (a: number, b: number) => Math.abs(a - b) <= ALIGNED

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
export function placementOf(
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

/** The variants that draw the overlay open: those of its Open value, or all when a boolean shows it. */
function openVariants(graph: SceneGraph, set: SceneNode, behaviour: Behaviour): SceneNode[] {
  const binding = booleanBinding(behaviour, 'open')
  const definition = behaviourProperties(graph, set).find((item) => item.id === binding?.propertyId)
  const variants = ownerVariants(graph, set)
  if (!binding || definition?.type !== 'VARIANT') return variants
  return variants.filter(
    (variant) => variant.componentPropertyValues[definition.name] === binding.on
  )
}

/**
 * Where the content opens for each value of a variant property, when the open variants draw it
 * in more than one place and that one property decides where; null when it opens in one place,
 * somewhere not beside its trigger, or where no one property decides.
 */
export function placementByProperty(
  graph: SceneGraph,
  set: SceneNode,
  behaviour: Behaviour
): PlacementByProperty | null {
  const open = openVariants(graph, set, behaviour)
  const placed = open.flatMap((variant) => {
    const placement = placementOf(graph, variant.id, behaviour)
    return placement ? [{ values: variant.componentPropertyValues, placement }] : []
  })
  if (placed.length === 0 || placed.length !== open.length) return null
  const [first] = placed
  if (placed.every((item) => isEqual(item.placement, first.placement))) return null
  for (const definition of behaviourProperties(graph, set)) {
    if (definition.type !== 'VARIANT') continue
    const byValue = groupBy(placed, (item) => item.values[definition.name])
    const decides = Object.values(byValue).every((group) =>
      group.every((item) => isEqual(item.placement, group[0]?.placement))
    )
    if (decides)
      return {
        property: definition.name,
        values: mapValues(byValue, (group) => group[0]?.placement ?? first.placement)
      }
  }
  return null
}

/** A prop that places the content: its fixed value, or an expression of the component's props. */
export interface PlacementAttribute {
  name: keyof OverlayPlacement
  value: string | number | es.SyntaxNode
}

/** `size === 'Small' ? 'top' : 'bottom'`: a value chosen by a variant prop, the last otherwise. */
function chosen(prop: string, values: [string, string | number | null][]): es.SyntaxNode {
  const literal = (value: string | number | null) => {
    if (value === null) return es.identifier('undefined')
    return typeof value === 'number' ? es.number(value) : es.string(value)
  }
  const last = values.at(-1)
  return values.slice(0, -1).reduceRight<es.SyntaxNode>(
    (otherwise, [option, value]) =>
      es.fill(es.parseExpression('$prop === $option ? $value : $otherwise'), {
        $prop: es.identifier(prop),
        $option: es.string(option),
        $value: literal(value),
        $otherwise: otherwise
      }),
    literal(last ? last[1] : null)
  )
}

/**
 * The props that place the content where the design draws it: each fixed, or chosen by the
 * variant prop that moves it. A gap of none and content not lined up are left to the library.
 */
export function placementAttributes(component: ComponentModel): PlacementAttribute[] {
  const overlay = component.overlay
  const placement = overlay?.placement
  if (!placement) return []
  const by = overlay.placementBy
  const prop = by && component.props.find((item) => item.property === by.property)
  const entries = prop ? Object.entries(by.values) : []
  const attribute = <K extends keyof OverlayPlacement>(
    name: K,
    shown: (value: OverlayPlacement[K]) => boolean
  ): PlacementAttribute[] => {
    const values = entries.map(([option, item]): [string, OverlayPlacement[K]] => [
      option,
      item[name]
    ])
    if (prop && values.some(([, value]) => value !== placement[name]))
      return values.some(([, value]) => shown(value))
        ? [{ name, value: chosen(prop.name, values) }]
        : []
    const value = placement[name]
    return shown(value) && value !== null ? [{ name, value }] : []
  }
  return [
    ...attribute('side', () => true),
    ...attribute('sideOffset', (value) => value > 0),
    ...attribute('align', (value) => value !== null)
  ]
}
