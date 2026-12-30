import { watch, type WatchHandle } from 'vue'

import {
  RECOVERY_COPY_TIMING,
  recoveryCopyDelay,
  recoveryCopySpacingLeft,
  type RecoveryCopyCost,
  type RecoveryCopyTiming
} from '@/app/document/recovery/schedule'
import { recoverySessionId } from '@/app/document/recovery/session'
import { getRecoveryStore } from '@/app/document/recovery/store'
import type { RecoverySource, RecoveryStore } from '@/app/document/recovery/types'
import { createCanvasId } from '@/app/storage/id'

interface DocumentRecoveryOptions {
  state: { documentName: string }
  /** The document's content revision; rendering and layout do not advance it. */
  version: () => number
  /**
   * Counts layout's own changes, such as text measured again once its fonts arrive. A copy made
   * before them is made again, so a reopened copy shows the sizes the document has.
   */
  layoutVersion?: () => number
  buildFigFile: () => Promise<Uint8Array | Blob> | Uint8Array | Blob
  /** The copy's Home card cover, drawn with the document as `buildFigFile` writes it. */
  buildCover?: () => Uint8Array | null
  /**
   * Whether autosave writes the document's edits to its own source, which then keeps them; a file
   * saved only by hand still needs a recovery copy of what is unsaved.
   */
  autosaves: () => boolean
  /** The file the document is saved to, which a restored copy goes back to; null when none. */
  source?: () => RecoverySource | null
  isEnabled?: () => boolean
  store?: RecoveryStore
  recoveryId?: string
  /** When copies of edits are written; tests shorten it. */
  timing?: RecoveryCopyTiming
  /** The clock copies are timed by, in milliseconds; tests control it. */
  now?: () => number
}

export interface DocumentRecoveryController {
  getRecoveryId(): string
  adoptRecoverySnapshot(id: string): Promise<void>
  persistNow(): Promise<void>
  markProtectedVersion(version: number): Promise<void>
  discardRecovery(): Promise<void>
  disposeRecovery(): void
}

