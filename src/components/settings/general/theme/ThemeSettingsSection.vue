<script setup lang="ts">
import { computed } from 'vue'

import { updateThemeChoice } from '@/app/settings/preferences/appearance'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { DEFAULT_THEME } from '@/app/settings/theme'
import { availableThemes, resolvedAppTheme, useAppTheme } from '@/app/shell/theme'
import { customThemes } from '@/app/shell/theme/custom'

import ThemeSettings from './ThemeSettings.vue'

/** Settings › Appearance › Theme, bound to the stored setting and the theme each appearance uses. */
const { theme: mode } = useAppTheme()

const choices = computed(() => appPreferences.value.appearance.themes)
const light = computed({
  get: () => choices.value.light,
  set: (id: string) => updateThemeChoice('light', id)
})
const dark = computed({
  get: () => choices.value.dark,
  set: (id: string) => updateThemeChoice('dark', id)
})
const defaults = DEFAULT_APP_PREFERENCES.appearance.themes
const modified = computed(
  () =>
    mode.value !== DEFAULT_THEME ||
    choices.value.light !== defaults.light ||
    choices.value.dark !== defaults.dark
)
const own = computed(() => new Set(customThemes.value.map((theme) => theme.id)))

function reset(): void {
  mode.value = DEFAULT_THEME
  updateThemeChoice('light', defaults.light)
  updateThemeChoice('dark', defaults.dark)
}
</script>

<template>
  <ThemeSettings
    v-model:mode="mode"
    v-model:light="light"
    v-model:dark="dark"
    :themes="availableThemes"
    :own="own"
    :appearance="resolvedAppTheme"
    :modified="modified"
    @reset="reset"
  />
</template>
