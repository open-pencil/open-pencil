import { useLocalStorage, usePreferredDark } from '@vueuse/core'
import { computed, watchEffect } from 'vue'

import { parseColor } from '@open-pencil/scene-graph/color'

import { appPreferences } from '@/app/settings/preferences/store'
import {
  applyPageTheme,
  DEFAULT_THEME,
  resolveAppTheme,
  THEME_STORAGE_KEY,
  type AppTheme
} from '@/app/settings/theme'
import { accentBaseColor, deriveAccentPalette, textSurfaces } from '@/app/theme/accent/palette'
import { availableThemes, chooseTheme } from '@/app/theme/choose'
import { provideThemeComponents } from '@/app/theme/components'
import { customThemes } from '@/app/theme/custom'
import { resolveTheme } from '@/app/theme/define'
import { applyThemeProperties, themeProperties } from '@/app/theme/page'

/**
 * Takes the editor's appearance, theme, and accent, which a Cloud server's pages share with the
 * editor it serves from the same address, so the boot splash and the page keep the editor's look.
 * Elsewhere, as for the metrics dashboard or a Cloud on another address than its editor, nothing is
 * stored, and the built-in Light or Dark of the system's appearance applies. Call it in the
 * page's root component: it restyles the shared components below as the theme does.
 */
export function usePortalTheme(): void {
  const setting = useLocalStorage<AppTheme>(THEME_STORAGE_KEY, DEFAULT_THEME, {
    writeDefaults: false
  })
  const prefersDark = usePreferredDark()
  const appearance = computed(() => resolveAppTheme(setting.value, prefersDark.value))
  const theme = computed(() =>
    resolveTheme(
      chooseTheme(
        appearance.value,
        appPreferences.value.appearance.themes[appearance.value],
        availableThemes(customThemes.value)
      )
    )
  )
  provideThemeComponents(() => theme.value.components)
  watchEffect(() => {
    const { accent } = appPreferences.value.appearance
    // A page has no desktop accent to follow, so the system's reads as the default.
    const base = accentBaseColor(accent, null, parseColor(theme.value.accent))
    const palette = deriveAccentPalette(base, appearance.value, textSurfaces(theme.value.colors))
    applyPageTheme(appearance.value)
    applyThemeProperties(themeProperties(theme.value, palette, accent))
  })
}
