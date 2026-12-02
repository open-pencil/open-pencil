import { es, jsx } from '@open-pencil/emit'

import type { ComponentElement, ComponentModel } from '../model'
import { overlayPart, overlayWrappers, type OverlayWrapper } from '../overlays'
import type { Parameter } from './fields'
import { PRIMITIVE, qualified } from './radix'
import { classValue, numeric, type MarkupUses } from './shared'

/** The props an overlay's root takes two ways, as Radix's root names them. */
const OPEN_PROPS = ['open', 'defaultOpen', 'onOpenChange'] as const

/** A select's chosen value, which its root takes two ways too. */
const VALUE_PROPS = ['value', 'defaultValue', 'onValueChange'] as const

/** The props the overlay's Radix root takes rather than the design's root element. */
function rootProps(component: ComponentModel): string[] {
  if (component.kind !== 'select') return [...OPEN_PROPS]
  return [...OPEN_PROPS, ...VALUE_PROPS, ...(component.disabled ? ['disabled'] : [])]
}

/** An overlay's props, which its Radix root takes, kept off the design's root element. */
export function overlayParameters(component: ComponentModel): Parameter[] {
  return rootProps(component).map((name) => ({ name }))
}

/**
 * An overlay's props: its root element's, since the design's root is an element Radix's root
 * renders none of, and the open state and a select's value from Radix's root.
 */
export function overlayPropsType(component: ComponentModel): es.SyntaxNode {
  const props = rootProps(component)
  // A select's value is a string, where an element's default value may be a number or list.
  const element = es.parseType(
    component.kind === 'select'
      ? `Omit<ComponentProps<'${component.tree.tag}'>, 'defaultValue'>`
      : `ComponentProps<'${component.tree.tag}'>`
  )
  return {
    type: 'TSIntersectionType',
    types: [
      element,
      es.fill(es.parseType('Pick<ComponentProps<typeof $Root>, $Names>'), {
        $Root: qualifiedPart(component, 'root'),
        $Names: es.stringUnionType(props)
      })
    ]
  }
}

/** `PopoverPrimitive.Root`: a renderless part of the overlay's Radix namespace, in type position. */
function qualifiedPart(component: ComponentModel, wrapper: OverlayWrapper) {
  const { namespace, part } = overlayPart(component.kind, wrapper)
  return qualified(namespace, part)
}

/** What a wrapper takes: the root its open state and a select's value, the trigger its child. */
function wrapperAttributes(wrapper: OverlayWrapper, component: ComponentModel): es.SyntaxNode[] {
  if (wrapper === 'trigger') return [jsx.attribute('asChild', null)]
  if (wrapper !== 'root') return []
  return rootProps(component).map((name) => jsx.attribute(name, jsx.container(es.identifier(name))))
}

/** The Radix part a wrapper is, around `child`. */
function wrapperElement(
  wrapper: OverlayWrapper,
  component: ComponentModel,
  child: es.SyntaxNode,
  depth: number
): es.SyntaxNode {
  const { namespace, part } = overlayPart(component.kind, wrapper)
  return jsx.element(
    `${PRIMITIVE(namespace)}.${part}`,
    wrapperAttributes(wrapper, component),
    [child],
    depth
  )
}

/** How many Radix parts an overlay puts around one of its elements, which sits that much deeper. */
export const overlayDepth = (node: ComponentElement, component: ComponentModel) =>
  component.overlay ? overlayWrappers(node, component.kind).length : 0

/** One of an overlay's elements inside the Radix parts that go around it. */
export function inOverlayParts(
  node: ComponentElement,
  component: ComponentModel,
  drawn: es.SyntaxNode,
  depth: number
): es.SyntaxNode {
  if (!component.overlay) return drawn
  const wrappers = overlayWrappers(node, component.kind)
  return wrappers.reduceRight(
    (child, wrapper, index) => wrapperElement(wrapper, component, child, depth + index),
    drawn
  )
}

/**
 * Where Radix opens the content beside the trigger, as the design draws it there. A select's
 * content opens beside its trigger only placed as a popper; by default it covers the trigger.
 */
export function contentPlacement(node: ComponentElement, component: ComponentModel) {
  const placement = component.overlay?.placement
  if (node.part !== 'content' || !placement) return []
  return [
    ...(component.kind === 'select' ? [jsx.attribute('position', jsx.stringValue('popper'))] : []),
    jsx.attribute('side', jsx.stringValue(placement.side)),
    ...(placement.sideOffset > 0 ? [numeric('sideOffset', placement.sideOffset)] : []),
    ...(placement.align ? [jsx.attribute('align', jsx.stringValue(placement.align))] : [])
  ]
}

/**
 * A select's value label: the chosen value, or the placeholder until one is chosen, in the text
 * layer's look. Radix's label takes no class of its own, so the layer's span holds it.
 */
export function selectValue(className: string, uses: MarkupUses, depth: number): es.SyntaxNode {
  const placeholder = uses.component.overlay?.placeholder
  const value = jsx.element(
    `${PRIMITIVE('Select')}.Value`,
    placeholder ? [jsx.attribute('placeholder', jsx.stringValue(placeholder))] : [],
    [],
    depth + 1
  )
  return jsx.element(
    'span',
    [jsx.attribute('className', classValue(uses.classOf(className)))],
    [value],
    depth
  )
}
