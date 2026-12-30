/**
 * The stored theme setting, shared by the editor, the Cloud server's pages, and the boot splash
 * every page draws before its script loads (`src/splash/theme.ts`), so they all start in one
 * theme. It depends on nothing, so the splash's inlined script stays small.
 */
export const APP_THEMES = ['dark', 'light', 'auto'] as const
export type AppTheme = (typeof APP_THEMES)[number]

export const THEME_STORAGE_KEY = 'open-pencil:theme'
/** The system's light or dark appearance, which new installs and Reset follow. */
export const DEFAULT_THEME: AppTheme = 'auto'

/** The theme in effect; a stored value that is not a theme reads as the default, the system's. */
export function resolveAppTheme(setting: unknown, prefersDark: boolean): 'dark' | 'light' {
  if (setting === 'dark' || setting === 'light') return setting
  return prefersDark ? 'dark' : 'light'
}

/** Gives the page a theme: the stylesheet's colours and the browser's own controls and scrollbars. */
export function applyPageTheme(theme: 'dark' | 'light'): void {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}

/** The stored setting as the page starts, or null where storage cannot be read. */
export function readStoredTheme(): string | null {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY)
  } catch {
    return null
  }
}

/** Each appearance's canvas color in the themes last applied, for the splash to start on. */
export const THEME_CANVAS_STORAGE_KEY = 'open-pencil:theme-canvas'

const HEX_COLOR = /^#[\da-f]{6}$/i

/** Remembers each appearance's canvas color; a page that cannot store keeps the stylesheet's. */
export function storeThemeCanvas(canvas: Record<'dark' | 'light', string>): void {
  try {
    localStorage.setItem(THEME_CANVAS_STORAGE_KEY, JSON.stringify(canvas))
  } catch (error) {
    // The splash then starts on the built-in canvas, which is all this costs.
    console.warn('Could not remember the theme canvas for the boot splash', error)
  }
}

/** The stored canvas color of `theme`, or null for the stylesheet's own. */
export function readThemeCanvas(theme: 'dark' | 'light'): string | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(THEME_CANVAS_STORAGE_KEY) ?? 'null')
    if (typeof stored !== 'object' || stored === null) return null
    const canvas: unknown = Reflect.get(stored, theme)
    return typeof canvas === 'string' && HEX_COLOR.test(canvas) ? canvas : null
  } catch {
    return null
  }
}
