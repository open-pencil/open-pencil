import type { createDocumentChanges } from '@/app/document/io/changes'

type DocumentChanges = Pick<
  ReturnType<typeof createDocumentChanges>,
  'capture' | 'markSaved' | 'release'
>

/**
 * The document's saves on their way: each runs marking the revision it started from saved if it
 * succeeds, releasing it if not, and anyone may wait for those started so far to finish.
 */
export function trackDocumentSaves(changes: DocumentChanges) {
  /** Saves started and not yet finished, written or failed. */
  const savesOnTheirWay = new Set<Promise<boolean>>()

  async function trackedSave(save: () => Promise<boolean>) {
    const revision = changes.capture()
    let saved = false
    try {
      saved = await save()
    } finally {
      if (saved) changes.markSaved(revision)
      else changes.release(revision)
    }
    return saved
  }

  /** Runs a save, marking the revision it started from saved if it succeeds, releasing it if not. */
  function saveAndTrack(save: () => Promise<boolean>): Promise<boolean> {
    const saving = trackedSave(save)
    savesOnTheirWay.add(saving)
    void saving.catch(() => undefined).finally(() => savesOnTheirWay.delete(saving))
    return saving
  }

  /** Waits until every save started so far, and any started meanwhile, has finished. */
  async function whenSavesSettled(): Promise<void> {
    while (savesOnTheirWay.size > 0) await Promise.allSettled(savesOnTheirWay)
  }

  return { saveAndTrack, whenSavesSettled }
}
