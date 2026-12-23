import { useMessages } from '@open-pencil/vue/i18n'

import { requestAppExit } from '@/app/document/close/exit'
import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { openSettingsDialog } from '@/app/settings/dialog'
import {
  setDesignIssuesOnCanvas,
  setMinimapShown,
  setSnappingPreference
} from '@/app/settings/preferences/apply'
import {
  followNativeDocumentMenu,
  syncNativeCommentsMenu,
  syncNativeMinimapMenu,
  syncNativeDesignIssuesMenu,
  syncNativeSnappingMenu
} from '@/app/settings/preferences/native-menu'
import { appPreferences } from '@/app/settings/preferences/store'
import { createHelpMenuActions } from '@/app/shell/menu/help'
import { useNativeMenuEvents } from '@/app/shell/menu/native-events'
import { APP_MENU_SCHEMA, type AppMenuEntry } from '@/app/shell/menu/schema'
import { useAppTheme } from '@/app/shell/theme'
import { toggleFullscreenWindow } from '@/app/shell/title-bar/fullscreen'
import { isTauri } from '@/app/tauri/env'

function shellMenuIds(entries: readonly AppMenuEntry[]): string[] {
  return entries.flatMap((entry) => {
    if (entry.type === 'separator') return []
    return [...(entry.handler === 'shell' ? [entry.id] : []), ...shellMenuIds(entry.sub ?? [])]
  })
}

export const SHELL_MENU_IDS = new Set([
  ...APP_MENU_SCHEMA.flatMap((group) => shellMenuIds(group.items)),
  // The macOS application menu is native-only; its custom entries come from
  // APP_MENU_APP_ITEMS while the OS-predefined ones stay in Rust.
  'check-updates',
  'quit'
])

export function useShellMenu() {
  if (!isTauri()) return

  void syncNativeSnappingMenu(appPreferences.value.editing.snapping).catch((error: unknown) => {
    console.error('[Menu] Failed to synchronize native snapping preferences:', error)
  })
  void syncNativeDesignIssuesMenu(appPreferences.value.designCheck.showOnCanvas).catch(
    (error: unknown) => {
      console.error('[Menu] Failed to synchronize the native design issues menu:', error)
    }
  )

  void syncNativeCommentsMenu(appPreferences.value.comments.showOnCanvas).catch(
    (error: unknown) => {
      console.error('[Menu] Failed to synchronize the native comments menu:', error)
    }
  )

  void syncNativeMinimapMenu(appPreferences.value.navigation.showMinimap).catch(
    (error: unknown) => {
      console.error('[Menu] Failed to synchronize the native minimap menu:', error)
    }
  )

  followNativeDocumentMenu(useActiveEditorStoreRef())

  const { setTheme } = useAppTheme()
  const updates = useMessages('updates')
  const actions: Partial<Record<string, () => void>> = {
    settings: openSettingsDialog,
    ...createHelpMenuActions(updates),
    'snap-geometry': () => {
      const current = appPreferences.value.editing.snapping.geometry
      setSnappingPreference('geometry', !current)
    },
    'snap-objects': () => {
      const current = appPreferences.value.editing.snapping.objects
      setSnappingPreference('objects', !current)
    },
    'snap-pixel-grid': () => {
      const current = appPreferences.value.editing.snapping.pixelGrid
      setSnappingPreference('pixelGrid', !current)
    },
    'view-design-issues': () =>
      setDesignIssuesOnCanvas(!appPreferences.value.designCheck.showOnCanvas),
    'view-minimap': () => setMinimapShown(!appPreferences.value.navigation.showMinimap),
    'theme-light': () => setTheme('light'),
    'theme-dark': () => setTheme('dark'),
    'theme-auto': () => setTheme('auto'),
    'toggle-fullscreen': toggleFullscreenWindow,
    quit: () => void requestAppExit()
  }

  useNativeMenuEvents((id) => actions[id]?.())
}
