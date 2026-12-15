import { useSessionStorage } from '@vueuse/core'
import { ref } from 'vue'

import { recoverySessionId } from '@/app/document/recovery/session'
import { listRecoverySnapshots, restoreRecoverySnapshot } from '@/app/tabs'
import { IS_BROWSER } from '@/constants'

/**
 * This browser tab's recovery session as its page froze, which the tab keeps across the reload a
 * discard makes, as it keeps all its session storage.
 */
const frozenSession = IS_BROWSER
  ? // Written at once: a frozen page runs no later task, so a deferred write would never land.
    useSessionStorage<string | null>('open-pencil:frozen-session', null, { flush: 'sync' })
  : ref<string | null>(null)

/** The page froze in the back: if the browser discards it, the next load reopens its work. */
export function rememberFrozenSession(): void {
  frozenSession.value = recoverySessionId
}

/** The page came back without being discarded, so nothing is left to reopen. */
export function forgetFrozenSession(): void {
  frozenSession.value = null
}

/**
 * After the browser discarded this page in the back, which is not a crash and not the person
 * closing it, reopens the unsaved work the frozen page copied for recovery, as Chrome brings the
 * page itself back. Documents saved to their files or Cloud are left closed.
 */
export async function restoreDiscardedSession(): Promise<void> {
  const session = frozenSession.value
  frozenSession.value = null
  if (!session || Reflect.get(document, 'wasDiscarded') !== true) return
  const snapshots = await listRecoverySnapshots()
  // One copy that cannot be opened leaves the others to open; it stays on Home to recover.
  const failed: unknown[] = []
  for (const snapshot of snapshots) {
    if (snapshot.sessionId !== session) continue
    try {
      await restoreRecoverySnapshot(snapshot.id)
    } catch (error) {
      failed.push(error)
    }
  }
  if (failed.length) throw new AggregateError(failed, 'Some unsaved work could not be reopened')
}
