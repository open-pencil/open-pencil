import { useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'

import type { ThemeDefinition } from './define'
import { customThemesSchema } from './schema'

const STORAGE_KEY = 'open-pencil:themes:v1'

/**
 * The themes a person made or imported, kept on this device under their own key: they are content,
 * and a write of them can neither carry stale settings nor fail a settings write. Every read, one
 * from another tab included, goes through the schema, which keeps each theme that reads.
 */
/** Why the last write of the list failed, until the next one; storage that is full refuses it. */
let lastWriteError: unknown = null

/** Clears the last write's failure before a write that wants to know whether it was kept. */
export function clearThemeWriteError(): void {
  lastWriteError = null
}

/** Whether the last write since `clearThemeWriteError` was refused. */
export function themeWriteFailed(): boolean {
  return lastWriteError !== null
}

export const customThemes = useLocalStorage<ThemeDefinition[]>(STORAGE_KEY, [], {
  // Written as it changes, so a save knows at once whether the theme was kept, and only then: a page
  // that only reads them stores nothing.
  flush: 'sync',
  writeDefaults: false,
  onError: (error) => {
    lastWriteError = error
    console.warn('Could not keep the themes on this device', error)
  },
  serializer: {
    read: (text) => {
      const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), customThemesSchema), text)
      return parsed.success ? parsed.output : []
    },
    write: (themes) => JSON.stringify(themes)
  }
})
