import { afterEach, describe, expect, test } from 'bun:test'

import { createApp, effectScope, ref } from 'vue'

import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { availableThemes } from '@/app/shell/theme'
import { customThemes } from '@/app/theme/custom'
import type { ThemeDefinition } from '@/app/theme/define'
import { THEME_NAME_MAX_LENGTH } from '@/app/theme/schema'
import { saveCustomTheme } from '@/app/theme/settings/themes'
import { useThemeSettings } from '@/app/theme/settings/use'

const MESSAGES = ref({
  requiredField: 'Required',
  invalidURL: 'Invalid',
  themeNew: 'New theme',
  themeEditorTitle: 'Edit theme',
  themeCopyName: ({ name }: { name: string }) => `${name} copy`
})

/** The workflow, set up where a settings component would set it up. */
function workflow() {
  const app = createApp({ render: () => null })
  const themes = app.runWithContext(() => effectScope().run(() => useThemeSettings(MESSAGES)))
  if (!themes) throw new Error('The workflow was not set up')
  return themes
}

const SEA: ThemeDefinition = {
  id: 'custom-sea',
  name: 'Sea',
  appearance: 'dark',
  colors: { accent: '#0d9488' }
}

describe('theme settings', () => {
  afterEach(() => {
    appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
    customThemes.value = []
  })

  test('a saved theme opens for editing and duplicating, though settings hand it out reactive', async () => {
    saveCustomTheme(SEA)
    const themes = workflow()
    const saved = availableThemes.value.find((theme) => theme.id === SEA.id)
    if (!saved) throw new Error('The theme was not saved')
    themes.edit(saved)
    expect(themes.draft.value).toEqual(SEA)
    themes.duplicate(saved)
    expect(themes.draft.value.name).toBe('Sea copy')
    expect(themes.draft.value.id).not.toBe(SEA.id)
  })

  test('a theme saves only under a name settings will read back', async () => {
    const themes = workflow()
    themes.create('light')
    themes.draft.value = { ...themes.draft.value, name: '   ' }
    await themes.save()
    expect(customThemes.value).toEqual([])
    expect(themes.nameError.value).toBe('Required')

    themes.draft.value = { ...themes.draft.value, name: 'x'.repeat(THEME_NAME_MAX_LENGTH + 1) }
    await themes.save()
    expect(customThemes.value).toEqual([])

    themes.draft.value = { ...themes.draft.value, name: '  Dusk  ' }
    await themes.save()
    expect(customThemes.value.map((theme) => theme.name)).toEqual(['Dusk'])
    expect(appPreferences.value.appearance.themes.light).toBe(themes.draft.value.id)
    expect(themes.editing.value).toBe(false)
  })

  test('a draft is exported only under a name, and a failed export stays with the editor', async () => {
    const themes = workflow()
    themes.create('dark')
    themes.draft.value = { ...themes.draft.value, name: '' }
    await themes.exportDraft()
    expect(themes.nameError.value).toBe('Required')
    expect(themes.draftExportFailed.value).toBe(false)

    // No file can be saved here, so the export fails, and the failure is the editor's own.
    themes.draft.value = { ...themes.draft.value, name: 'Night' }
    await themes.exportDraft()
    expect(themes.draftExportFailed.value).toBe(true)
    expect(themes.failure.value).toBeNull()
  })

  test('an export that fails after its editor closed does not report to the next one', async () => {
    const themes = workflow()
    themes.create('dark')
    themes.draft.value = { ...themes.draft.value, name: 'Night' }
    const pending = themes.exportDraft()
    themes.editing.value = false
    themes.create('light')
    await pending
    expect(themes.draftExportFailed.value).toBe(false)
  })

  test('a file that cannot be read is an import failure too', async () => {
    const themes = workflow()
    const unreadable = new File([''], 'theme.json')
    Object.defineProperty(unreadable, 'text', { value: () => Promise.reject(new Error('gone')) })
    await themes.importFile(unreadable)
    expect(themes.failure.value).toBe('import')
  })

  test('a file without a theme is kept as a failure until the next file reads', async () => {
    const themes = workflow()
    await themes.importFile(new File(['not a theme'], 'theme.json'))
    expect(themes.failure.value).toBe('import')
    const file = JSON.stringify({
      type: 'open-pencil-theme',
      version: 1,
      theme: { name: 'Sea', appearance: 'dark' }
    })
    await themes.importFile(new File([file], 'sea.json'))
    expect(themes.failure.value).toBeNull()
    expect(customThemes.value.map((theme) => theme.name)).toEqual(['Sea'])
  })
})
