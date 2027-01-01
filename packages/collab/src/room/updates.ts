import type * as Y from 'yjs'

type UpdateHandler = (update: Uint8Array, origin: unknown) => void

/**
 * Calls back with the updates of the transactions `wants` takes, in the encoding of `event`.
 * Yjs encodes every transaction while anyone listens, and one that brings in a whole document,
 * from a peer or this device's saved copy, takes seconds to encode for a handler that skips it.
 * So this listens only through the transactions wanted. Returns the unsubscribe.
 */
export function followUpdates(
  ydoc: Y.Doc,
  event: 'update' | 'updateV2',
  wants: (origin: unknown) => boolean,
  handler: UpdateHandler
): () => void {
  // Yjs calls this for each transaction in turn, before it encodes that transaction and after it
  // has encoded the one before.
  const beforeEncoding = (transaction: Y.Transaction) => {
    if (wants(transaction.origin)) ydoc.on(event, handler)
    else ydoc.off(event, handler)
  }
  ydoc.on('beforeObserverCalls', beforeEncoding)
  return () => {
    ydoc.off('beforeObserverCalls', beforeEncoding)
    ydoc.off(event, handler)
  }
}
