import { invoke } from '@tauri-apps/api/core'
import { isEqual } from 'es-toolkit'
import { watch, type WatchHandle } from 'vue'

import { errorMessage } from '@open-pencil/std/errors'

import { getTabsSnapshot } from '@/app/tabs/state'

/** The files of the open documents, in tab order. */
export function openDocumentFiles(): string[] {
  return getTabsSnapshot()
    .map((tab) => tab.store.getDocumentFilePath())
    .filter((path): path is string => path !== null)
}

function rememberOnDesktop(paths: string[]): Promise<unknown> {
  return invoke('remember_open_documents', { paths })
}

/**
 * Tells the desktop app which files the open documents have, each time that changes. macOS ends
 * the editor's page process when a hidden or covered window passes WebKit's memory limit; the
 * page that replaces it then opens these again (`desktop/src/launch/reopen.rs`).
 */
export function followOpenDocumentFiles(
  files: () => string[] = openDocumentFiles,
  remember: (paths: string[]) => Promise<unknown> = rememberOnDesktop
): WatchHandle {
  return watch(
    files,
    (paths, before) => {
      if (before && isEqual(paths, before)) return
      remember(paths).catch((error: unknown) => {
        console.warn(
          '[Tabs] Could not tell the desktop app the open documents',
          errorMessage(error)
        )
      })
    },
    { immediate: true }
  )
}
