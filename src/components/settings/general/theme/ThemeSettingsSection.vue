<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import { computed, ref, shallowRef } from 'vue'

import type { ThemeAppearance } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import {
  deleteCustomTheme,
  saveCustomTheme,
  updateThemeChoice
} from '@/app/settings/preferences/appearance'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { DEFAULT_THEME } from '@/app/settings/theme'
import { availableThemes, useAppTheme } from '@/app/shell/theme'
import type { ThemeDefinition } from '@/app/shell/theme/define'
import {
  exportThemeFile,
  newThemeId,
  parseThemeFile,
  THEME_FILE_ACCEPT
} from '@/app/shell/theme/files'
import { toast } from '@/app/shell/ui'
import { AppConfirmationDialog } from '@/components/ui/dialog'

import ThemeEditor from './ThemeEditor.vue'
import ThemeSettings from './ThemeSettings.vue'

/**
 * Settings › Appearance › Theme with what it changes: the appearance, the theme each one uses,
 * and the person's own themes, which it edits, imports, exports, and deletes.
 */
const messages = useMessages('settings')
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
const own = computed(
  () => new Set(appPreferences.value.appearance.customThemes.map((theme) => theme.id))
)
const editable = (theme: ThemeDefinition) => own.value.has(theme.id)

function reset(): void {
  mode.value = DEFAULT_THEME
  updateThemeChoice('light', defaults.light)
  updateThemeChoice('dark', defaults.dark)
}

const editing = ref(false)
const draft = shallowRef<ThemeDefinition>({ id: '', name: '', appearance: 'dark' })
const heading = ref('')

function openEditor(theme: ThemeDefinition, title: string): void {
  draft.value = structuredClone(theme)
  heading.value = title
  editing.value = true
}

function create(appearance: ThemeAppearance): void {
  openEditor(
    { id: newThemeId(), name: messages.value.themeNew, appearance },
    messages.value.themeNew
  )
}

function duplicate(theme: ThemeDefinition): void {
  openEditor(
    {
      ...structuredClone(theme),
      id: newThemeId(),
      name: messages.value.themeCopyName({ name: theme.name })
    },
    messages.value.themeNew
  )
}

/** Keeps the theme and uses it for its appearance. */
function use(theme: ThemeDefinition): void {
  saveCustomTheme(theme)
  updateThemeChoice(theme.appearance, theme.id)
}

function save(theme: ThemeDefinition): void {
  use({ ...theme, name: theme.name.trim() })
  editing.value = false
}

const importDialog = useFileDialog({ accept: THEME_FILE_ACCEPT, multiple: false, reset: true })
importDialog.onChange(async (files) => {
  const file = files?.[0]
  if (!file) return
  const theme = parseThemeFile(await file.text())
  if (theme) use(theme)
  else toast.error(messages.value.themeImportFailed)
})

async function exportTheme(theme: ThemeDefinition): Promise<void> {
  try {
    await exportThemeFile(theme)
  } catch {
    toast.error(messages.value.themeExportFailed)
  }
}

const deleting = shallowRef<ThemeDefinition | null>(null)
const confirmingDelete = computed({
  get: () => deleting.value !== null,
  set: (open: boolean) => {
    if (!open) deleting.value = null
  }
})

function confirmDelete(): void {
  if (deleting.value) deleteCustomTheme(deleting.value.id)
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
    @create="create"
    @import="importDialog.open()"
    @edit="openEditor($event, messages.themeEditorTitle)"
    @duplicate="duplicate"
    @export="exportTheme"
    @delete="deleting = $event"
  />
  <ThemeEditor v-model:open="editing" v-model:theme="draft" :heading="heading" @save="save" />
  <AppConfirmationDialog
    v-model:open="confirmingDelete"
    :heading="messages.themeDeleteHeading({ name: deleting?.name ?? '' })"
    :description="messages.themeDeleteDescription"
    :confirm-label="messages.themeDelete"
    tone="danger"
    @confirm="confirmDelete"
  />
</template>
