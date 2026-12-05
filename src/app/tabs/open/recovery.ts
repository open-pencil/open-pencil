import { readFigDocument } from '@/app/document/io/fig'
import { getRecoveryStore, type RecoverySnapshotMeta } from '@/app/document/recovery'
import { recoverySessionId } from '@/app/document/recovery/session'
import type { EditorStore } from '@/app/editor/session'
import { figFile } from '@/app/tabs/open/fig'
import {
  failPreparation,
  releaseOpeningTab,
  reusableTabStore,
  showImportedGraph
} from '@/app/tabs/open/show'
import { getTabsSnapshot, switchTab } from '@/app/tabs/state'

const restoring = new Map<string, Promise<EditorStore>>()

export async function listRecoverySnapshots(): Promise<RecoverySnapshotMeta[]> {
  return getRecoveryStore().list()
}

export async function discardRecoverySnapshot(id: string): Promise<void> {
  await getRecoveryStore().remove(id)
}

/**
 * Opens a recovery copy or returns the tab already opening or holding it in this window.
 */
export function restoreRecoverySnapshot(id: string): Promise<EditorStore> {
  const pending = restoring.get(id)
  if (pending) return pending

  const existing = getTabsSnapshot().find(
    (tab) => tab.kind === 'document' && tab.store.getRecoveryId() === id
  )
  if (existing) {
    switchTab(existing.id)
    return Promise.resolve(existing.store)
  }

  const opening = openRecoverySnapshot(id).finally(() => {
    restoring.delete(id)
  })
  restoring.set(id, opening)
  return opening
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

    await showImportedGraph(
      store,
      imported,
      async () => {
        store.state.documentName = snapshot.documentName
        await store.adoptRecoverySnapshot(id)
        // The copy is this window's now, so no other window lists it while it is open here.
        await getRecoveryStore().claim(id, recoverySessionId)
      },
      load
    )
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
