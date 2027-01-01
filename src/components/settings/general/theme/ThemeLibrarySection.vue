<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'
import { vTestId } from '@open-pencil/vue/testing'

import { resolvedAppTheme, themeFor } from '@/app/shell/theme'
import { customThemes } from '@/app/shell/theme/custom'
import type { ThemeDefinition } from '@/app/shell/theme/define'
import { THEME_FILE_ACCEPT } from '@/app/shell/theme/files'
import { useThemeSettings } from '@/app/shell/theme/settings/use'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import { useHeldContent } from '@/components/ui/overlay/held'

import ThemeSwatch from './ThemeSwatch.vue'

/**
 * Settings › Your themes: the themes a person made or imported, each opening the editor, a menu
 * that starts another, and what went wrong with a theme file, until the next try with one.
 */
const messages = useMessages('settings')
const menuMessages = useMessages('menu')
const themes = useThemeSettings(messages)
/**
 * The editor, its component specimens with it, loads the first time a theme is opened, since most
 * people never make one; it stays mounted after, so closing it animates.
 */
const ThemeEditor = defineAsyncComponent(() => import('./ThemeEditor.vue'))
const editorUsed = ref(false)
watch(themes.editing, (open) => {
  if (open) editorUsed.value = true
})
const menu = useMenuUI(undefined, { justify: 'start' })

/** The theme in effect, which a new theme can start from. */
const current = computed(() => themeFor(resolvedAppTheme.value))
const own = computed(() => new Set(customThemes.value.map((theme) => theme.id)))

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
  if (!deleting.value) return
  themes.remove(deleting.value)
  themes.editing.value = false
}

function appearanceLabel(theme: ThemeDefinition): string {
  return theme.appearance === 'light' ? menuMessages.value.themeLight : menuMessages.value.themeDark
}
</script>

<template>
  <SettingsSection data-test-id="settings-theme-library">
    <template #title>{{ messages.themeOwnGroup }}</template>
    <template #description>{{ messages.themeLibraryDescription }}</template>
    <template #actions>
      <AppDropdownMenuRoot>
        <DropdownMenuTrigger as-child>
          <AppButton variant="outline" data-test-id="settings-theme-new">
            <template #leading><icon-lucide-plus /></template>
            {{ messages.themeNew }}
            <template #trailing><icon-lucide-chevron-down /></template>
          </AppButton>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="end" :side-offset="4" :class="menu.content">
            <MenuScrollArea>
              <DropdownMenuItem :class="menu.item" @select="themes.create(resolvedAppTheme)">
                <icon-lucide-palette :class="menu.icon" />
                {{ messages.themeNew }}
              </DropdownMenuItem>
              <DropdownMenuItem :class="menu.item" @select="themes.duplicate(current)">
                <icon-lucide-copy :class="menu.icon" />
                {{ messages.themeDuplicateNamed({ name: current.name }) }}
              </DropdownMenuItem>
              <DropdownMenuItem :class="menu.item" @select="importDialog.open()">
                <icon-lucide-upload :class="menu.icon" />
                {{ messages.themeImport }}
              </DropdownMenuItem>
            </MenuScrollArea>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </AppDropdownMenuRoot>
    </template>
    <div v-if="customThemes.length" class="flex flex-col gap-1.5">
      <AppActionRow
        v-for="theme in customThemes"
        :key="theme.id"
        v-test-id="`settings-theme-own-${theme.id}`"
        @click="themes.edit(theme)"
      >
        <template #leading><ThemeSwatch :definition="theme" /></template>
        {{ theme.name }}
        <template #description>{{ appearanceLabel(theme) }}</template>
        <template #trailing>
          <icon-lucide-chevron-right data-direction="reading" class="size-3.5" />
        </template>
      </AppActionRow>
    </div>
    <AppPlaceholder v-else size="compact" :fill="false" :label="messages.themeLibraryEmpty" />
    <AppAlert
      v-if="failure"
      tone="error"
      :heading="failure"
      data-test-id="settings-theme-failure"
    />
  </SettingsSection>
  <ThemeEditor
    v-if="editorUsed"
    v-model:open="themes.editing.value"
    v-model:theme="themes.draft.value"
    :heading="themes.heading.value"
    :deletable="own.has(themes.draft.value.id)"
    :name-error="themes.nameError.value"
    :save-error="themes.saveFailed.value ? messages.themeSaveFailed : undefined"
    :export-error="themes.draftExportFailed.value ? messages.themeExportFailed : undefined"
    @save="themes.save"
    @blur-name="themes.blurName"
    @export-draft="themes.exportDraft"
    @delete="deleting = themes.draft.value"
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
