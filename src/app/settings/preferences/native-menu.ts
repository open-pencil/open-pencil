import { invoke } from '@tauri-apps/api/core'
import { watch, type Ref } from 'vue'

import type { SnappingPreferences } from '@open-pencil/core'

import { isTauri } from '@/app/tauri/env'

export const DESIGN_ISSUES_MENU_ID = 'view-design-issues'
export const COMMENTS_MENU_ID = 'view-comments'
export const MINIMAP_MENU_ID = 'view-minimap'
export const RULERS_MENU_ID = 'view-rulers'
export const PIXEL_GRID_MENU_ID = 'view-pixel-grid'
export const AUTOSAVE_MENU_ID = 'autosave'

const SNAPPING_MENU_IDS = {
  geometry: 'snap-geometry',
  objects: 'snap-objects',
  pixelGrid: 'snap-pixel-grid'
} satisfies Record<keyof SnappingPreferences, string>

export async function syncNativeSnappingMenu(preferences: SnappingPreferences): Promise<void> {
  if (!isTauri()) return
  await Promise.all(
    Object.entries(SNAPPING_MENU_IDS).map(([preference, id]) =>
      invoke('set_native_menu_checked', {
        id,
        checked: preferences[preference as keyof SnappingPreferences]
      })
    )
  )
}

export async function syncNativeDesignIssuesMenu(showOnCanvas: boolean): Promise<void> {
  if (!isTauri()) return
  await invoke('set_native_menu_checked', { id: DESIGN_ISSUES_MENU_ID, checked: showOnCanvas })
}

/**
 * View → Rulers and View → Pixel Grid, which their keys and the zoom menu also toggle, and
 * File → Autosave, which a document's own state sets as it opens or pauses; on Linux those keys
 * never reach the native menu (`desktop/src/menu/mod.rs`), so it learns of them here.
 */
export async function syncNativeDocumentMenu(view: {
  rulers: boolean
  guides: boolean
  pixelGrid: boolean
  autosave: boolean
}): Promise<void> {
  if (!isTauri()) return
  await Promise.all([
    invoke('set_native_menu_checked', { id: RULERS_MENU_ID, checked: view.rulers }),
    invoke('set_native_menu_checked', { id: 'view.toggleGuides', checked: view.guides }),
    invoke('set_native_menu_checked', { id: PIXEL_GRID_MENU_ID, checked: view.pixelGrid }),
    invoke('set_native_menu_checked', { id: AUTOSAVE_MENU_ID, checked: view.autosave })
  ])
}

/** What {@link followNativeDocumentMenu} reads of a document. */
interface DocumentMenuSource {
  state: {
    showRulers: boolean
    showGuides?: boolean
    showPixelGrid?: boolean
    autosaveEnabled: boolean
  }
}

/**
 * Keeps View → Rulers, View → Pixel Grid and File → Autosave checked as the active document has
 * them, whatever set them and when another document becomes active. Each sync waits for the one
 * before it, so the menu ends on the latest state however its calls are answered.
 */
export function followNativeDocumentMenu(store: Ref<DocumentMenuSource | undefined>): () => void {
  let pending: Promise<void> = Promise.resolve()
  return watch(
    () => {
      const state = store.value?.state
      return state
        ? {
            rulers: state.showRulers,
            guides: state.showGuides !== false,
            pixelGrid: state.showPixelGrid !== false,
            autosave: state.autosaveEnabled
          }
        : null
    },
    (view) => {
      if (!view) return
      pending = pending
        .then(() => syncNativeDocumentMenu(view))
        .catch((error: unknown) => {
          console.error('[Menu] Failed to synchronize the native document menu:', error)
        })
    },
    { immediate: true, deep: true }
  )
}

/** View → Comments, which Shift+C and the comment menus also toggle. */
export async function syncNativeCommentsMenu(shown: boolean): Promise<void> {
  if (!isTauri()) return
  await invoke('set_native_menu_checked', { id: COMMENTS_MENU_ID, checked: shown })
}

/** View → Minimap, which the zoom menu also toggles. */
export async function syncNativeMinimapMenu(shown: boolean): Promise<void> {
  if (!isTauri()) return
  await invoke('set_native_menu_checked', { id: MINIMAP_MENU_ID, checked: shown })
}