export function createDocumentRecovery({
  state,
  version: currentVersion,
  layoutVersion: currentLayout = () => 0,
  buildFigFile,
  buildCover,
  autosaves,
  source = () => null,
  isEnabled = () => true,
  store = getRecoveryStore(),
  recoveryId = createCanvasId(),
  timing = RECOVERY_COPY_TIMING,
  now: clock = () => performance.now()
}: DocumentRecoveryOptions): DocumentRecoveryController {
  let id = recoveryId
  let protectedVersion = currentVersion()
  let persistedVersion: number | null = null
  /** The layout the last copy was made with. */
  let copiedLayout = currentLayout()
  let requestedVersion = protectedVersion
  let lifecycleGeneration = 0
  let writing: Promise<void> | null = null
  let cleanup: Promise<void> = Promise.resolve()
  let disposed = false
  let lastCopy: RecoveryCopyCost | null = null
  /** When the oldest edit no copy holds yet was made. */
  let pendingSince: number | null = null
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  /** A copy without a cover still keeps the work, so a failed drawing never stops the write. */
  function drawCover(): Uint8Array | null {
    try {
      return buildCover?.() ?? null
    } catch (error) {
      console.warn('[Recovery] Could not draw the cover:', error)
      return null
    }
  }

  /**
   * Whether the copy was made before layout changed what it holds, which no edit counts: a
   * document saved elsewhere, or with no edits, has no copy to keep current.
   */
  function copyBehindLayout(): boolean {
    return persistedVersion !== null && copiedLayout !== currentLayout()
  }

  /** Whether the edits asked for are kept, by a save or a copy, and the copy has the layout. */
  function upToDate(): boolean {
    return requestedVersion === protectedVersion && !copyBehindLayout()
  }

  async function runWrites(generation: number): Promise<void> {
    if (disposed || generation !== lifecycleGeneration || !isEnabled()) return
    if (autosaves() || upToDate()) return
    const version = requestedVersion
    const layout = currentLayout()
    const started = clock()
    const cover = drawCover()
    const bytes = await buildFigFile()
    if (generation !== lifecycleGeneration || autosaves() || !isEnabled()) return
    await store.write({
      id,
      sessionId: recoverySessionId,
      documentName: state.documentName,
      source: source(),
      figBytes: bytes,
      cover
    })
    lastCopy = { started, duration: clock() - started }
    persistedVersion = version
    copiedLayout = layout
    if (generation !== lifecycleGeneration) return
    protectedVersion = version
    if (requestedVersion !== version) await runWrites(generation)
  }

  async function writeCopy(): Promise<void> {
    await cleanup
    if (disposed || autosaves() || !isEnabled()) return
    requestedVersion = currentVersion()
    if (upToDate()) return
    if (!writing) {
      const generation = lifecycleGeneration
      writing = runWrites(generation).finally(() => {
        writing = null
      })
    }
    await writing
  }

  async function persistNow(): Promise<void> {
    const generation = lifecycleGeneration
    await writeCopy()
    // A copy asked for now holds the layout as it is once the copy under way ends, unless a save
    // or a discard has begun since, which a new copy would outlive.
    if (generation === lifecycleGeneration && copyBehindLayout()) await writeCopy()
  }

  /** Writes a copy of the edits once they are due, by `recoveryCopyDelay`. */
  function scheduleCopy() {
    if (disposed) return
    const now = clock()
    pendingSince ??= now
    clearTimeout(copyTimer)
    copyTimer = setTimeout(writeDueCopy, recoveryCopyDelay(now, pendingSince, lastCopy, timing))
  }

  function writeDueCopy() {
    // A copy still being written is timed once it ends, and the next waits as long as it costs.
    if (writing) {
      void writing.then(scheduleCopy, scheduleCopy)
      return
    }
    // A copy that ended after this one was set up may still keep it waiting; the pause in
    // editing it waited for is over, so only that is left.
    const left = recoveryCopySpacingLeft(clock(), lastCopy, timing)
    if (left > 0) {
      copyTimer = setTimeout(writeDueCopy, left)
      return
    }
    pendingSince = null
    void writeCopy().catch((error) => console.warn('[Recovery] Snapshot failed:', error))
  }

  const stopVersionWatch: WatchHandle = watch(currentVersion, scheduleCopy)
  // Layout that changes once a copy is made, or while it is written, gets a copy when one is due.
  const stopLayoutWatch: WatchHandle = watch(currentLayout, () => {
    if (persistedVersion !== null || writing) scheduleCopy()
  })

  // Edits autosave had not written yet stay unsaved once it stops, so they get a copy now rather
  // than at the next edit.
  const stopAutosaveWatch: WatchHandle = watch(autosaves, (autosaving) => {
    if (autosaving) return
    void persistNow().catch((error) => console.warn('[Recovery] Snapshot failed:', error))
  })

  const stopEnabledWatch: WatchHandle = watch(
    isEnabled,
    (enabled) => {
      if (enabled) {
        protectedVersion = currentVersion()
        requestedVersion = currentVersion()
        return
      }
      const snapshotId = id
      requestedVersion = currentVersion()
      protectedVersion = currentVersion()
      const writeEnded = invalidateActiveWrite()
      const cleanupGeneration = lifecycleGeneration
      cleanup = writeEnded
        .then(async () => {
          await store.remove(snapshotId)
          if (cleanupGeneration === lifecycleGeneration) persistedVersion = null
          return undefined
        })
        .catch((error) => console.warn('[Recovery] Failed to disable recovery:', error))
    },
    { flush: 'sync' }
  )

  /**
   * Makes the copy being written obsolete and waits for it to end. Its failure is left to whoever
   * asked for that copy, so it never stops the removal that follows.
   */
  async function invalidateActiveWrite(): Promise<void> {
    lifecycleGeneration++
    await Promise.all([writing?.catch(() => undefined), cleanup])
  }

  return {
    getRecoveryId: () => id,
    async adoptRecoverySnapshot(nextId) {
      const previousId = id
      await invalidateActiveWrite()
      id = nextId
      // The adopted snapshot holds the document as it is now.
      const version = currentVersion()
      protectedVersion = version
      persistedVersion = version
      requestedVersion = version
      copiedLayout = currentLayout()
      disposed = false
      if (previousId !== nextId) await store.remove(previousId)
    },
    persistNow,
    async markProtectedVersion(version) {
      await invalidateActiveWrite()
      protectedVersion = version
      requestedVersion = currentVersion()
      if (persistedVersion == null || persistedVersion <= version) {
        // Cleared first, so layout that changes during the removal does not write the copy back.
        persistedVersion = null
        await store.remove(id)
      }
      // Completing an older save can interrupt an in-flight copy of newer edits.
      if (
        !autosaves() &&
        isEnabled() &&
        currentVersion() > Math.max(version, persistedVersion ?? version)
      ) {
        scheduleCopy()
      }
    },
    async discardRecovery() {
      await invalidateActiveWrite()
      protectedVersion = currentVersion()
      persistedVersion = null
      requestedVersion = currentVersion()
      await store.remove(id)
    },
    disposeRecovery() {
      disposed = true
      lifecycleGeneration++
      clearTimeout(copyTimer)
      stopVersionWatch()
      stopLayoutWatch()
      stopEnabledWatch()
      stopAutosaveWatch()
    }
  }
}
