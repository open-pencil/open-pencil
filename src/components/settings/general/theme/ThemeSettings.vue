<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { settingsTheme, type ThemeAppearance } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import type { AppTheme } from '@/app/settings/theme'
import type { ThemeDefinition } from '@/app/shell/theme/define'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import ThemePicker from './ThemePicker.vue'

/**
 * Settings › Appearance › Theme: light, dark, or the system's, and the theme each appearance uses,
 * both of them while following the system.
 */
const {
  themes,
  editable,
  modified = false
} = defineProps<{
  themes: readonly ThemeDefinition[]
  editable: (theme: ThemeDefinition) => boolean
  modified?: boolean
}>()
const mode = defineModel<AppTheme>('mode', { required: true })
const light = defineModel<string>('light', { required: true })
const dark = defineModel<string>('dark', { required: true })
const emit = defineEmits<{
  reset: []
  create: [appearance: ThemeAppearance]
  import: [appearance: ThemeAppearance]
  edit: [theme: ThemeDefinition]
  duplicate: [theme: ThemeDefinition]
  export: [theme: ThemeDefinition]
  delete: [theme: ThemeDefinition]
}>()

const menu = useMessages('menu')
const messages = useMessages('settings')
const settings = tv(settingsTheme)()

const modes = computed(() => [
  { value: 'auto' as const, label: menu.value.themeAuto },
  { value: 'light' as const, label: menu.value.themeLight },
  { value: 'dark' as const, label: menu.value.themeDark }
])
/** The appearances whose theme can be picked: both while following the system. */
const rows = computed(() =>
  (['light', 'dark'] as const)
    .filter((appearance) => mode.value === 'auto' || mode.value === appearance)
    .map((appearance) => ({
      appearance,
      label: appearance === 'light' ? messages.value.themeLightRow : messages.value.themeDarkRow,
      themes: themes.filter((theme) => theme.appearance === appearance)
    }))
)
</script>

<template>
  <SettingsRow :label="menu.theme" :modified="modified" @reset="emit('reset')">
    <SegmentedControl v-model="mode" :options="modes" :label="menu.theme" />
  </SettingsRow>
  <div
    v-for="row in rows"
    :key="row.appearance"
    :class="settings.row({ class: 'flex-col items-stretch gap-2' })"
    data-slot="settings-row"
  >
    <span :class="settings.rowLabel()">{{ row.label }}</span>
    <ThemePicker
      :model-value="row.appearance === 'light' ? light : dark"
      :label="row.label"
      :themes="row.themes"
      :editable="editable"
      @update:model-value="row.appearance === 'light' ? (light = $event) : (dark = $event)"
      @create="emit('create', row.appearance)"
      @import="emit('import', row.appearance)"
      @edit="emit('edit', $event)"
      @duplicate="emit('duplicate', $event)"
      @export="emit('export', $event)"
      @delete="emit('delete', $event)"
    />
  </div>
</template>
