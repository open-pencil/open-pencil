import { computed, type ComputedRef } from 'vue'

import { appPreferences, updateFileAutosave } from '@/app/settings/preferences/store'

/**
 * Whether a document opened from or saved to a .fig file writes its edits back to that file, as
 * File › Auto-save to local file last chose for one.
 */
export const autosaveFilesEnabled: ComputedRef<boolean> = computed(
  () => appPreferences.value.files.autosave
)

export function setAutosaveFilesEnabled(enabled: boolean): void {
  updateFileAutosave(enabled)
}
