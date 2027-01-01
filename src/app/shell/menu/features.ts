import { invoke } from '@tauri-apps/api/core'
import { computed, watch, type ComputedRef } from 'vue'

import { resolveEditorProfile } from '@open-pencil/core'

import { isCloudBinding } from '@/app/cloud/integration'
import { DONATION_URL } from '@/app/donation'
import { useEditorStore } from '@/app/editor/active-store'
import { showsDocument } from '@/app/tabs'
import { canSelfUpdate } from '@/app/tauri/capabilities'
import { isTauri } from '@/app/tauri/env'

import type { AppMenuFeature } from './schema'

const store = useEditorStore()

const available: Record<AppMenuFeature, (fieldFocused: boolean) => boolean> = {
  // Home and a New tab hold no document, so they leave out what edits or shows one.
  document: () => showsDocument(),
  'document-or-field': (fieldFocused) => showsDocument() || fieldFocused,
  // Cloud and storage documents always save; auto-save is a choice only for a file on disk.
  'local-file': () => store.hasWritableSource() && !store.getStorageBinding(),
  // Version history lives on the Cloud server that keeps the document.
  'cloud-document': () => isCloudBinding(store.getStorageBinding()),
  donation: () => DONATION_URL !== null,
  // The browser and packages a store or package manager updates have no updater to open.
  'self-update': () => canSelfUpdate(),
  // A deck moves slide by slide from its filmstrip, so it has no minimap to show or hide.
  minimap: () => showsDocument() && resolveEditorProfile(store.state).minimap,
  // A board has no rulers, as FigJam has none.
  rulers: () => showsDocument() && resolveEditorProfile(store.state).rulers
}

/** Whether a menu item that waits for a feature shows; items without one always do. */
export function menuFeatureAvailable(
  feature: AppMenuFeature | undefined,
  fieldFocused = false
): boolean {
  return feature === undefined || available[feature](fieldFocused)
}

/** Keeps the desktop menu's feature items in step: it builds them only once told they're on. */
export function watchNativeMenuFeatures(fieldFocused: ComputedRef<boolean>): () => void {
  const availableFeatures = computed(() =>
    (Object.keys(available) as AppMenuFeature[]).filter((feature) =>
      menuFeatureAvailable(feature, fieldFocused.value)
    )
  )
  return watch(
    availableFeatures,
    (features) => {
      if (!isTauri()) return
      invoke('set_native_menu_features', { features }).catch((error: unknown) => {
        console.warn('[Menu] Failed to update the native menu', error)
      })
    },
    { immediate: true }
  )
}
