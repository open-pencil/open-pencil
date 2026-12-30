<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import { computed, shallowRef } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { updateThemeChoice } from '@/app/settings/preferences/appearance'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { DEFAULT_THEME } from '@/app/settings/theme'
import { availableThemes, useAppTheme } from '@/app/shell/theme'
import { customThemes } from '@/app/shell/theme/custom'
import type { ThemeDefinition } from '@/app/shell/theme/define'
import { THEME_FILE_ACCEPT } from '@/app/shell/theme/files'
import { useThemeSettings } from '@/app/shell/theme/settings/use'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { useHeldContent } from '@/components/ui/overlay/held'

import ThemeEditor from './ThemeEditor.vue'
import ThemeSettings from './ThemeSettings.vue'

/**
 * Settings › Appearance › Theme, its editor, and what can go wrong with a theme file, shown beside
 * the themes until the next try with one.
 */
const messages = useMessages('settings')
const { theme: mode } = useAppTheme()
const themes = useThemeSettings(messages)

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
const editable = (theme: ThemeDefinition) => own.value.has(theme.id)

function reset(): void {
  mode.value = DEFAULT_THEME
  updateThemeChoice('light', defaults.light)
  updateThemeChoice('dark', defaults.dark)
}

const importDialog = useFileDialog({ accept: THEME_FILE_ACCEPT, multiple: false, reset: true })
importDialog.onChange((files) => {
  const file = files?.[0]
  if (file) void themes.importFile(file)
})
const failure = computed(() => {
  const kind = themes.failure.value
  if (kind === 'import') return messages.value.themeImportFailed
  if (kind === 'keep') return messages.value.themeImportKeepFailed
  if (kind === 'delete') return messages.value.themeDeleteFailed
  if (kind === 'export') return messages.value.themeExportFailed
  return null
})

const deleting = shallowRef<ThemeDefinition | null>(null)
/** The theme the confirmation names, kept while it animates closed. */
const deletingShown = useHeldContent(deleting)
const confirmingDelete = computed({
  get: () => deleting.value !== null,
  set: (open: boolean) => {
    if (!open) deleting.value = null
  }
})

function confirmDelete(): void {
  if (deleting.value) themes.remove(deleting.value)
}
</script>

<template>
  <ThemeSettings
    v-model:mode="mode"
    v-model:light="light"
    v-model:dark="dark"
    :themes="availableThemes"
    :editable="editable"
    :modified="modified"
    @reset="reset"
    @create="themes.create"
    @import="importDialog.open()"
    @edit="themes.edit"
    @duplicate="themes.duplicate"
    @export="themes.exportFile"
    @delete="deleting = $event"
  />
  <div v-if="failure" class="px-3 pb-3">
    <AppAlert tone="error" :heading="failure" data-test-id="settings-theme-failure" />
  </div>
  <ThemeEditor
    v-model:open="themes.editing.value"
    v-model:theme="themes.draft.value"
    :heading="themes.heading.value"
    :name-error="themes.nameError.value"
    :save-error="themes.saveFailed.value ? messages.themeSaveFailed : undefined"
    :export-error="themes.draftExportFailed.value ? messages.themeExportFailed : undefined"
    @save="themes.save"
    @blur-name="themes.blurName"
    @export-draft="themes.exportDraft"
  />
  <AppConfirmationDialog
    v-model:open="confirmingDelete"
    :heading="messages.themeDeleteHeading({ name: deletingShown?.name ?? '' })"
    :description="messages.themeDeleteDescription"
    :confirm-label="messages.themeDelete"
    tone="danger"
    @confirm="confirmDelete"
  />
</template>
