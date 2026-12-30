import type { createDocumentChanges } from '@/app/document/io/changes'

type DocumentChanges = Pick<
  ReturnType<typeof createDocumentChanges>,
  'capture' | 'markSaved' | 'release'
>

/**
 * The document's saves on their way: each runs marking the revision it started from saved if it
 * succeeds, releasing it if not, and anyone may wait for those asked for so far to finish. A save
 * takes the document as it is when asked for, except while another tries a new target: it then waits
 * to learn where the document saves, so it never goes to a target a failure takes back.
 */
export function trackDocumentSaves(changes: DocumentChanges) {
  let closed = false
  /** The last save to a new target not yet finished. */
  let retarget: Promise<unknown> | null = null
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

  /** A save still waiting when the document closes does not run: what it would write is let go. */
  async function runUnlessClosed(save: () => Promise<boolean>): Promise<boolean> {
    return closed ? false : trackedSave(save)
  }

  function track(saving: Promise<boolean>): Promise<boolean> {
    savesOnTheirWay.add(saving)
    void saving.catch(() => undefined).finally(() => savesOnTheirWay.delete(saving))
    return saving
  }

  /**
   * Runs a save, once any to a new target finishes, marking the revision it started from saved if
   * it succeeds, releasing it if not.
   */
  function saveAndTrack(save: () => Promise<boolean>): Promise<boolean> {
    return track(
      retarget
        ? Promise.allSettled([retarget]).then(() => runUnlessClosed(save))
        : runUnlessClosed(save)
    )
  }

  /** Runs a save that moves the document to a new target, alone: after those asked for before it. */
  function retargetAndTrack(save: () => Promise<boolean>): Promise<boolean> {
    const saving = track(Promise.allSettled(savesOnTheirWay).then(() => runUnlessClosed(save)))
    retarget = saving
    void saving
      .catch(() => undefined)
      .finally(() => {
        if (retarget === saving) retarget = null
      })
    return saving
  }

  /** Waits until every save asked for so far, and any started meanwhile, has finished. */
  async function whenSavesSettled(): Promise<void> {
    while (savesOnTheirWay.size > 0) await Promise.allSettled(savesOnTheirWay)
  }

  function closeSaves() {
    closed = true
  }

  return { saveAndTrack, retargetAndTrack, whenSavesSettled, closeSaves }
}
