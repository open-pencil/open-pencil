import { invoke } from '@tauri-apps/api/core'
import { watch } from 'vue'

import { forgetMissingRecentFiles, recentLocalFilePaths } from '@/app/recent-files'
import { isTauri } from '@/app/tauri/env'

export const OPEN_RECENT_EVENT_PREFIX = 'open-recent:'

export async function syncRecentFilesMenu(): Promise<void> {
  if (!isTauri()) return
  await invoke('set_recent_files', { paths: recentLocalFilePaths.value })
}

export function watchRecentFilesMenu(): () => void {
  void forgetMissingRecentFiles()
  return watch(
    recentLocalFilePaths,
    () => {
      void syncRecentFilesMenu().catch((error) => {
        console.warn('[Recent files] Failed to update the native menu', error)
      })
    },
    { immediate: true }
  )
}
