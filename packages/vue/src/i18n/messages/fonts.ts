import { count, params } from '@nanostores/i18n'

export const fontsMessageDefaults = {
  settingsTitle: 'Font settings',
  issueFound: '1 font face is unavailable or substituted',
  issuesFound: count({
    one: '{count} font face is unavailable or substituted',
    many: '{count} font faces are unavailable or substituted'
  }),
  selectAffectedLayers: 'Select layers',
  retry: 'Retry fonts',
  retrying: 'Retrying…',
  expandIssues: 'Show font issues',
  collapseIssues: 'Hide font issues',
  noSubstitute: 'no substitute available',
  savedIssueFound: '1 missing font face still draws as saved',
  savedIssuesFound: count({
    one: '{count} missing font face still draws as saved',
    many: '{count} missing font faces still draw as saved'
  }),
  drawsAsSaved: params('looks as saved; edits switch to {family}'),
  drawsAsSavedNoSubstitute: 'looks as saved; edits have no substitute',
  unsupportedFormatShort: 'unsupported format',
  unsupportedFormat: 'Installed, but in a format OpenPencil can’t draw yet',
  affectedLayer: '1 affected layer',
  affectedLayerCount: count({ one: '{count} affected layer', many: '{count} affected layers' }),
  settingsDesktopDescription:
    'Access system fonts, online providers, fallback packs, and cached downloads.',
  settingsBrowserDescription:
    'Allow browser access to local fonts and manage online font providers.',
  localFonts: 'Local fonts',
  onlineFonts: 'Online fonts',
  downloadedCache: 'Downloaded cache',
  cachedFontCount: count({ one: '{count} font', many: '{count} fonts' }),
  systemFontAccess: 'System font access',
  systemFontsAvailable: 'System fonts are available.',
  allowBrowserFontAccess: 'Allow browser font access when system fonts are missing.',
  onlineFontProviders: 'Online font providers',
  downloadMissingWebFonts: 'Download missing web fonts through enabled providers.',
  webFontProvidersRequireDesktopApp:
    'Online font provider catalogs are unavailable in the web app. Download the desktop app to browse and load provider fonts.',
  fallbackPacks: 'Fallback packs',
  downloadFallbackPacksDescription:
    'Download CJK and Arabic fallbacks before opening files that need them.',
  localFontAccessEnabled: 'Local font access enabled.',
  localFontAccessNotGranted: 'Local font access was not granted.',
  onlineFontProvidersEnabled: 'Online font providers enabled.',
  onlineFontProvidersDisabled: 'Online font providers disabled.',
  providerEnabled: params('Enabled {provider}.'),
  providerDisabled: params('Disabled {provider}.'),
  fallbackDownloaded: 'Fallback fonts downloaded.',
  fallbackDownloadFailed: 'Could not download fallback fonts.',
  downloadedFontCacheCleared: 'Downloaded font cache cleared.',
  downloadedFontCacheClearFailed: 'Could not clear downloaded font cache.',
  clearCache: 'Clear cache',
  keepDownloadedFonts: 'Keep downloaded fonts',
  keepDownloadedFontsDescription:
    'Ask the browser not to remove them when storage runs low. Some browsers ask you first.',
  keep: 'Keep',
  downloadedFontsKept: 'Kept',
  downloadedFontsKeepRefused: 'The browser may still remove downloaded fonts when storage runs low.'
} as const
