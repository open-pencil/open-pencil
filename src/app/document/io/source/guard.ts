import { normalize } from 'pathe'

import type { SceneGraph } from '@open-pencil/scene-graph'

import {
  AUTOSAVE_PAUSED,
  FileChangedOnDiskError,
  readFileModified,
  type ChangedFile,
  type SourceFile
} from '@/app/document/io/source/modified'
import type { SaveGuard } from '@/app/document/io/write'

type FileGuardOptions = {
  /** The file the document saves to now. */
  sourceFile: () => Required<SourceFile>
  /** The open document, replaced as a whole when a file is read into it. */
  getGraph: () => SceneGraph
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
  getGraph,
  getSourceModified,
  pauseAutosave
}: FileGuardOptions) {
  /** Whether the document saves to `file` now. */
  function savesTo(file: Required<SourceFile>): boolean {
    const current = sourceFile()
    return isSamePath(current.path, file.path) && current.handle === file.handle
  }

  /**
   * The check of a save asked for now. It refuses to write over a file whose time is not the one
   * the document read or wrote it at; a file that is gone, or whose time was never read, has
   * nothing to compare and is written. A person may let the save replace the file as it was
   * `replaceable`, but not once it changed again. The returned guard is called with the save's
   * file, and stays with it, as Save As may move the document to another meanwhile.
   *
   * Once another document is read in place of the one being saved, as by a reload, the file's time
   * is of a version the save does not hold: the save then writes only the file it was asked for,
   * as it was then.
   */
  function guardSave(replaceable?: ChangedFile): SaveGuard {
    const saved = getGraph()
    const askedFor = sourceFile()
    const askedAt = getSourceModified()
    return () => {
      const file = sourceFile()
      const allowed = replaceable && savesTo(replaceable.file) ? replaceable.modified : null
      const sameFile = savesTo(askedFor)
      let known = getSourceModified()
      let superseded = getGraph() !== saved
      return async () => {
        const now = await readFileModified(file)
        // Read after the file's time, so a save that finished meanwhile compares as its own write.
        if (savesTo(file)) {
          known = getSourceModified()
          superseded ||= getGraph() !== saved
        }
        if (now === null || now === allowed) return
        if (superseded ? sameFile && now === askedAt : known === null || now === known) return
        throw new FileChangedOnDiskError({ file, modified: now })
      }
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
        if (known === null || now !== known)
          throw new FileChangedOnDiskError({ file, modified: now })
      }
      return await save()
    } catch (error) {
      if (!(error instanceof FileChangedOnDiskError)) throw error
      pauseAutosave()
      throw new FileChangedOnDiskError(error.changed, AUTOSAVE_PAUSED)
    }
  }

  return { savesTo, guardSave, guardAutosave }
}
