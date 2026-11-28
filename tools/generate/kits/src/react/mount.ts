import { Window } from 'happy-dom'
import type { ReactElement } from 'react'

import { rasterImageSize } from '@open-pencil/html-engine'

/** Globals Node has that a page must see as the browser's own. */
const BROWSER_OWNED = new Set([
  'window',
  'document',
  'navigator',
  'location',
  'self',
  'top',
  'parent'
])

/**
 * Gives this realm a browser's globals from a happy-dom window, as a kit's components see them
 * once an app mounts: every property of the window Node lacks, as happy-dom's global registrator
 * sets them, and the window's own `window` and `document`. It runs in the render worker, whose
 * realm ends with the render.
 */
export function installBrowserGlobals(): void {
  const window = new Window({ url: 'http://localhost/' })
  for (const name of Object.getOwnPropertyNames(window)) {
    if (name in globalThis && !BROWSER_OWNED.has(name)) continue
    const value = name === 'window' || name === 'self' ? window : Reflect.get(window, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, writable: true })
  Object.defineProperty(window, 'Image', { value: loadingImage(window), configurable: true })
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
      const bytes = await fetch(url).then(
        async (response) => (response.ok ? new Uint8Array(await response.arrayBuffer()) : null),
        () => null
      )
      this.#size = bytes ? rasterImageSize(bytes) : null
      this.#complete = true
      this.dispatchEvent(new window.Event(this.#size ? 'load' : 'error'))
    }
  }
}

/**
 * The markup a React element mounts to once its effects have run, as a browser shows it: what
 * a primitive measures or registers on mount, such as a slider's thumb, is in place.
 */
export async function mountedMarkup(element: ReactElement): Promise<string> {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(element))
  // What the images the page loads change, as an avatar's showing once it has loaded.
  while (loading.size > 0) await act(async () => Promise.all(loading))
  const html = container.innerHTML
  await act(async () => root.unmount())
  return html
}
