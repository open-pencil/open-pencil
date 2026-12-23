import { afterEach, describe, expect, test } from 'bun:test'

import {
  deleteCustomTheme,
  saveCustomTheme,
  updateThemeChoice
} from '@/app/settings/preferences/appearance'
import {
  appPreferences,
  DEFAULT_APP_PREFERENCES,
  parseAppPreferences,
  updateFileAutosave,
  updateRecoveryEnabled
} from '@/app/settings/preferences/store'

describe('parseAppPreferences', () => {
  test('defaults old and invalid interface sizes without discarding other appearance choices', () => {
    for (const interfaceScale of [undefined, null, '125', 0, 90, 120, 200, Number.NaN]) {
      const preferences = parseAppPreferences({ appearance: { interfaceScale, animations: 'off' } })
      expect(preferences.appearance.interfaceScale).toBe(100)
      expect(preferences.appearance.animations).toBe('off')
    }
    for (const interfaceScale of [100, 110, 125, 150] as const) {
      expect(
        parseAppPreferences({ appearance: { interfaceScale } }).appearance.interfaceScale
      ).toBe(interfaceScale)
    }
  })

  test('starts from the defaults when nothing usable is stored', () => {
    for (const stored of [undefined, null, 'preferences', [], {}]) {
      expect(parseAppPreferences(stored)).toEqual(DEFAULT_APP_PREFERENCES)
    }
  })

  test('keeps a valid recent files limit and defaults missing or invalid limits to ten', () => {
    expect(parseAppPreferences({}).files.recentLimit).toBe(10)
    expect(parseAppPreferences({ files: { recentLimit: 25 } }).files.recentLimit).toBe(25)
    for (const recentLimit of [undefined, null, '25', 0, -1, 2.5, 1001, Infinity, Number.NaN]) {
      expect(parseAppPreferences({ files: { recentLimit } }).files.recentLimit).toBe(10)
    }
  })

  test('leaves files unsaved automatically until a document turns autosave on', () => {
    expect(parseAppPreferences({}).files.autosave).toBe(false)
    expect(parseAppPreferences({ files: { autosave: true } }).files.autosave).toBe(true)
    expect(parseAppPreferences({ files: { autosave: 'yes' } }).files.autosave).toBe(false)
  })

  test('pings by default and treats an unreadable usage stats answer as never asked', () => {
    expect(DEFAULT_APP_PREFERENCES.sharing).toEqual({ dailyPing: true, usageStats: 'unset' })
    expect(
      parseAppPreferences({ sharing: { dailyPing: false, usageStats: 'maybe' } }).sharing
    ).toEqual({
      dailyPing: false,
      usageStats: 'unset'
    })
  })

  test('keeps valid choices and defaults only the fields that are not', () => {
    const preferences = parseAppPreferences({
      appearance: { animations: 'off' },
      chat: { reasoningDisplay: 'sometimes', changePreviewSize: 'large', maxAgentSteps: 'many' },
      editing: { snapping: { geometry: false, objects: 'yes' } }
    })
    expect(preferences.appearance.animations).toBe('off')
    expect(preferences.chat).toEqual({
      ...DEFAULT_APP_PREFERENCES.chat,
      changePreviewSize: 'large'
    })
    expect(preferences.editing.snapping).toEqual({
      ...DEFAULT_APP_PREFERENCES.editing.snapping,
      geometry: false
    })
  })

  test('keeps each disabled design check rule once and drops what is not a rule name', () => {
    const { designCheck } = parseAppPreferences({
      designCheck: { preset: 'strict', disabledRules: ['contrast', 7, 'contrast', 'spacing'] }
    })
    expect(designCheck).toEqual({
      showOnCanvas: false,
      preset: 'strict',
      disabledRules: ['contrast', 'spacing']
    })
  })

  test('keeps a stored canvas marker choice and leaves markers off when none is stored', () => {
    expect(DEFAULT_APP_PREFERENCES.designCheck.showOnCanvas).toBe(false)
    expect(parseAppPreferences({}).designCheck.showOnCanvas).toBe(false)
    expect(
      parseAppPreferences({ designCheck: { showOnCanvas: true } }).designCheck.showOnCanvas
    ).toBe(true)
    expect(
      parseAppPreferences({ designCheck: { showOnCanvas: false, preset: 'strict' } }).designCheck
    ).toEqual({ showOnCanvas: false, preset: 'strict', disabledRules: [] })
  })

  test("keeps the theme's, a preset, or a custom accent and falls back to the theme's", () => {
    const accent = (value: unknown) =>
      parseAppPreferences({ appearance: { accent: value } }).appearance.accent
    expect(accent(undefined)).toEqual({ kind: 'theme' })
    expect(accent({ kind: 'preset', preset: 'green' })).toEqual({ kind: 'preset', preset: 'green' })
    expect(accent({ kind: 'custom', color: '#ff6600' })).toEqual({
      kind: 'custom',
      color: '#FF6600'
    })
    for (const invalid of [
      { kind: 'preset', preset: 'teal' },
      { kind: 'custom', color: 'orange' },
      { kind: 'custom', color: '#f60' },
      '#ff6600'
    ]) {
      expect(accent(invalid)).toEqual(DEFAULT_APP_PREFERENCES.appearance.accent)
    }
    const preferences = parseAppPreferences({ appearance: { animations: 'off', accent: 'teal' } })
    expect(preferences.appearance.animations).toBe('off')
  })

  test("keeps each of the person's themes that reads and drops the rest alone", () => {
    const good = { id: 'custom-a', name: 'Sea', appearance: 'dark', colors: { accent: '#0D9488' } }
    const { customThemes, themes } = parseAppPreferences({
      appearance: {
        themes: { light: 'paper', dark: 7 },
        customThemes: [
          good,
          { ...good, id: 'custom-b', colors: { background: 'red' } },
          { ...good, id: 'custom-c', appearance: 'sepia' },
          'theme'
        ]
      }
    }).appearance
    expect(customThemes).toEqual([{ ...good, appearance: 'dark', colors: { accent: '#0d9488' } }])
    expect(themes).toEqual({ light: 'paper', dark: 'dark' })
    expect(
      parseAppPreferences({ appearance: { customThemes: {} } }).appearance.customThemes
    ).toEqual([])
  })

  test('remembers that guided AI setup was finished or skipped', () => {
    expect(parseAppPreferences({ onboarding: { aiSetup: 'done' } }).onboarding.aiSetup).toBe('done')
    expect(parseAppPreferences({ onboarding: { aiSetup: 'later' } }).onboarding.aiSetup).toBe(
      'pending'
    )
  })

  test('keeps a listed zoom speed and defaults any other value to 1', () => {
    expect(parseAppPreferences({ navigation: { zoomSpeed: 0.25 } }).navigation.zoomSpeed).toBe(0.25)
    for (const zoomSpeed of [undefined, '0.5', 0, 0.3, 5, Number.NaN]) {
      expect(parseAppPreferences({ navigation: { zoomSpeed } }).navigation.zoomSpeed).toBe(1)
    }
  })

  test('follows the installed build’s update channel unless one was chosen', () => {
    expect(parseAppPreferences({ updates: { channel: 'nightly' } }).updates.channel).toBe('nightly')
    expect(parseAppPreferences({ updates: { channel: 'stable' } }).updates.channel).toBe('stable')
    for (const channel of [undefined, 'beta', 1]) {
      expect(parseAppPreferences({ updates: { channel } }).updates.channel).toBe('build')
    }
  })

  test('checks for updates on startup unless that switch is stored off', () => {
    expect(DEFAULT_APP_PREFERENCES.updates).toEqual({ checkOnStartup: true, channel: 'build' })
    expect(parseAppPreferences({}).updates.checkOnStartup).toBe(true)
    const storedOff = parseAppPreferences({
      updates: { checkOnStartup: false },
      recovery: { enabled: false }
    })
    expect(storedOff.updates.checkOnStartup).toBe(false)
    expect(storedOff.recovery.enabled).toBe(false)
    for (const checkOnStartup of [undefined, null, 'false', 0, 1]) {
      expect(parseAppPreferences({ updates: { checkOnStartup } }).updates.checkOnStartup).toBe(true)
    }
  })

  test('keeps comment view choices and drops an unknown sort order', () => {
    const { comments } = parseAppPreferences({
      comments: { showOnCanvas: false, showResolved: true, sort: 'loudest' }
    })
    expect(comments).toEqual({
      ...DEFAULT_APP_PREFERENCES.comments,
      showOnCanvas: false,
      showResolved: true
    })
  })

  test('keeps the toolbar edge and alignment, defaulting each to the bottom center', () => {
    expect(
      parseAppPreferences({ toolbarDock: { side: 'left', align: 'start' } }).toolbarDock
    ).toEqual({ side: 'left', align: 'start' })
    expect(
      parseAppPreferences({ toolbarDock: { side: 'top', align: 'middle' } }).toolbarDock
    ).toEqual({ side: 'top', align: 'center' })
    expect(parseAppPreferences({ toolbarDock: 'left' }).toolbarDock).toEqual({
      side: 'bottom',
      align: 'center'
    })
  })
})

