import { watchBrowserFile, watchTauriFile } from '@/app/document/io/watch/targets'
import { IS_TAURI } from '@/constants'

type FileWatchOptions = {
  getFilePath: () => string | null
  getFileHandle: () => FileSystemFileHandle | null
  getLastWriteTime: () => number
  /** The file's time as the document last read or wrote it. */
  getSourceModified: () => number | null
  reloadFromDisk: () => void
}

export function createFileWatcher({
  getFilePath,
  getFileHandle,
  getLastWriteTime,
  getSourceModified,
  reloadFromDisk
}: FileWatchOptions) {
  let unwatchFile: (() => void) | null = null
  let watchGeneration = 0
  let disposed = false

  function stopWatchingFile() {
    watchGeneration++
    unwatchFile?.()
    unwatchFile = null
  }

  async function startWatchingFile() {
    stopWatchingFile()
    // A save still being written when its tab closes asks for a watch once it ends.
    if (disposed) return
    const generation = watchGeneration
    const filePath = getFilePath()
    const fileHandle = getFileHandle()
    const isCurrentWatch = () =>
      generation === watchGeneration && getFilePath() === filePath && getFileHandle() === fileHandle
    const reloadCurrentFile = () => {
      if (isCurrentWatch()) reloadFromDisk()
    }
    const stopCurrentWatch = () => {
      if (generation === watchGeneration) stopWatchingFile()
    }

    let stop: (() => void) | null = null
    if (filePath && IS_TAURI) {
      stop = await watchTauriFile(filePath, getLastWriteTime, getSourceModified, reloadCurrentFile)
    } else if (fileHandle) {
      stop = await watchBrowserFile(
        fileHandle,
        getFileHandle,
        getLastWriteTime,
        getSourceModified,
        reloadCurrentFile,
        stopCurrentWatch
      )
    }
    // Registration may finish after the tab closes or another file starts being watched.
    if (isCurrentWatch()) unwatchFile = stop
    else stop?.()
  }

  /** The document closed: its file is watched no more, whatever finishes after. */
  function disposeFileWatcher() {
    disposed = true
    stopWatchingFile()
  }

  return { startWatchingFile, stopWatchingFile, disposeFileWatcher }
}
