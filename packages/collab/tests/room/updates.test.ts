import { describe, expect, test } from 'bun:test'

import { followUpdates } from '#collab/room/updates'
import * as Y from 'yjs'

describe('following a room’s updates', () => {
  test('gives every transaction wanted, one made in answer to a skipped one included', () => {
    const ydoc = new Y.Doc()
    const copy = new Y.Doc()
    const fields = ydoc.getMap<number>('fields')
    // A change made here as a load arrives, in a transaction Yjs runs right after the load's.
    fields.observe((_event, transaction) => {
      if (transaction.origin === 'load') fields.set('answer', 1)
    })
    const origins: unknown[] = []
    const stop = followUpdates(
      ydoc,
      'update',
      (origin) => origin !== 'load',
      (update, origin) => {
        origins.push(origin)
        Y.applyUpdate(copy, update)
      }
    )
    ydoc.transact(() => fields.set('before', 1), 'edit')
    ydoc.transact(() => fields.set('loaded', 1), 'load')
    ydoc.transact(() => fields.set('after', 1), 'edit')
    expect(origins).toHaveLength(3)
    expect(origins).not.toContain('load')
    // Yjs holds back what follows on a change the copy lacks, so it is given the load as it was.
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc))
    expect(copy.getMap('fields').toJSON()).toEqual({ before: 1, loaded: 1, answer: 1, after: 1 })

    stop()
    fields.set('stopped', 1)
    expect(origins).toHaveLength(3)
  })

  test('leaves Yjs nothing to encode for a transaction it skips', () => {
    const ydoc = new Y.Doc()
    followUpdates(
      ydoc,
      'updateV2',
      (origin) => origin !== 'load',
      () => undefined
    )
    let listened: boolean | undefined
    ydoc.on('afterTransactionCleanup', () => {
      listened = ydoc._observers.has('updateV2')
    })
    ydoc.transact(() => ydoc.getMap('fields').set('loaded', 1), 'load')
    expect(listened).toBe(false)
    ydoc.getMap('fields').set('edited', 1)
    expect(listened).toBe(true)
  })
})