describe('updating stored preferences', () => {
  afterEach(() => {
    appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  })

  test("adds or replaces one's own theme, and deleting it hands its appearance back", () => {
    const sea = { id: 'custom-sea', name: 'Sea', appearance: 'dark' } as const
    saveCustomTheme(sea)
    updateThemeChoice('dark', sea.id)
    saveCustomTheme({ ...sea, name: 'Deep sea' })
    expect(appPreferences.value.appearance.customThemes).toEqual([{ ...sea, name: 'Deep sea' }])
    expect(appPreferences.value.appearance.themes).toEqual({ light: 'light', dark: sea.id })
    deleteCustomTheme(sea.id)
    expect(appPreferences.value.appearance.customThemes).toEqual([])
    expect(appPreferences.value.appearance.themes).toEqual({ light: 'light', dark: 'dark' })
  })

  test("a theme moved to the other appearance stops being the old one's choice", () => {
    const sea = { id: 'custom-sea', name: 'Sea', appearance: 'dark' } as const
    saveCustomTheme(sea)
    updateThemeChoice('dark', sea.id)
    saveCustomTheme({ ...sea, appearance: 'light' })
    expect(appPreferences.value.appearance.themes).toEqual({ light: 'light', dark: 'dark' })
  })

  test('turns recovery copies and file autosave on and off', () => {
    updateRecoveryEnabled(false)
    updateFileAutosave(true)
    expect(appPreferences.value.recovery.enabled).toBe(false)
    expect(appPreferences.value.files).toEqual({ ...DEFAULT_APP_PREFERENCES.files, autosave: true })
  })
})
