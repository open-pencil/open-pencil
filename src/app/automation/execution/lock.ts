import { createMutex, type Mutex } from '@open-pencil/std/async'

import type { EditorStore } from '@/app/editor/active-store'

const editLocks = new WeakMap<EditorStore, Mutex>()
const turnWatchers = new WeakMap<AbortSignal, () => void>()

/**
 * Tells `onTurn` each time the call that `signal` cancels gets its document's turn to edit, so a
 * caller that times the call, as the MCP server does, times its run rather than its wait.
 */
export function watchDocumentTurns(signal: AbortSignal, onTurn: () => void): void {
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
  const release = await lock.acquire(signal)
  const onTurn = signal && turnWatchers.get(signal)
  try {
    onTurn?.()
  } catch (error) {
    // The call stops here, so the next edit must not wait on it.
    release()
    throw error
  }
  return release
}
