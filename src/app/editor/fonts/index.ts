import { listen } from '@tauri-apps/api/event'
import { platform } from '@tauri-apps/plugin-os'
import { createEventHook, useEventListener, useLocalStorage } from '@vueuse/core'
import { watch } from 'vue'

import type { GenericFontFamily } from '@open-pencil/core/io/formats/html/layers'
import {
  DEFAULT_WEB_FONT_PROVIDER_SETTINGS,
  WEB_FONT_PROVIDER_IDS,
  fontManager,
  prepareGraphFonts,
  type FontFamilyOption,
  type HostFontFamily,
  type LocalFontAccessState,
  type WebFontProviderId
} from '@open-pencil/core/text'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { locale } from '@open-pencil/vue/i18n'

import { browserWebFontFetch } from '@/app/editor/fonts/browser-fetch'
import {
  clearDownloadedFontCache as clearTauriDownloadedFontCache,
  createTauriDownloadedFontCache,
  downloadedFontCacheSummary as tauriDownloadedFontCacheSummary
} from '@/app/editor/fonts/cache'
import {
  findSystemPostScriptFace,
  forgetSystemFaces,
  listSystemFonts,
  loadSystemFont,
  systemGenericFamily
} from '@/app/editor/fonts/system'
import { isTauri } from '@/app/tauri/env'
import { tauriFetch } from '@/app/tauri/http'
import { IS_BROWSER, IS_TAURI } from '@/constants'

if (typeof navigator !== 'undefined') {
  fontManager.setFallbackUserAgent(navigator.userAgent)
}

export type FontProviderSettings = Record<WebFontProviderId, boolean>

/**
 * The families HTML import sets CSS generic families in. On desktop they are the ones the
 * platform draws them in, as the webview that lays pages out does; elsewhere the importer's own.
 */
export const genericFontFamily: GenericFontFamily | undefined = IS_TAURI
  ? systemGenericFamily
  : undefined

/**
 * Whether the webview that lays pages out spaces text by its font's `trak` table, as WebKit does
 * on macOS through CoreText; HTML import then gives the layers that spacing.
 */
export const appliesFontTracking = IS_TAURI && platform() === 'macos'

/** Online fonts are on until turned off in Settings. */
export const DEFAULT_ONLINE_FONTS = true
export const onlineFontsEnabled = useLocalStorage('op-online-fonts-enabled', DEFAULT_ONLINE_FONTS)
export const fontProviderSettings = useLocalStorage<FontProviderSettings>(
  'op-font-providers',
  DEFAULT_WEB_FONT_PROVIDER_SETTINGS
)

watch(
  [onlineFontsEnabled, fontProviderSettings],
  () => {
    fontManager.setOnlineFontProviders(
      onlineFontsEnabled.value
        ? Object.fromEntries(
            WEB_FONT_PROVIDER_IDS.map((provider) => [
              provider,
              fontProviderSettings.value[provider] && (isTauri() || provider !== 'google')
            ])
          )
        : {}
    )
  },
  { deep: true, immediate: true }
)

let tauriFontCacheConfigured = false

function configureTauriFontCache() {
  if (tauriFontCacheConfigured || !isTauri()) return
  tauriFontCacheConfigured = true
  fontManager.setDownloadedFontCache(createTauriDownloadedFontCache())
  fontManager.setWebFontFetch(tauriFetch)
  fontManager.setHostFontLoader(loadSystemFont)
  fontManager.setHostPostScriptLookup(findSystemPostScriptFace)
}

configureTauriFontCache()
if (!isTauri()) fontManager.setWebFontFetch(browserWebFontFetch)

let tauriFontsCache: HostFontFamily[] | null = null
let tauriFontsPromise: Promise<HostFontFamily[]> | null = null

async function getTauriFonts(): Promise<HostFontFamily[]> {
  if (tauriFontsCache) return tauriFontsCache
  if (!tauriFontsPromise) {
    const request: Promise<HostFontFamily[]> = listSystemFonts()
      .then((fonts) => {
        // A list asked for before the fonts changed again may answer after the newer one.
        if (tauriFontsPromise !== request) return tauriFontsCache ?? fonts
        tauriFontsCache = fonts
        // The weight list and family switches read each family's faces from these.
        fontManager.setHostFontCatalog(fonts)
        return fonts
      })
      .catch(() => [])
    tauriFontsPromise = request
  }
  return tauriFontsPromise
}

