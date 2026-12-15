import { computed, ref } from 'vue'

import type {
  FontFamilyOption,
  LocalFontAccessState,
  WebFontProviderId
} from '@open-pencil/core/text'
import { useMessages } from '@open-pencil/vue/i18n'

import {
  clearDownloadedFontCache,
  downloadedFontCacheSummary,
  fontProviderSettings,
  localFontAccessState,
  onlineFontsEnabled,
  predownloadFallbackFonts,
  requestLocalFontAccess,
  type FontProviderSettings
} from '@/app/editor/fonts'
import {
  downloadedFontsKept,
  keepDownloadedFonts,
  type DownloadedFontCacheSummary
} from '@/app/editor/fonts/cache'
import { useDateFormat } from '@/app/i18n/date'

type FontCacheSummary = DownloadedFontCacheSummary

export interface FontSettingsActions {
  clearDownloadedFontCache: () => Promise<void>
  downloadedFontCacheSummary: () => Promise<FontCacheSummary>
  /** Whether the browser keeps downloaded fonts; null where it cannot be asked. */
  downloadedFontsKept: () => Promise<boolean | null>
  keepDownloadedFonts: () => Promise<boolean>
  localFontAccessState: () => LocalFontAccessState
  predownloadFallbackFonts: () => Promise<unknown>
  requestLocalFontAccess: () => Promise<string[] | FontFamilyOption[]>
  onlineFontsEnabled: { value: boolean }
  fontProviderSettings: { value: FontProviderSettings }
}

export type FontSettingsBusyAction = 'access' | 'download' | 'clear' | 'refresh' | 'keep'

const defaultActions: FontSettingsActions = {
  clearDownloadedFontCache,
  downloadedFontCacheSummary,
  downloadedFontsKept,
  keepDownloadedFonts,
  localFontAccessState,
  predownloadFallbackFonts,
  requestLocalFontAccess,
  onlineFontsEnabled,
  fontProviderSettings
}

export function useFontSettings(actions: FontSettingsActions = defaultActions) {
  const common = useMessages('common')
  const fonts = useMessages('fonts')
  const dates = useDateFormat()
  const cacheCount = ref(0)
  const cacheByteLength = ref(0)
  const cacheUpdatedAt = ref<number | null>(null)
  const fontsKept = ref<boolean | null>(null)
  const accessState = ref(actions.localFontAccessState())
  const busyAction = ref<FontSettingsBusyAction | null>(null)
  const status = ref('')
  const onlineFontsEnabled = actions.onlineFontsEnabled
  const fontProviderSettings = actions.fontProviderSettings

  const accessStateLabel = computed(() => {
    if (accessState.value === 'granted') return common.value.enabled
    if (accessState.value === 'denied') return common.value.denied
    if (accessState.value === 'unsupported') return common.value.unavailable
    return common.value.notRequested
  })

  const cacheSize = computed(() => {
    if (cacheByteLength.value === 0) return '0 MB'
    return `${(cacheByteLength.value / 1024 / 1024).toFixed(1)} MB`
  })

  const cacheUpdatedLabel = computed(() => {
    if (cacheUpdatedAt.value === null) return common.value.never
    return dates.format(cacheUpdatedAt.value, 'date')
  })

  const canRequestLocalFonts = computed(
    () => accessState.value === 'prompt' || accessState.value === 'denied'
  )

  async function refreshSummary() {
    busyAction.value = busyAction.value ?? 'refresh'
    try {
      const summary = await actions.downloadedFontCacheSummary()
      cacheCount.value = summary.count
      cacheByteLength.value = summary.byteLength
      cacheUpdatedAt.value = summary.updatedAt
      fontsKept.value = await actions.downloadedFontsKept()
      accessState.value = actions.localFontAccessState()
    } finally {
      if (busyAction.value === 'refresh') busyAction.value = null
    }
  }

  async function requestAccess() {
    busyAction.value = 'access'
    status.value = ''
    try {
      await actions.requestLocalFontAccess()
      accessState.value = actions.localFontAccessState()
      status.value = fonts.value.localFontAccessEnabled
    } catch {
      accessState.value = actions.localFontAccessState()
      status.value = fonts.value.localFontAccessNotGranted
    } finally {
      busyAction.value = null
    }
  }

  function setOnlineFontsEnabled(enabled: boolean) {
    onlineFontsEnabled.value = enabled
    status.value = enabled
      ? fonts.value.onlineFontProvidersEnabled
      : fonts.value.onlineFontProvidersDisabled
  }

  function setFontProviderEnabled(provider: WebFontProviderId, enabled: boolean) {
    fontProviderSettings.value = { ...fontProviderSettings.value, [provider]: enabled }
    status.value = enabled
      ? fonts.value.providerEnabled({ provider })
      : fonts.value.providerDisabled({ provider })
  }

  async function downloadFallbacks() {
    busyAction.value = 'download'
    status.value = ''
    try {
      await actions.predownloadFallbackFonts()
      await refreshSummary()
      status.value = fonts.value.fallbackDownloaded
    } catch {
      status.value = fonts.value.fallbackDownloadFailed
    } finally {
      busyAction.value = null
    }
  }

  /** Asks the browser to keep downloaded fonts; only the user's own click asks, as Firefox prompts. */
  async function keepFonts() {
    busyAction.value = 'keep'
    status.value = ''
    try {
      fontsKept.value = await actions.keepDownloadedFonts()
      if (!fontsKept.value) status.value = fonts.value.downloadedFontsKeepRefused
    } catch {
      status.value = fonts.value.downloadedFontsKeepRefused
    } finally {
      busyAction.value = null
    }
  }

  async function clearCache() {
    busyAction.value = 'clear'
    status.value = ''
    try {
      await actions.clearDownloadedFontCache()
      await refreshSummary()
      status.value = fonts.value.downloadedFontCacheCleared
    } catch {
      status.value = fonts.value.downloadedFontCacheClearFailed
    } finally {
      busyAction.value = null
    }
  }

  return {
    accessState,
    accessStateLabel,
    busyAction,
    canRequestLocalFonts,
    cacheCount,
    cacheSize,
    cacheUpdatedLabel,
    fontsKept,
    status,
    onlineFontsEnabled,
    fontProviderSettings,
    clearCache,
    downloadFallbacks,
    keepFonts,
    refreshSummary,
    requestAccess,
    setOnlineFontsEnabled,
    setFontProviderEnabled
  }
}
