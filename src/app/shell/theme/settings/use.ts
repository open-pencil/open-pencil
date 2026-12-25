import { computed, ref, shallowRef, toRaw, type Ref } from 'vue'

import type { ThemeAppearance } from '@open-pencil/theme'

import { updateThemeChoice } from '@/app/settings/preferences/appearance'
import type { SettingsValidationMessages } from '@/app/settings/validation/schema'

import { deleteCustomTheme, saveCustomTheme } from '../custom'
import type { ThemeDefinition } from '../define'
import { exportThemeFile, newThemeId, parseThemeFile } from '../files'
import { useThemeNameForm } from './form'

interface ThemeSettingsMessages extends SettingsValidationMessages {
  themeNew: string
  themeEditorTitle: string
  themeCopyName: (values: { name: string }) => string
}

/**
 * What last went wrong outside the editor, until the next try: a file without a theme, a theme
 * this device could not keep or let go, or an export that did not save.
 */
export type ThemeFailure = 'import' | 'keep' | 'delete' | 'export' | null

/**
 * Settings › Appearance › Theme as a workflow: the theme in the editor and its name's checks,
 * saving it as one's own and using it, and the files themes travel in.
 */
export function useThemeSettings(messages: Readonly<Ref<ThemeSettingsMessages>>) {
  const nameForm = useThemeNameForm(messages)
  const editing = ref(false)
  const heading = ref('')
  const base = shallowRef<ThemeDefinition>({ id: '', name: '', appearance: 'dark' })
  const failure = ref<ThemeFailure>(null)
  /** The editor's theme could not be kept on this device, so the editor stays open. */
  const saveFailed = ref(false)
  /** The editor's draft could not be exported, shown in the editor, which stays open for a retry. */
  const draftExportFailed = ref(false)
  /** Counts editor openings, so an export that finishes late reports only to the editor it began in. */
  let session = 0

  /** The theme being edited, its name as typed; the editor writes it back whole. */
  const draft = computed<ThemeDefinition>({
    get: () => ({ ...base.value, name: nameForm.name.value }),
    set: (theme) => {
      base.value = theme
      if (theme.name !== nameForm.name.value) nameForm.name.value = theme.name
    }
  })

  function openEditor(theme: ThemeDefinition, title: string): void {
    // Settings hand out reactive themes, which `structuredClone` refuses; unwrapped, their nested
    // objects are plain too.
    base.value = structuredClone(toRaw(theme))
    session++
    nameForm.reset(theme.name)
    saveFailed.value = false
    draftExportFailed.value = false
    heading.value = title
    editing.value = true
  }

  /** Keeps the theme as one's own and uses it for its appearance, if storage keeps it. */
  function use(theme: ThemeDefinition): boolean {
    if (!saveCustomTheme(theme)) return false
    updateThemeChoice(theme.appearance, theme.id)
    return true
  }

  return {
    editing,
    heading,
    draft,
    nameError: nameForm.error,
    blurName: nameForm.blur,
    failure,
    saveFailed,
    draftExportFailed,
    create: (appearance: ThemeAppearance) =>
      openEditor(
        { id: newThemeId(), name: messages.value.themeNew, appearance },
        messages.value.themeNew
      ),
    edit: (theme: ThemeDefinition) => openEditor(theme, messages.value.themeEditorTitle),
    duplicate: (theme: ThemeDefinition) =>
      openEditor(
        {
          ...toRaw(theme),
          id: newThemeId(),
          name: messages.value.themeCopyName({ name: theme.name })
        },
        messages.value.themeNew
      ),
    /** Saves the theme, or leaves the editor open with the name's error shown. */
    async save(): Promise<void> {
      // Checking the field first shows its error; a refused submit alone records none.
      await nameForm.blur()
      await nameForm.handleSubmit(({ name }) => {
        saveFailed.value = !use({ ...base.value, name })
        if (!saveFailed.value) editing.value = false
      })()
    },
    remove: (theme: ThemeDefinition) => {
      failure.value = deleteCustomTheme(theme.id) ? null : 'delete'
    },
    /** Reads a theme file and uses its theme, or keeps the failure for Settings to show. */
    async importFile(file: File): Promise<void> {
      let text: string
      try {
        text = await file.text()
      } catch {
        failure.value = 'import'
        return
      }
      const theme = parseThemeFile(text)
      if (!theme) failure.value = 'import'
      else failure.value = use(theme) ? null : 'keep'
    },
    /**
     * Saves the editor's draft to a file, as a way to keep it when this device cannot; its name is
     * checked first, since a file without one would not import.
     */
    async exportDraft(): Promise<void> {
      // Taken before anything waits, so a later opening is never mistaken for this one.
      const started = session
      // As in `save`: checking the field shows its error, and the submit runs only when it reads.
      await nameForm.blur()
      await nameForm.handleSubmit(async ({ name }) => {
        let failed = false
        try {
          await exportThemeFile({ ...toRaw(base.value), name })
        } catch {
          failed = true
        }
        // The person may have closed this editor and opened another while the file was written.
        if (started === session && editing.value) draftExportFailed.value = failed
      })()
    },
    async exportFile(theme: ThemeDefinition): Promise<void> {
      try {
        await exportThemeFile(toRaw(theme))
        failure.value = null
      } catch {
        failure.value = 'export'
      }
    }
  }
}
