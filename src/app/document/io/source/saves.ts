import { createMutex } from '@open-pencil/std/async'

import type { createDocumentChanges } from '@/app/document/io/changes'

type DocumentChanges = Pick<
  ReturnType<typeof createDocumentChanges>,
  'capture' | 'markSaved' | 'release'
>

/**
 * The document's saves on their way: each runs marking the revision it started from saved if it
 * succeeds, releasing it if not, and anyone may wait for those asked for so far to finish. They run
 * one at a time, so a save asked for while another tries a new target goes to the target the
 * document ends up with, not to one a failure takes back.
 */
export function trackDocumentSaves(changes: DocumentChanges) {
  const turns = createMutex()
  let closed = false
  /** Saves asked for and not yet finished, written or failed. */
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

  /**
   * Runs a save once those before it finish, marking the revision it started from saved if it
   * succeeds, releasing it if not. One still waiting when the document closes does not run: the
   * document has let go of what it would write.
   */
  function saveAndTrack(save: () => Promise<boolean>): Promise<boolean> {
    const saving = turns.run(async () => (closed ? false : trackedSave(save)))
    savesOnTheirWay.add(saving)
    void saving.catch(() => undefined).finally(() => savesOnTheirWay.delete(saving))
    return saving
  }

  /** Waits until every save asked for so far, and any started meanwhile, has finished. */
  async function whenSavesSettled(): Promise<void> {
    while (savesOnTheirWay.size > 0) await Promise.allSettled(savesOnTheirWay)
  }

  function closeSaves() {
    closed = true
  }

  return { saveAndTrack, whenSavesSettled, closeSaves }
}
