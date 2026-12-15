import { readFigDocument } from '@/app/document/io/fig'
import { downloadNameFromPath } from '@/app/document/io/names'
import { readFileModified } from '@/app/document/io/source/modified'
import {
  getRecoveryStore,
  type RecoverySnapshotMeta,
  type RecoverySource
} from '@/app/document/recovery'
import { recoverySessionId } from '@/app/document/recovery/session'
import type { EditorStore } from '@/app/editor/session'
import { figFile } from '@/app/tabs/open/fig'
import { findTabByFileIdentity } from '@/app/tabs/open/identity'
import {
  failPreparation,
  releaseOpeningTab,
  reusableTabStore,
  showImportedGraph
} from '@/app/tabs/open/show'
import { getTabsSnapshot } from '@/app/tabs/state'

/** The restores under way, by recovery copy. */
const restoring = new Map<string, Promise<EditorStore>>()

export async function listRecoverySnapshots(): Promise<RecoverySnapshotMeta[]> {
  return getRecoveryStore().list()
}

export async function discardRecoverySnapshot(id: string): Promise<void> {
  await getRecoveryStore().remove(id)
}

/**
 * The file a copy goes back to, with its time now. None when the copy has no file, the file is
 * gone or cannot be read, or a tab has it open: the copy then opens as a document of its own.
 */
async function fileToRestore(source: RecoverySource | null | undefined) {
  if (!source || (!source.path && !source.handle)) return null
  const identity = { path: source.path, handle: source.handle }
  const modified = await readFileModified(identity)
  if (modified === null) return null
  if (await findTabByFileIdentity(getTabsSnapshot(), identity)) return null
  return { ...identity, modified }
}

/**
 * Opens the recovery copy `id` in a tab, which takes it over: it becomes that tab's recovery copy,
 * and this window's, so no other window offers it while it is open here. A copy of a document
 * saved to a file goes back to that file with its changes unsaved, as VS Code restores a backup;
 * when the file changed since, the tab offers to reload it as for any change on disk. Resolves
 * to the tab's store, which restoring the same copy again meanwhile shares.
 */
export function restoreRecoverySnapshot(id: string): Promise<EditorStore> {
  const pending = restoring.get(id)
  if (pending) return pending
  const restore = openRecoverySnapshot(id).finally(() => restoring.delete(id))
  restoring.set(id, restore)
  return restore
}

async function openRecoverySnapshot(id: string): Promise<EditorStore> {
  const snapshot = await getRecoveryStore().read(id)
  if (!snapshot) throw new Error('Recovery snapshot is no longer available')

  const opening = reusableTabStore()
  const { store } = opening
  const load = store.preparationController.begin({
    kind: 'recovery-restore',
    subject: snapshot.documentName
  })
  let succeeded = false
  try {
    load.update({ phase: 'reading', detail: snapshot.documentName })
    const file = figFile(new Uint8Array(snapshot.figBytes), snapshot.documentName)
    load.update({ phase: 'decoding', detail: snapshot.documentName })
    const imported = await readFigDocument(file, load.signal)
    const source = await fileToRestore(snapshot.source)

    await showImportedGraph(
      store,
      imported,
      async () => {
        store.state.documentName = snapshot.documentName
        if (source) {
          // Before the copy is adopted: binding a file counts the document as saved.
          store.setDocumentSource(
            source.handle?.name ?? downloadNameFromPath(source.path ?? ''),
            'fig',
            source.handle ?? undefined,
            source.path ?? undefined,
            snapshot.source?.modified ?? null
          )
        }
        await store.adoptRecoverySnapshot(id)
        // The copy is this window's now, so no other window lists it while it is open here.
        await getRecoveryStore().claim(id, recoverySessionId)
      },
      load
    )
    if (source && source.modified !== snapshot.source?.modified) store.reloadFromDisk()
    succeeded = true
  } catch (error) {
    failPreparation(load, 'decode-failed', error)
    await releaseOpeningTab(opening, { keepRecovery: true })
    throw error
  } finally {
    if (succeeded) load.complete()
  }
  return store
}
