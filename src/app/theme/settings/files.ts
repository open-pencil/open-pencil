import * as v from 'valibot'

import { randomHex } from '@open-pencil/std/random'

import { saveExportedFile } from '@/app/document/export/files'
import { downloadBlob } from '@/app/document/io/browser'

import type { ThemeDefinition } from '../define'
import { themeFileSchema } from '../schema'

const THEME_FILE_EXTENSION = '.json'
const THEME_FILE_MIME = 'application/json'
export const THEME_FILE_ACCEPT = `${THEME_FILE_EXTENSION},${THEME_FILE_MIME}`

/** An id for a theme a person makes or imports, apart from every built-in and bundled one. */
export function newThemeId(): string {
  return `custom-${randomHex(8)}`
}

/** The theme as a file to share, without its id, which importing gives anew. */
export function themeFileText(theme: ThemeDefinition): string {
  const { id: _id, ...shared } = theme
  return `${JSON.stringify({ type: 'open-pencil-theme', version: 1, theme: shared }, null, 2)}\n`
}

/** Saves the theme as a file; `false` means the person cancelled. */
export function exportThemeFile(theme: ThemeDefinition): Promise<boolean> {
  const data = new TextEncoder().encode(themeFileText(theme))
  return saveExportedFile(
    data,
    `${theme.name}${THEME_FILE_EXTENSION}`,
    'Theme',
    THEME_FILE_EXTENSION,
    THEME_FILE_MIME,
    downloadBlob
  )
}

/** The theme a file holds, with a new id, or null when it holds no theme. */
export function parseThemeFile(text: string): ThemeDefinition | null {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), themeFileSchema), text)
  return parsed.success ? { ...parsed.output.theme, id: newThemeId() } : null
}
