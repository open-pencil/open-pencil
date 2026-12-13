import * as v from 'valibot'

import { COMPONENT_ATTRIBUTES } from '@open-pencil/dom-css/scene-graph'

import { REVEALED, VARIANT_FROM, variantName, type KitVariantValue } from '../kit'
import type { InstanceAttributes } from '../react/instance'

const variantTemplateSchema = v.record(
  v.string(),
  v.union([
    v.string(),
    v.object({ attribute: v.string(), values: v.record(v.string(), v.string()) })
  ])
)

/** The variant a use's mapped attributes give it, or null when the set draws no such variant. */
function variantOf(use: Element, template: Record<string, KitVariantValue>) {
  const variant: Record<string, string> = {}
  for (const [property, value] of Object.entries(template)) {
    if (typeof value === 'string') {
      variant[property] = value
      continue
    }
    const state = use.getAttribute(value.attribute) ?? ''
    if (!Object.hasOwn(value.values, state)) return null
    variant[property] = value.values[state]
  }
  return variant
}

/**
 * Writes the variant of each use whose variant depends on what it rendered, as its mapped
 * attributes say: a radio its group checks has `data-state="checked"`. A use in a state its set
 * draws no variant of is no instance.
 */
function resolveVariants(container: Element, attributes: InstanceAttributes): void {
  for (const use of container.querySelectorAll(`[${VARIANT_FROM}]`)) {
    const parsed = v.safeParse(
      v.pipe(v.string(), v.parseJson(), variantTemplateSchema),
      use.getAttribute(VARIANT_FROM)
    )
    use.removeAttribute(VARIANT_FROM)
    const variant = parsed.success ? variantOf(use, parsed.output) : null
    if (variant) use.setAttribute(attributes.variant, variantName(variant))
    else use.removeAttribute(attributes.instance)
  }
}

/** The states Radix gives a part its control shows and hides while it is not shown. */
const CLOSED_STATES = new Set(['closed', 'inactive'])

/**
 * Marks each part its control shows and hides, which Radix mounts and shows whatever its state,
 * as a hidden layer while closed, as a closed accordion item's content or another tab's panel:
 * laid out in its place as it is once open, and taking no room once hidden.
 */
function keepClosedParts(container: Element, hidden: string): void {
  for (const part of container.querySelectorAll(`[${REVEALED}]`)) {
    part.removeAttribute(REVEALED)
    if (CLOSED_STATES.has(part.getAttribute('data-state') ?? '')) part.setAttribute(hidden, '')
  }
}

/**
 * Draws each slider thumb where Radix places it, without the span Radix wraps it in to do so: a
 * component generated from the design renders through Radix, which wraps the thumb again.
 */
function unwrapSliderThumbs(container: Element): void {
  for (const thumb of container.querySelectorAll('[role=slider]')) {
    const wrapper = thumb.parentElement
    if (!(thumb instanceof HTMLElement) || !(wrapper instanceof HTMLElement)) continue
    if (wrapper.childElementCount !== 1 || wrapper.style.position !== 'absolute') continue
    thumb.style.cssText = `${wrapper.style.cssText};${thumb.style.cssText}`
    wrapper.replaceWith(thumb)
  }
}

/** The attributes the markup is marked with once mounted: its instances', and a hidden layer's. */
export type MountAttributes = InstanceAttributes & { hidden: string }

/**
 * Lays each open overlay out where the page writes it, as a drawn component: Radix positions a
 * floating one, such as a popover's content, in a wrapper fixed to the viewport, measured from
 * boxes a page that is not laid out does not have, and a kit fixes a modal to its middle.
 */
function placeOpenOverlays(container: Element): void {
  for (const wrapper of container.querySelectorAll('[data-radix-popper-content-wrapper]')) {
    if (wrapper instanceof HTMLElement) wrapper.style.display = 'contents'
  }
  for (const modal of container.querySelectorAll('[role=dialog], [role=alertdialog]')) {
    if (!(modal instanceof HTMLElement)) continue
    // A kit's own overlay set places its content beside the trigger, where it shows once open.
    if (modal.closest(`[${COMPONENT_ATTRIBUTES.behaviour}]`)) modal.style.translate = 'none'
    else Object.assign(modal.style, { position: 'relative', inset: 'auto', translate: 'none' })
  }
}

/**
 * Settles mounted markup into what the import reads: closed parts hidden in place, open overlays
 * laid out where the page writes them, slider thumbs unwrapped, and variants that depend on what
 * a use rendered written out.
 */
export function settleMarkup(container: Element, attributes: MountAttributes): void {
  keepClosedParts(container, attributes.hidden)
  placeOpenOverlays(container)
  unwrapSliderThumbs(container)
  resolveVariants(container, attributes)
}
