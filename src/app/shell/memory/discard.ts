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
  ? useSessionStorage<string | null>('open-pencil:frozen-session', null)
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
  for (const snapshot of snapshots) {
    if (snapshot.sessionId === session) await restoreRecoverySnapshot(snapshot.id)
  }
}
