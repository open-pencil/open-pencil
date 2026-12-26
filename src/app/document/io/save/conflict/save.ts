import { FileChangedOnDiskError, type ChangedFile } from '@/app/document/io/source/modified'

import { chooseConflict, type ConflictChoice } from './prompt'

export interface ConflictingDocument {
  state: { documentName: string }
  saveFigFile(options?: { replacing?: ChangedFile }): Promise<boolean>
  reloadDiscardingChanges(): Promise<void>
  /**
   * Asks in place of the document's notice of the change, which offers to reload too; about a file
   * the document has left meanwhile, as by Save As, it answers `cancel` without asking.
   */
  askAboutChange(changed: ChangedFile, ask: () => Promise<ConflictChoice>): Promise<ConflictChoice>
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
  let replacing: ChangedFile | undefined
  for (;;) {
    try {
      return await document.saveFigFile({ replacing })
    } catch (error) {
      if (!(error instanceof FileChangedOnDiskError)) throw error
      replacing = error.changed
    }
    const choice = await document.askAboutChange(replacing, () =>
      choose(document.state.documentName)
    )
    if (choice === 'replace') continue
    if (choice === 'reload') await document.reloadDiscardingChanges()
    return false
  }
}
