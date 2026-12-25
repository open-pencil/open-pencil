import { computed } from 'vue'

import { parseColor } from '@open-pencil/scene-graph/color'

import { updateAccentPreference } from '@/app/settings/preferences/appearance'
import { appPreferences } from '@/app/settings/preferences/store'
import { accentBaseColor, deriveAccentPalette, textSurfaces } from '@/app/theme/accent/palette'
import type { ResolvedTheme } from '@/app/theme/define'

import { systemAccentColor } from './system'

export const accentPreference = computed({
  get: () => appPreferences.value.appearance.accent,
  set: updateAccentPreference
})

/** The accent family on the theme in effect, for text on its own surfaces. */
export function useAccentPalette(theme: () => ResolvedTheme) {
  return computed(() => {
    const { appearance, colors, accent } = theme()
    const base = accentBaseColor(
      accentPreference.value,
      systemAccentColor.value,
      parseColor(accent)
    )
    return deriveAccentPalette(base, appearance, textSurfaces(colors))
  })
}
