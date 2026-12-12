import { describe, expect, test } from 'bun:test'

import { DEFAULT_WEB_FONT_PROVIDER_SETTINGS } from '@open-pencil/core/text'

import { useFontSettings, type FontSettingsActions } from '@/app/settings/fonts/use'

function actions(overrides: Partial<FontSettingsActions> = {}): FontSettingsActions {
  let accessState: ReturnType<FontSettingsActions['localFontAccessState']> = 'prompt'
  return {
    async clearDownloadedFontCache() {
      return undefined
    },
    async downloadedFontCacheSummary() {
      return { count: 2, byteLength: 1_572_864, updatedAt: 1_700_000_000_000 }
    },
    async downloadedFontsKept() {
      return false
    },
    async keepDownloadedFonts() {
      return true
    },
    localFontAccessState() {
      return accessState
    },
    async predownloadFallbackFonts() {
      return undefined
    },
    async requestLocalFontAccess() {
      accessState = 'granted'
      return ['Inter']
    },
    onlineFontsEnabled: { value: true },
    fontProviderSettings: { value: { ...DEFAULT_WEB_FONT_PROVIDER_SETTINGS } },
    ...overrides
  }
}

describe('useFontSettings', () => {
  test('loads cache summary and formats labels', async () => {
    const settings = useFontSettings(actions())

    await settings.refreshSummary()

    expect(settings.cacheCount.value).toBe(2)
    expect(settings.accessStateLabel.value).toBe('Not requested')
    expect(settings.canRequestLocalFonts.value).toBe(true)
    expect(settings.cacheSize.value).toBe('1.5 MB')
    expect(settings.cacheUpdatedLabel.value).not.toBe('Never')
    expect(settings.busyAction.value).toBeNull()
  })

  test('requests local font access and updates status', async () => {
    const settings = useFontSettings(actions())

    await settings.requestAccess()

    expect(settings.accessState.value).toBe('granted')
    expect(settings.accessStateLabel.value).toBe('Enabled')
    expect(settings.canRequestLocalFonts.value).toBe(false)
    expect(settings.status.value).toBe('Local font access enabled.')
    expect(settings.busyAction.value).toBeNull()
  })

  test('downloads fallbacks then refreshes cache summary', async () => {
    const calls: string[] = []
    const settings = useFontSettings(
      actions({
        async predownloadFallbackFonts() {
          calls.push('download')
        },
        async downloadedFontCacheSummary() {
          calls.push('summary')
          return { count: 3, byteLength: 3_145_728, updatedAt: null }
        }
      })
    )

    await settings.downloadFallbacks()

    expect(calls).toEqual(['download', 'summary'])
    expect(settings.cacheCount.value).toBe(3)
    expect(settings.cacheSize.value).toBe('3.0 MB')
    expect(settings.status.value).toBe('Fallback fonts downloaded.')
  })

  test('clears cache then refreshes cache summary', async () => {
    const calls: string[] = []
    const settings = useFontSettings(
      actions({
        async clearDownloadedFontCache() {
          calls.push('clear')
        },
        async downloadedFontCacheSummary() {
          calls.push('summary')
          return { count: 0, byteLength: 0, updatedAt: null }
        }
      })
    )

    await settings.clearCache()

    expect(calls).toEqual(['clear', 'summary'])
    expect(settings.cacheCount.value).toBe(0)
    expect(settings.cacheSize.value).toBe('0 MB')
    expect(settings.status.value).toBe('Downloaded font cache cleared.')
  })

  test('reports action failures without leaving busy state stuck', async () => {
    const settings = useFontSettings(
      actions({
        async requestLocalFontAccess() {
          throw new Error('denied')
        }
      })
    )

    await settings.requestAccess()

    expect(settings.status.value).toBe('Local font access was not granted.')
    expect(settings.busyAction.value).toBeNull()
  })

  test('asks the browser to keep downloaded fonts only when told to', async () => {
    let asked = 0
    const settings = useFontSettings(
      actions({
        async keepDownloadedFonts() {
          asked++
          return true
        }
      })
    )

    await settings.refreshSummary()
    expect(settings.fontsKept.value).toBe(false)
    expect(asked).toBe(0)

    await settings.keepFonts()
    expect(asked).toBe(1)
    expect(settings.fontsKept.value).toBe(true)
    expect(settings.busyAction.value).toBeNull()
  })

  test('says so when the browser will not keep downloaded fonts', async () => {
    const settings = useFontSettings(
      actions({
        async keepDownloadedFonts() {
          return false
        }
      })
    )

    await settings.keepFonts()

    expect(settings.fontsKept.value).toBe(false)
    expect(settings.status.value).not.toBe('')
    expect(settings.busyAction.value).toBeNull()
  })

  test('hides the choice where the browser cannot be asked', async () => {
    const settings = useFontSettings(
      actions({
        async downloadedFontsKept() {
          return null
        }
      })
    )

    await settings.refreshSummary()

    expect(settings.fontsKept.value).toBeNull()
  })
})
