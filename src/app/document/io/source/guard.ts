import { normalize } from 'pathe'

import {
  AUTOSAVE_PAUSED,
  FileChangedOnDiskError,
  readFileModified,
  type SourceFile
} from '@/app/document/io/source/modified'

type FileGuardOptions = {
  /** The file the document saves to now. */
  sourceFile: () => Required<SourceFile>
  /** The file's time as the document last read or wrote it. */
  getSourceModified: () => number | null
  pauseAutosave: () => void
}

/** Whether two paths name one file however they are spelled; a link counts as a file of its own. */
export function isSamePath(first: string | null, second: string | null): boolean {
  return first === second || (!!first && !!second && normalize(first) === normalize(second))
}

/** Keeps a document's saves from writing over what another program put in its file. */
export function createFileGuard({
  sourceFile,
  getSourceModified,
  pauseAutosave
}: FileGuardOptions) {
  /**
   * The check of a save asked for now. It refuses to write over a file whose time is not the one
   * the document read or wrote it at; a file that is gone, or whose time was never read, has
   * nothing to compare and is written. It stays with the file the save goes to, as Save As may
   * move the document to another while the save waits or writes. `replaceable` is a time the
   * person let the file be written over at.
   */
  function guardSave(replaceable?: number | null): () => Promise<void> {
    const file = sourceFile()
    let known = getSourceModified()
    return async () => {
      const now = await readFileModified(file)
      const current = sourceFile()
      // Read after the file's time, so a save that finished meanwhile compares as its own write.
      if (isSamePath(current.path, file.path) && current.handle === file.handle)
        known = getSourceModified()
      if (known === null || now === null || now === known || now === replaceable) return
      throw new FileChangedOnDiskError(now)
    }
  }

  /**
   * The check of a save the person let replace the file as it was at `modified`: a file changed
   * again since, or one the document moved to, is checked as for any save.
   */
  function guardReplacing(modified: number | null): () => () => Promise<void> {
    const approved = sourceFile()
    return () => {
      const file = sourceFile()
      const same = isSamePath(file.path, approved.path) && file.handle === approved.handle
      return guardSave(same ? modified : null)
    }
  }

  /**
   * An autosave never overwrites a file someone else changed since the document read or wrote it,
   * nor one whose time it cannot compare: it pauses for this document instead, the file watcher
   * offers to reload the file, and a manual save asks the person.
   */
  async function guardAutosave(save: () => Promise<boolean>): Promise<boolean> {
    const file = sourceFile()
    try {
      if (file.path || file.handle) {
        const now = await readFileModified(file)
        const known = getSourceModified()
        if (known === null || now !== known) throw new FileChangedOnDiskError(now)
      }
      return await save()
    } catch (error) {
      if (!(error instanceof FileChangedOnDiskError)) throw error
      pauseAutosave()
      throw new FileChangedOnDiskError(error.modified, AUTOSAVE_PAUSED)
    }
  }

  return { guardSave, guardReplacing, guardAutosave }
}
