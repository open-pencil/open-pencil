import { useLocalStorage, usePreferredDark } from '@vueuse/core'
import { computed, watch } from 'vue'

import type { RulerTheme } from '@open-pencil/core/canvas'
import { IS_BROWSER } from '@open-pencil/core/constants'
import { parseColor } from '@open-pencil/scene-graph/color'
import type { ThemeAppearance } from '@open-pencil/theme'

import { getActiveEditorStoreOrNull, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { appPreferences } from '@/app/settings/preferences/store'
import {
  applyPageTheme,
  DEFAULT_THEME,
  resolveAppTheme,
  storeThemeCanvas,
  THEME_STORAGE_KEY,
  type AppTheme
} from '@/app/settings/theme'
import { accentPreference, useAccentPalette } from '@/app/shell/accent'
import { availableThemes as availableThemesOf, chooseTheme } from '@/app/theme/choose'
import { customThemes } from '@/app/theme/custom'
import { resolveTheme, type ThemeDefinition } from '@/app/theme/define'
import { applyThemeProperties, themeProperties } from '@/app/theme/page'

const theme = useLocalStorage<AppTheme>(THEME_STORAGE_KEY, DEFAULT_THEME)
const prefersDark = usePreferredDark()
/** The appearance in effect. */
export const resolvedAppTheme = computed(() => resolveAppTheme(theme.value, prefersDark.value))

/** Every theme a person can pick: the bundled ones, then their own. */
export const availableThemes = computed(() => availableThemesOf(customThemes.value))

/** The theme an appearance uses: the one picked for it, or its built-in theme if that is gone. */
export function themeFor(appearance: ThemeAppearance): ThemeDefinition {
  return chooseTheme(
    appearance,
    appPreferences.value.appearance.themes[appearance],
    availableThemes.value
  )
}

/** The theme in effect, resolved to its colors. */
export const activeTheme = computed(() => resolveTheme(themeFor(resolvedAppTheme.value)))
const accentPalette = useAccentPalette(() => activeTheme.value)

function readRulerTheme(): RulerTheme | null {
  if (!IS_BROWSER || !('document' in globalThis)) return null
  const style = getComputedStyle(document.documentElement)
  return {
    background: parseColor(style.getPropertyValue('--color-ruler-bg')),
    tick: parseColor(style.getPropertyValue('--color-ruler-tick')),
    text: parseColor(style.getPropertyValue('--color-ruler-text'))
  }
}

function updateCanvasTheme(): void {
  if (!IS_BROWSER) return
  const store = getActiveEditorStoreOrNull()
  if (!store) return
  store.state.rulerTheme = readRulerTheme() ?? undefined
  store.state.theme = resolvedAppTheme.value
  store.state.selectionTheme = accentPalette.value.selection
  store.requestRepaint()
}

export function getAppTheme(): AppTheme {
  return theme.value
}

export function setAppTheme(value: AppTheme): void {
  theme.value = value
}

function applyTheme(value: ThemeAppearance, setting: AppTheme): void {
  if (!IS_BROWSER || !('document' in globalThis)) return
  applyPageTheme(value)
  document.documentElement.dataset.themeSetting = setting
  applyThemeProperties(
    themeProperties(activeTheme.value, accentPalette.value, accentPreference.value)
  )
  storeThemeCanvas({
    light: resolveTheme(themeFor('light')).colors.canvas,
    dark: resolveTheme(themeFor('dark')).colors.canvas
  })
  updateCanvasTheme()
}

export function useAppTheme() {
  watch(
    [
      resolvedAppTheme,
      theme,
      activeTheme,
      accentPalette,
      () => appPreferences.value.appearance.themes
    ],
    ([value, setting]) => applyTheme(value, setting),
    { immediate: true }
  )

  // Editors may mount after the theme was applied; push the canvas (ruler)
  // theme whenever the active editor changes so rulers always match.
  const activeStoreRef = useActiveEditorStoreRef()
  watch([activeStoreRef, resolvedAppTheme, activeTheme, accentPalette], () => updateCanvasTheme(), {
    flush: 'post'
  })

  const isLight = computed(() => resolvedAppTheme.value === 'light')

  function toggleTheme(): void {
    theme.value = isLight.value ? 'dark' : 'light'
  }

  return { theme, resolvedTheme: resolvedAppTheme, isLight, setTheme: setAppTheme, toggleTheme }
}

applyTheme(resolvedAppTheme.value, theme.value)
