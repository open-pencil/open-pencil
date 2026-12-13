import { Window } from 'happy-dom'

import { rasterImageSize } from '@open-pencil/html-engine'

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
  installFontFaces(window)
  for (const name of Object.getOwnPropertyNames(window)) {
    if (name in globalThis && !BROWSER_OWNED.has(name)) continue
    const value = name === 'window' || name === 'self' ? window : Reflect.get(window, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, writable: true })
}

/**
 * A face a page registers from script, as `new FontFace(family, source)`: happy-dom has none.
 * The kit's stylesheet declares the faces its page draws with, so a registered face only needs to
 * be held, and loads at once.
 */
class RegisteredFontFace {
  readonly status = 'loaded'
  readonly loaded: Promise<this>
  constructor(
    readonly family: string,
    readonly source: string | ArrayBuffer,
    readonly descriptors: Record<string, string> = {}
  ) {
    this.loaded = Promise.resolve(this)
  }
  load(): Promise<this> {
    return this.loaded
  }
}

/**
 * Gives the window the `FontFace` and `document.fonts` a browser has, which happy-dom lacks, as an
 * app's setup registers its interface font through them.
 */
function installFontFaces(window: Window): void {
  if (!('FontFace' in window)) {
    Object.defineProperty(window, 'FontFace', { value: RegisteredFontFace, configurable: true })
  }
  if ('fonts' in window.document) return
  const faces = new Set<unknown>()
  const fonts = Object.assign(faces, {
    status: 'loaded',
    ready: Promise.resolve(faces),
    check: () => true,
    load: () => Promise.resolve([])
  })
  Object.defineProperty(window.document, 'fonts', { value: fonts, configurable: true })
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

/** The image loads a page started that have not ended yet, which its markup waits for. */
export function imagesLoading(): Promise<void>[] {
  return [...loading]
}
