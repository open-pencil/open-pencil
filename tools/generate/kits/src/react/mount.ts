import { Window } from 'happy-dom'
import type { ReactElement } from 'react'
import * as v from 'valibot'

import { COMPONENT_ATTRIBUTES } from '@open-pencil/dom-css/scene-graph'
import { rasterImageSize } from '@open-pencil/html-engine'

import { REVEALED, VARIANT_FROM, variantName, type KitVariantValue } from '../kit'
import type { InstanceAttributes } from './instance'

/**
 * Globals Node has that a page must see as the browser's own: events among them, which the
 * window's elements dispatch only when they are its own, as an OTP input's are.
 */
const BROWSER_OWNED = new Set([
  'window',
  'document',
  'navigator',
  'location',
  'self',
  'top',
  'parent',
  'Event',
  'CustomEvent',
  'EventTarget'
])

/**
 * Gives this realm a browser's globals from a happy-dom window, as a kit's components see them
 * once an app mounts: every property of the window Node lacks, as happy-dom's global registrator
 * sets them, and the window's own `window` and `document`. It runs in the render worker, whose
 * realm ends with the render.
 */
export function installBrowserGlobals(): void {
  const window = new Window({ url: 'http://localhost/' })
  // Before the globals take the window's, so `new Image()` loads as `new window.Image()` does.
  Object.defineProperty(window, 'Image', { value: loadingImage(window), configurable: true })
  for (const name of Object.getOwnPropertyNames(window)) {
    if (name in globalThis && !BROWSER_OWNED.has(name)) continue
    const value = name === 'window' || name === 'self' ? window : Reflect.get(window, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, writable: true })
}

/** The image loads a page started and has not seen end, which its markup waits for. */
const loading = new Set<Promise<void>>()

/**
 * happy-dom's `Image`, which loads what it is given as a browser does: it fetches the image, is
 * `complete` with its natural size once it has, and fires `load`, or `error` when the fetch
 * fails or the bytes are no image, so a primitive that shows an image once it has loaded, such
 * as an avatar's, shows it.
 */
function loadingImage(window: Window): typeof window.Image {
  const Base = window.Image
  return class LoadingImage extends Base {
    /** The image's size once it has loaded, or null while it loads and after it fails. */
    #size: readonly [number, number] | null = null
    #complete = false

    override get complete(): boolean {
      return this.#complete
    }

    override get naturalWidth(): number {
      return this.#size?.[0] ?? 0
    }

    override get naturalHeight(): number {
      return this.#size?.[1] ?? 0
    }

    override get src(): string {
      return super.src
    }

    override set src(url: string) {
      super.src = url
      this.#complete = false
      const done = this.#load(url)
      loading.add(done)
      void done.finally(() => loading.delete(done))
    }

    async #load(url: string): Promise<void> {
      // A fetch that fails, even while it reads the body, is an image that fails to load.
      this.#size = await fetch(url)
        .then(async (response) =>
          response.ok ? rasterImageSize(new Uint8Array(await response.arrayBuffer())) : null
        )
        .catch(() => null)
      this.#complete = true
      this.dispatchEvent(new window.Event(this.#size ? 'load' : 'error'))
    }
  }
}

/**
 * The markup a React element mounts to once its effects have run, as a browser shows it: what
 * a primitive measures or registers on mount, such as a slider's thumb, is in place.
 */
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

export async function mountedMarkup(
  element: ReactElement,
  attributes: MountAttributes
): Promise<string> {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(element))
  // What the images the page loads change, as an avatar's showing once it has loaded.
  while (loading.size > 0) await act(async () => Promise.all(loading))
  keepClosedParts(container, attributes.hidden)
  placeOpenOverlays(container)
  unwrapSliderThumbs(container)
  resolveVariants(container, attributes)
  const html = container.innerHTML
  await act(async () => root.unmount())
  return html
}
