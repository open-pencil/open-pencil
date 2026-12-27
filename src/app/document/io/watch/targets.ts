import { watch as tauriWatch } from '@tauri-apps/plugin-fs'
import { useIntervalFn } from '@vueuse/core'

import { readFileModified } from '@/app/document/io/source/modified'

const TAURI_RECENT_WRITE_MS = 1000
const BROWSER_POLL_MS = 2000
// The browser polls, so a save completed just before a poll must still look recent when it
// lands on the next one, before the save has read its file's new time.
const BROWSER_RECENT_WRITE_MS = BROWSER_POLL_MS + 1000
const TAURI_WATCH_DELAY_MS = 500

export async function watchTauriFile(
  filePath: string,
  getLastWriteTime: () => number,
  getSourceModified: () => number | null,
  reloadFromDisk: () => void
) {
  let recheck: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  /**
   * A change this soon after a save is most likely the save itself, so it is looked at once the
   * save has settled and its file's time is known, and is another program's when that differs.
   */
  async function onChange() {
    clearTimeout(recheck)
    const settled = getLastWriteTime() + TAURI_RECENT_WRITE_MS - Date.now()
    if (settled > 0) {
      recheck = setTimeout(() => void onChange(), settled)
      return
    }
    const modified = await readFileModified({ path: filePath })
    if (stopped || (modified !== null && modified === getSourceModified())) return
    reloadFromDisk()
  }

  const unwatch = await tauriWatch(
    filePath,
    (event) => {
      if (typeof event.type !== 'object' || !('modify' in event.type)) return
      // macOS rewrites a file's metadata, such as its last-used date, when it is opened; only a
      // change to its contents means the document on screen is out of date.
      if (event.type.modify.kind === 'metadata') return
      void onChange()
    },
    { delayMs: TAURI_WATCH_DELAY_MS }
  )
  return () => {
    stopped = true
    clearTimeout(recheck)
    unwatch()
  }
}

export async function watchBrowserFile(
  fileHandle: FileSystemFileHandle,
  getActiveFileHandle: () => FileSystemFileHandle | null,
  getLastWriteTime: () => number,
  getSourceModified: () => number | null,
  reloadFromDisk: () => void,
  stopWatchingFile: () => void
) {
  let { lastModified, size: lastSize } = await fileHandle.getFile()
  let seenAt = Date.now()
  let checking = false
  const { isActive, pause, resume } = useIntervalFn(
    () => {
      void checkBrowserFileModified()
    },
    BROWSER_POLL_MS,
    { immediate: false }
  )
  resume()

  async function checkBrowserFileModified() {
    if (getActiveFileHandle() !== fileHandle) {
      stopWatchingFile()
      return
    }
    if (checking) return
    checking = true
    try {
      const file = await fileHandle.getFile()
      if (!isActive.value || getActiveFileHandle() !== fileHandle) return
      if (file.lastModified === lastModified && file.size === lastSize) return
      const lastWrite = getLastWriteTime()
      // Looked at again by a later poll, once the save has settled and its file's time is known.
      if (Date.now() - lastWrite < BROWSER_RECENT_WRITE_MS) return
      const ownSave = lastWrite >= seenAt && file.lastModified === getSourceModified()
      lastModified = file.lastModified
      lastSize = file.size
      seenAt = Date.now()
      if (!ownSave) reloadFromDisk()
    } catch {
      if (isActive.value && getActiveFileHandle() === fileHandle) stopWatchingFile()
    } finally {
      checking = false
    }
  }

  return pause
}
