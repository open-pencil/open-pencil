import { FileChangedOnDiskError } from '@/app/document/io/source/modified'

import { chooseConflict, type ConflictChoice } from './prompt'

export interface ConflictingDocument {
  state: { documentName: string }
  saveFigFile(options?: { replacing?: FileChangedOnDiskError }): Promise<boolean>
  reloadDiscardingChanges(): Promise<void>
  /** Asks in place of the document's notice of the change, which offers to reload too. */
  askInPlaceOfOffer(ask: () => Promise<ConflictChoice>): Promise<ConflictChoice>
}

/**
 * Saves for a person, asking what to do when another program changed the file since the document
 * read or wrote it. Automation calls `saveFigFile` itself, which refuses, as nobody may be there
 * to answer. A file that changes again before the save replaces it is asked about again, as the
 * person only let the change they were asked about go.
 */
export async function saveAskingToReplace(
  document: ConflictingDocument,
  choose: typeof chooseConflict = chooseConflict
): Promise<boolean> {
  let replacing: FileChangedOnDiskError | undefined
  for (;;) {
    try {
      return await document.saveFigFile({ replacing })
    } catch (error) {
      if (!(error instanceof FileChangedOnDiskError)) throw error
      replacing = error
    }
    const choice = await document.askInPlaceOfOffer(() => choose(document.state.documentName))
    if (choice === 'replace') continue
    if (choice === 'reload') await document.reloadDiscardingChanges()
    return false
  }
}