export function preloadFonts(): void {
  configureTauriFontCache()
  watchInstalledFonts()
  // The installed families are listed ahead for the font picker. The page draws them by name
  // already; a face registered under a family's name would stand in for all of its faces.
  if (isTauri()) {
    void getTauriFonts()
    return
  }
  if (onlineFontsEnabled.value) fontManager.preloadWebFontFamilies()
}

/** The event the desktop host sends once it has listed the system fonts again. */
const FONTS_CHANGED_EVENT = 'fonts:changed'

const installedFonts = createEventHook()
let watchingInstalledFonts = false

/** Hears fonts installed or removed while the app runs, until the caller's scope ends. */
export const onInstalledFontsChanged = installedFonts.on

function installedFontsChanged() {
  void installedFonts.trigger()
}

/**
 * Lists the installed fonts again when they change: the desktop host says so once it has read
 * them anew; a browser can only be asked again, which costs no font reads, so it is asked when
 * the window comes back, as it does after a font is installed in another app.
 */
function watchInstalledFonts() {
  if (watchingInstalledFonts) return
  watchingInstalledFonts = true
  if (isTauri()) {
    void listen(FONTS_CHANGED_EVENT, () => {
      forgetSystemFaces()
      tauriFontsCache = null
      tauriFontsPromise = null
      void getTauriFonts().then(installedFontsChanged)
    })
    return
  }
  if (!IS_BROWSER) return
  useEventListener(window, 'focus', () => {
    if (fontManager.localAccessState() !== 'granted') return
    void fontManager.refreshLocalFonts().then((changed) => {
      if (changed) installedFontsChanged()
      return undefined
    })
  })
}

export function localFontAccessState(): LocalFontAccessState {
  return isTauri() ? 'granted' : fontManager.localAccessState()
}

export async function requestLocalFontAccess(): Promise<FontFamilyOption[]> {
  if (isTauri()) return listFamilies()
  await fontManager.requestLocalFontAccess()
  return listFamilies()
}

export async function downloadedFontCacheSummary() {
  configureTauriFontCache()
  if (!isTauri()) return { count: 0, byteLength: 0, updatedAt: null }
  return tauriDownloadedFontCacheSummary()
}

export async function clearDownloadedFontCache(): Promise<void> {
  configureTauriFontCache()
  if (!isTauri()) return
  await clearTauriDownloadedFontCache()
}

export async function predownloadFallbackFonts() {
  return fontManager.ensureFallbackPack()
}

export async function listFamilies(): Promise<FontFamilyOption[]> {
  // The font manager lists the installed families once the host has read them.
  await listFonts()
  return fontManager.listFamilyOptions(locale.get())
}

export async function listFonts(): Promise<HostFontFamily[]> {
  configureTauriFontCache()
  if (isTauri()) {
    return getTauriFonts()
  }
  return []
}

interface FontRenderInvalidator {
  invalidateNodesForFonts(graph: SceneGraph, nodeIds: readonly string[]): void
}

/**
 * Prepares the fonts of `nodeIds` with the app's loader, keeping them off the canvas meanwhile
 * unless `hide` is false, as for a picture drawn once they are ready; resolves to whether that
 * changed any face their text draws with.
 */
export async function ensureGraphFonts(
  graph: SceneGraph,
  nodeIds: string[],
  renderer?: FontRenderInvalidator | null,
  { hide = true }: { hide?: boolean } = {}
): Promise<boolean> {
  try {
    const prepared = await prepareGraphFonts(graph, nodeIds, {
      loadFont,
      hide,
      treatUnknownCoverageAsMissing: IS_TAURI
    })
    return prepared.changed
  } finally {
    renderer?.invalidateNodesForFonts(graph, nodeIds)
  }
}

export async function loadFont(
  family: string,
  style = 'Regular',
  characters = '',
  signal?: AbortSignal
): Promise<ArrayBuffer | null> {
  configureTauriFontCache()
  return fontManager.loadFont(family, style, characters, signal)
}
