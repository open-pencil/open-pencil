<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, ref, watch } from 'vue'

import { settingsTheme, type ThemeAppearance } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'
import { vTestId } from '@open-pencil/vue/testing'

import type { AppTheme } from '@/app/settings/theme'
import { BUILT_IN_THEMES, type ThemeDefinition } from '@/app/shell/theme/define'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { settingsSelectUI } from '@/theme/settings/controls'

import ThemeSwatch from './ThemeSwatch.vue'
import ThemeWindow from './ThemeWindow.vue'

/**
 * Settings › Appearance › Theme: light, dark, or the system's, the theme each appearance uses,
 * both of them while following the system, and the last one chosen at work in a small window.
 */
const {
  themes,
  own,
  appearance,
  modified = false
} = defineProps<{
  /** Every theme to choose from: those that come with the app, then the person's own. */
  themes: readonly ThemeDefinition[]
  /** Which of them the person made. */
  own: ReadonlySet<string>
  /** The appearance in effect, which the preview shows until another theme is chosen. */
  appearance: ThemeAppearance
  modified?: boolean
}>()
const mode = defineModel<AppTheme>('mode', { required: true })
const light = defineModel<string>('light', { required: true })
const dark = defineModel<string>('dark', { required: true })
const emit = defineEmits<{ reset: [] }>()

const menu = useMessages('menu')
const messages = useMessages('settings')
const settings = tv(settingsTheme)()

const modes = computed(() => [
  { value: 'auto' as const, label: menu.value.themeAuto },
  { value: 'light' as const, label: menu.value.themeLight },
  { value: 'dark' as const, label: menu.value.themeDark }
])

/** The appearance whose theme the preview shows: the one in effect, or the one chosen last. */
const previewed = ref<ThemeAppearance>(appearance)
watch(
  () => appearance,
  (value) => (previewed.value = value)
)

const choices = { light, dark }
/** The appearances whose theme can be picked: both while following the system. */
const rows = computed(() =>
  (['light', 'dark'] as const)
    .filter((kind) => mode.value === 'auto' || mode.value === kind)
    .map((kind) => {
      const candidates = themes.filter((theme) => theme.appearance === kind)
      return {
        appearance: kind,
        label: kind === 'light' ? messages.value.themeLightRow : messages.value.themeDarkRow,
        groups: [
          {
            label: messages.value.themeIncluded,
            options: candidates
              .filter((theme) => !own.has(theme.id))
              .map((theme) => ({ value: theme.id, label: theme.name }))
          },
          {
            label: messages.value.themeOwnGroup,
            options: candidates
              .filter((theme) => own.has(theme.id))
              .map((theme) => ({ value: theme.id, label: theme.name }))
          }
        ].filter((group) => group.options.length > 0)
      }
    })
)

function themeById(kind: ThemeAppearance, id: string): ThemeDefinition {
  return (
    themes.find((theme) => theme.id === id && theme.appearance === kind) ?? BUILT_IN_THEMES[kind]
  )
}

function choose(kind: ThemeAppearance, id: string): void {
  choices[kind].value = id
  previewed.value = kind
}

const preview = computed(() => themeById(previewed.value, choices[previewed.value].value))
</script>

<template>
  <SettingsRow :label="menu.theme" :modified="modified" @reset="emit('reset')">
    <SegmentedControl v-model="mode" :options="modes" :label="menu.theme" />
  </SettingsRow>
  <SettingsRow v-for="row in rows" :key="row.appearance" as="label" :label="row.label">
    <AppSelect
      :model-value="choices[row.appearance].value"
      :label="row.label"
      :groups="row.groups"
      :ui="settingsSelectUI"
      v-test-id="`settings-theme-${row.appearance}`"
      @update:model-value="choose(row.appearance, String($event))"
    >
      <template #leading>
        <ThemeSwatch
          :definition="themeById(row.appearance, choices[row.appearance].value)"
          class="me-1.5"
        />
      </template>
      <template #option="{ option }">
        <span class="flex items-center gap-2">
          <ThemeSwatch :definition="themeById(row.appearance, String(option.value))" />
          {{ option.label }}
        </span>
      </template>
    </AppSelect>
  </SettingsRow>
  <div :class="settings.row({ class: 'flex-col items-stretch gap-2' })" data-slot="settings-row">
    <span :class="settings.rowLabel()">{{ messages.themePreview }}: {{ preview.name }}</span>
    <ThemeWindow :definition="preview" data-test-id="settings-theme-preview" />
  </div>
</template>
