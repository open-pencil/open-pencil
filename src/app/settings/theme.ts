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
