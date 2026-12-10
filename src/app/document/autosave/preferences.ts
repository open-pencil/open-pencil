import { computed, type ComputedRef } from 'vue'

import { appPreferences, updateAutosaveFiles } from '@/app/settings/preferences/store'

/** Whether a document opened from or saved to a .fig file writes its edits back to that file. */
export const autosaveFilesEnabled: ComputedRef<boolean> = computed(
  () => appPreferences.value.recovery.autosaveFiles
)

export function setAutosaveFilesEnabled(enabled: boolean): void {
  updateAutosaveFiles(enabled)
}
