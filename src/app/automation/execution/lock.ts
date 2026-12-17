import type { AutomationTurn } from '@open-pencil/collab/automation'
import { createMutex, type Mutex } from '@open-pencil/std/async'

import type { EditorStore } from '@/app/editor/active-store'

const editLocks = new WeakMap<EditorStore, Mutex>()
const turnWatchers = new WeakMap<AbortSignal, TurnWatcher>()

/** Told when an edit joins its document's line, `queued`, and when its turn comes, `started`. */
type TurnWatcher = (turn: AutomationTurn['type']) => void

/**
 * Tells `onTurn` each time the call that `signal` cancels queues for its document's turn to edit
 * and gets it, so a caller that times the call, as the MCP server does, leaves the wait out.
 */
export function watchDocumentTurns(signal: AbortSignal, onTurn: TurnWatcher): void {
  turnWatchers.set(signal, onTurn)
}

/**
 * Waits for the document's turn to edit and resolves with the function that ends it. Agents'
 * edits (tool calls from any client, and scripts) take turns, since each records everything
 * that changes in the document while it runs. A call cancelled while it waits, such as one its
 * MCP client stopped waiting for, rejects and never edits.
 */
export async function acquireDocumentEdit(
  store: EditorStore,
  signal?: AbortSignal
): Promise<() => void> {
  let lock = editLocks.get(store)
  if (!lock) {
    lock = createMutex()
    editLocks.set(store, lock)
  }
  const onTurn = signal && turnWatchers.get(signal)
  onTurn?.('queued')
  const release = await lock.acquire(signal)
  try {
    onTurn?.('started')
  } catch (error) {
    // The call stops here, so the next edit must not wait on it.
    release()
    throw error
  }
  return release
}
