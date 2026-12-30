import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

import { validSettingsURL } from '@/app/settings/validation/schema'

/** Where Vite serves a project unless told otherwise. */
export const DEFAULT_CODE_COMPONENTS_DEV_SERVER = 'http://localhost:5173'

const stored = useLocalStorage<string>(
  'open-pencil:code-components-dev-server',
  DEFAULT_CODE_COMPONENTS_DEV_SERVER,
  { writeDefaults: false }
)

/**
 * The address of the dev server of the project whose components the canvas draws, which runs the
 * `@open-pencil/code-components` Vite plugin, remembered across sessions. It belongs to this
 * computer, not to a document: the same project is served at another port on another.
 */
export const codeComponentsDevServer = computed<string>({
  get: () => (validSettingsURL(stored.value) ? stored.value : DEFAULT_CODE_COMPONENTS_DEV_SERVER),
  // An address that is none leaves the one in use.
  set: (value) => {
    if (validSettingsURL(value)) stored.value = value
  }
})
