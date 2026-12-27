import { createApp, nextTick, type Component } from 'vue'

import { placeHostMarks } from '../dom/host'
import { settleMarkup, type MountAttributes } from '../dom/markup'

/** The comments Vue writes where a teleport's content would be, had it stayed in place. */
const TELEPORT_MARKERS = new Set(['teleport start', 'teleport end'])

/**
 * Removes each element that only holds a teleport whose content went elsewhere, as a closed
 * select's content does to collect its items for the trigger: with no attributes and nothing but
 * the teleport's markers, it draws nothing, and in a set it would be a layer beside a variant.
 */
function dropEmptyTeleportHosts(container: Element): void {
  for (const element of container.querySelectorAll('*')) {
    const nodes = [...element.childNodes]
    const onlyMarkers =
      nodes.length > 0 &&
      nodes.every((node) => node.nodeType === 8 && TELEPORT_MARKERS.has(node.textContent ?? ''))
    if (onlyMarkers && element.attributes.length === 0) element.remove()
  }
}

/**
 * The markup a Vue component mounts to once its mounted hooks have run, as a browser shows it:
 * what a primitive measures or registers on mount is in place.
 */
export async function mountedMarkup(
  page: Component,
  props: Record<string, unknown>,
  attributes: MountAttributes,
  /**
   * The image loads the page started, from the registry of the `Image` the worker installed: the
   * mount loads through Vite, as a module of its own, so it is handed the worker's.
   */
  imagesLoading: () => Promise<void>[]
): Promise<string> {
  const container = document.createElement('div')
  document.body.append(container)
  const app = createApp(page, props)
  app.config.errorHandler = (error) => {
    throw error
  }
  app.mount(container)
  await nextTick()
  // What the images the page loads change, as an avatar's showing once it has loaded.
  for (let images = imagesLoading(); images.length > 0; images = imagesLoading()) {
    await Promise.all(images)
    await nextTick()
  }
  dropEmptyTeleportHosts(container)
  placeHostMarks(container)
  settleMarkup(container, attributes)
  const html = container.innerHTML
  app.unmount()
  return html
}
