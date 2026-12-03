import type { DesignElement } from '#dom-css/types'

/**
 * The attributes a page marks components with. An element with `component` becomes a main
 * component of that name; inside an element with `component-set` it is a variant, named by its
 * properties, such as `Size=Small, State=Hover`. In a component, `text`, `visible`, and `slot`
 * name the property that sets an element's text, shows it, or takes its content.
 *
 * `reka` names the Reka UI element an element is, as Design JSX writes it: a component marked
 * `Switch.Root` behaves as a switch, and a box inside it marked `Switch.Thumb` is its thumb.
 * `behaviour`, beside a root, binds the control's values to the component's properties by name,
 * as the `set_behaviour` tool takes them without the kind: `{"values":{"value":"State"}}`.
 *
 * Outside its component, an element marked `instance` with a component's or set's name is an
 * instance of it, of the variant whose properties `variant` names, such as `Checked=On`.
 *
 * `hidden` hides an element's layer, which the page lays out and shows: a hidden layer takes no
 * room, as `visibility: hidden` keeps, so a closed accordion item's content, drawn in its place
 * and marked, is there to show without its parent leaving room for it.
 */
export const COMPONENT_ATTRIBUTES = {
  set: 'data-op-component-set',
  component: 'data-op-component',
  text: 'data-op-text',
  visible: 'data-op-visible',
  slot: 'data-op-slot',
  reka: 'data-op-reka',
  behaviour: 'data-op-behaviour',
  instance: 'data-op-instance',
  variant: 'data-op-variant',
  hidden: 'data-op-hidden'
} as const

/** The marks that only say more about another, which an element without that one ignores. */
const QUALIFIERS: ReadonlySet<string> = new Set([
  COMPONENT_ATTRIBUTES.behaviour,
  COMPONENT_ATTRIBUTES.variant
])

/**
 * Whether a page marks the element as a part of a control, such as a dialog's title, which needs
 * a box of its own: it is never text alone, nor a run of its parent's text.
 */
export const isRekaPart = (element: DesignElement) =>
  Object.hasOwn(element.attrs, COMPONENT_ATTRIBUTES.reka)

/**
 * Whether a page marks the element, which then keeps a layer of its own; a `variant` without an
 * `instance`, or a `behaviour` without a `reka` mark, marks nothing.
 */
export function isMarked(element: DesignElement): boolean {
  return Object.values(COMPONENT_ATTRIBUTES).some(
    (name) => !QUALIFIERS.has(name) && Object.hasOwn(element.attrs, name)
  )
}
