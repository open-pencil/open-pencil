import { joinURL } from 'ufo'

import { isRecord } from '@open-pencil/std/records'

/** Where a project's dev server serves its component host page, under the server's address. */
export const PROJECT_HOST_PATH = '/__open-pencil/code-components'

/**
 * Where a project's dev server says which names its modules export components by, under the
 * server's address: its host page posts the modules it offers and takes the names of each.
 */
export const PROJECT_EXPORTS_PATH = `${PROJECT_HOST_PATH}/exports`

/**
 * Where a project's dev server says which props a component's types declare, under the server's
 * address: its host page posts the component and takes its props.
 */
export const PROJECT_PROPS_PATH = `${PROJECT_HOST_PATH}/props`

/** The element components mount in, in every host page. */
export const HOST_ROOT_ID = 'root'

/**
 * The event a project's host page hears on its window once its dev server has put a change to
 * the project's files in place.
 */
export const PROJECT_CHANGED_EVENT = 'open-pencil:code-components-changed'

/**
 * The event a project's host page hears on its window when its dev server is about to load it
 * again, as it does once it has bundled a dependency it had not met.
 */
export const PROJECT_RELOADING_EVENT = 'open-pencil:code-components-reloading'

/**
 * Whether the full reload Vite's client announces with `payload` (`vite:beforeFullReload`)
 * replaces the host page at `pagePath`, under the server's public `base`. Vite announces a
 * reload to every page and then reloads only those it concerns: a change to another HTML page
 * leaves this one, as its client checks it.
 */
export function reloadsHostPage(payload: unknown, pagePath: string, base: string): boolean {
  const path = isRecord(payload) && typeof payload.path === 'string' ? payload.path : undefined
  if (!path?.endsWith('.html')) return true
  const changed = base + path.slice(1)
  return (
    pagePath === changed ||
    path === '/index.html' ||
    (pagePath.endsWith('/') && `${pagePath}index.html` === changed)
  )
}

/** The element of a project's host page that holds its settings, as JSON. */
export const PROJECT_HOST_CONFIG_ID = 'open-pencil-code-components'

/** The host page of the project whose dev server is at `server`, such as `http://localhost:5173`. */
export function projectHostURL(server: string): string {
  return joinURL(server, PROJECT_HOST_PATH)
}

/**
 * The editors a project's host page answers besides those on this computer: the hosted web app
 * and the desktop app, by the origins their pages have.
 */
export const DEFAULT_EDITOR_ORIGINS: readonly string[] = [
  'https://app.openpencil.dev',
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost'
]

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Whether a page at `origin` may ask a project's host page for its components: one of `editors`,
 * or any page this computer serves to itself, as a dev server or the desktop app does. A page
 * from anywhere else could otherwise frame the dev server and read what the project renders.
 */
export function acceptsEditorOrigin(origin: string, editors: readonly string[]): boolean {
  if (editors.includes(origin)) return true
  if (!URL.canParse(origin)) return false
  const { protocol, hostname } = new URL(origin)
  if (protocol !== 'http:' && protocol !== 'https:') return false
  return LOOPBACK_HOSTS.has(hostname) || hostname.endsWith('.localhost')
}
