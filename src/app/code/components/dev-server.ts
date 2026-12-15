import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

/** Where Vite serves a project unless told otherwise. */
export const DEFAULT_CODE_COMPONENTS_DEV_SERVER = 'http://localhost:5173'

const stored = useLocalStorage<string>(
  'open-pencil:code-components-dev-server',
  DEFAULT_CODE_COMPONENTS_DEV_SERVER,
  { writeDefaults: false }
)

/** Whether `value` is a dev server's address: an address over HTTP or HTTPS. */
export function isDevServerAddress(value: string): boolean {
  if (!URL.canParse(value)) return false
  const { protocol } = new URL(value)
  return protocol === 'http:' || protocol === 'https:'
}

/**
 * The address of the dev server of the project whose components the canvas draws, which runs the
 * `@open-pencil/code-components` Vite plugin, remembered across sessions. It belongs to this
 * computer, not to a document: the same project is served at another port on another.
 */
export const codeComponentsDevServer = computed<string>({
  get: () => (isDevServerAddress(stored.value) ? stored.value : DEFAULT_CODE_COMPONENTS_DEV_SERVER),
  // An address that is none leaves the one in use.
  set: (value) => {
    if (isDevServerAddress(value)) stored.value = value
  }
})
