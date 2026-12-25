import { FileChangedOnDiskError } from '@/app/document/io/source/modified'

import { chooseConflict } from './prompt'

export interface ConflictingDocument {
  state: { documentName: string }
  saveFigFile(options?: { replaceChanged?: boolean }): Promise<boolean>
  reloadDiscardingChanges(): Promise<void>
  /** Runs `ask` with the document's notice of the change, which offers to reload too, taken away. */
  withoutReloadOffer<T>(ask: () => Promise<T>): Promise<T>
}

/**
 * Saves for a person, asking what to do when another program changed the file since the document
 * read or wrote it. Automation calls `saveFigFile` itself, which refuses, as nobody may be there
 * to answer.
 */
export async function saveAskingToReplace(
  document: ConflictingDocument,
  choose: typeof chooseConflict = chooseConflict
): Promise<boolean> {
  try {
    return await document.saveFigFile()
  } catch (error) {
    if (!(error instanceof FileChangedOnDiskError)) throw error
  }
  const choice = await document.withoutReloadOffer(() => choose(document.state.documentName))
  if (choice === 'replace') return document.saveFigFile({ replaceChanged: true })
  if (choice === 'reload') await document.reloadDiscardingChanges()
  return false
}
