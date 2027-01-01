import { describe, expect, test } from 'bun:test'

import { memoryStateStore, until } from '#cloud-tests/helpers/relay'
import { openRoomLog, type RoomLog } from '#cloud/server/collaboration/relay/log'
import type { RoomState } from '#cloud/server/collaboration/relay/state'
import * as Y from 'yjs'

const room = { documentId: crypto.randomUUID(), roomEpoch: 0 }
const limits = { updates: 3, bytes: 1 << 20 }
/** How the relay takes a copy that is not there to free deletions, in a room far from its limit. */
const taking = { merge: false, budget: 32 << 20 }

async function openLog(store = memoryStateStore().store, logLimits = limits) {
  return { ...(await openRoomLog(store, room, logLimits)), store }
}

/** An editor's copy of the room, whose edits reach the log as the relay takes a peer's. */
function editor() {
  const document = new Y.Doc()
  const edit = (log: RoomLog, change: (text: Y.Text) => void) => {
    const before = Y.encodeStateVector(document)
    change(document.getText('t'))
    log.add(Y.encodeStateAsUpdateV2(document, before))
  }
  return {
    document,
    type: (log: RoomLog, text: string) => edit(log, (t) => t.insert(t.length, text)),
    edit
  }
}

/** The text a room's state holds. */
function textOf(state: RoomState) {
  const document = new Y.Doc()
  Y.applyUpdateV2(document, state.encode())
  return document.getText('t').toJSON()
}

describe('room log', () => {
  test('logs the updates of one save as one merged update', async () => {
    const { log, store } = await openLog()
    const { type } = editor()
    type(log, 'a')
    type(log, 'b')
    await log.save()
    const saved = await store.load(room)
    expect(saved).toMatchObject({ snapshot: null, sequence: 1 })
    expect(saved.updates).toHaveLength(1)
    // Nothing new to save writes nothing.
    await log.save()
    expect((await store.load(room)).sequence).toBe(1)
  })

  test('folds the log into a snapshot at its limit and as the room closes', async () => {
    const { log, store } = await openLog()
    const { type } = editor()
    for (const text of ['a', 'b', 'c']) {
      type(log, text)
      await log.save()
    }
    type(log, 'd')
    await log.save()
    expect(await store.load(room)).toMatchObject({ updates: [], sequence: 3 })

    type(log, 'e')
    await log.save()
    expect((await store.load(room)).updates).toHaveLength(1)
    await log.save({ closing: true })
    const closed = await store.load(room)
    expect(closed.updates).toEqual([])

    const reopened = await openRoomLog(store, room, limits)
    expect(textOf(reopened.state)).toBe('abcde')
  })

  test('logs a small change to a large room as it closes, without rewriting its snapshot', async () => {
    const { log, store } = await openLog()
    const { type } = editor()
    type(log, 'x'.repeat(10_000))
    await log.save({ closing: true })
    const { snapshot } = await store.load(room)

    const again = await openRoomLog(store, room, limits)
    type(again.log, 'small')
    await again.log.save({ closing: true })
    const saved = await store.load(room)
    expect(saved.snapshot === snapshot).toBe(true)
    expect(saved.updates).toHaveLength(1)

    const reopened = await openRoomLog(store, room, limits)
    expect(textOf(reopened.state)).toEndWith('small')
    type(reopened.log, 'y'.repeat(5_000))
    await reopened.log.save({ closing: true })
    expect((await store.load(room)).updates).toEqual([])
  })

  test('waits for a share of a large snapshot before its logged bytes fold', async () => {
    const { store } = await openLog()
    const byteLimits = { updates: 100, bytes: 100 }
    const opened = await openRoomLog(store, room, byteLimits)
    const { type } = editor()
    type(opened.log, 'x'.repeat(10_000))
    await opened.log.save({ closing: true })
    type(opened.log, 'y'.repeat(500))
    await opened.log.save()
    type(opened.log, 'z')
    await opened.log.save()
    expect((await store.load(room)).updates).toHaveLength(2)
  })

  test('writes a save past the byte limit as the snapshot rather than a log row', async () => {
    const { store } = await openLog()
    const opened = await openRoomLog(store, room, { updates: 100, bytes: 1_000 })
    const { type } = editor()
    type(opened.log, 'a')
    await opened.log.save()
    expect((await store.load(room)).updates).toHaveLength(1)
    // An editor's whole document arriving in one save, as on joining an empty room.
    type(opened.log, 'x'.repeat(10_000))
    await opened.log.save()
    const saved = await store.load(room)
    expect(saved.updates).toEqual([])
    expect(saved.snapshot?.update.byteLength).toBeGreaterThan(10_000)
  })

  test('keeps a refused save for the next one, which writes a snapshot', async () => {
    const memory = memoryStateStore()
    let refuse = true
    const { type } = editor()
    const { log } = await openLog({
      ...memory.store,
      async append(identity, sequence, update) {
        if (refuse) throw new Error('Database unavailable')
        await memory.store.append(identity, sequence, update)
      }
    })
    type(log, 'a')
    await expect(log.save()).rejects.toThrow('Database unavailable')
    refuse = false
    type(log, 'b')
    await log.save()
    const saved = await memory.store.load(room)
    expect(saved.updates).toEqual([])
    expect(saved.snapshot).not.toBeNull()
    expect(textOf((await openRoomLog(memory.store, room, limits)).state)).toBe('ab')
  })

  test('covers an append whose result is unknown, so the next append takes a fresh sequence', async () => {
    const memory = memoryStateStore()
    let lose = true
    const { type } = editor()
    const { log } = await openLog({
      ...memory.store,
      // The row lands, but the answer is lost.
      async append(identity, sequence, update) {
        await memory.store.append(identity, sequence, update)
        if (lose) {
          lose = false
          throw new Error('Connection reset')
        }
      }
    })
    type(log, 'a')
    await expect(log.save()).rejects.toThrow('Connection reset')
    type(log, 'b')
    await log.save()
    type(log, 'c')
    await log.save()
    const saved = await memory.store.load(room)
    expect(saved.sequence).toBe(2)
    expect(saved.updates).toHaveLength(1)
    expect(textOf((await openRoomLog(memory.store, room, limits)).state)).toBe('abc')
  })

  test('runs one save at a time, so two never claim one sequence', async () => {
    const memory = memoryStateStore()
    let release: (() => void) | undefined
    const sequences: number[] = []
    const { type } = editor()
    const { log } = await openLog({
      ...memory.store,
      async append(identity, sequence, update) {
        sequences.push(sequence)
        if (sequence === 1) {
          await new Promise<void>((resolve) => {
            release = resolve
          })
        }
        await memory.store.append(identity, sequence, update)
      }
    })
    type(log, 'a')
    const first = log.save()
    await until(() => release !== undefined)
    // An edit after the first save took its batch, saved while that one is still writing.
    type(log, 'b')
    const second = log.save()
    await Bun.sleep(5)
    expect(sequences).toEqual([1])
    release?.()
    await Promise.all([first, second])
    expect(sequences).toEqual([1, 2])
    const reopened = await openRoomLog(memory.store, room, limits)
    expect(textOf(reopened.state)).toBe('ab')
  })

  test('takes an editor’s smaller copy as its next snapshot, keeping what the copy lacks', async () => {
    const { log, store, state } = await openLog()
    const alice = editor()
    alice.type(log, 'x'.repeat(5_000))
    alice.edit(log, (text) => text.delete(0, 5_000))
    alice.type(log, 'kept')
    // Bob's edit reached the room after Alice's copy was made.
    const bob = editor()
    bob.type(log, '!')
    const copy = Y.encodeStateAsUpdateV2(alice.document)
    const before = state.bytes
    expect(log.compactWith(copy, taking)).toBe(true)
    expect(state.bytes).toBeLessThan(before / 10)
    expect(textOf(state)).toContain('kept')
    expect(textOf(state)).toContain('!')

    // The copy becomes the snapshot, and Bob's edit stays in the log after it.
    await log.save()
    const saved = await store.load(room)
    expect(saved.updates).toHaveLength(1)
    const snapshot = new Y.Doc()
    Y.applyUpdate(snapshot, saved.snapshot?.update ?? new Uint8Array())
    expect(snapshot.getText('t').toJSON()).toBe('kept')
    expect(textOf((await openRoomLog(store, room, limits)).state)).toBe(textOf(state))
  })

  test('keeps every edit when writing an editor’s copy as the snapshot fails', async () => {
    const memory = memoryStateStore()
    let refuse = false
    const { log } = await openLog({
      ...memory.store,
      async compact(identity, sequence, snapshot) {
        if (refuse) throw new Error('Object store unavailable')
        await memory.store.compact(identity, sequence, snapshot)
      }
    })
    const alice = editor()
    alice.type(log, 'a')
    await log.save()
    alice.type(log, 'b')
    const bob = editor()
    bob.type(log, '!')
    refuse = true
    expect(log.compactWith(Y.encodeStateAsUpdateV2(alice.document), taking)).toBe(true)
    await expect(log.save()).rejects.toThrow('Object store unavailable')
    refuse = false
    await log.save()
    const text = textOf((await openRoomLog(memory.store, room, limits)).state)
    expect(text).toContain('ab')
    expect(text).toContain('!')
  })

  describe('of a large room', () => {
    /** A room whose snapshot is too large to merge lightly, opened anew with an editor in step. */
    async function openLarge() {
      const { log, store } = await openLog()
      const alice = editor()
      alice.type(log, 'x'.repeat(9 * 1024 * 1024))
      await log.save()
      return { ...(await openRoomLog(store, room, limits)), store, alice }
    }

    test('saves an editor’s copy without merging, and logs what the copy lacks', async () => {
      const { log, state, store, alice } = await openLarge()
      expect(log.wantsCopy()).toBe(false)
      for (const text of ['a', 'b']) {
        alice.type(log, text)
        await log.save()
      }
      expect(log.wantsCopy()).toBe(true)
      const bob = editor()
      bob.type(log, '!')
      const copy = Y.encodeStateAsUpdateV2(alice.document)
      expect(log.compactWith(copy, taking)).toBe(true)
      expect(state.merged).toBe(false)
      await log.save()
      expect(log.wantsCopy()).toBe(false)
      const saved = await store.load(room)
      expect(saved.snapshot?.update).toEqual(Y.convertUpdateFormatV2ToV1(copy))
      expect(saved.updates).toHaveLength(1)
      const text = textOf((await openRoomLog(store, room, limits)).state)
      expect(text).toContain('xab')
      expect(text).toContain('!')
    })

    test('turns away a copy that lacks a deletion the room holds, and waits before wanting another', async () => {
      const { log, store, alice } = await openLarge()
      const stale = new Y.Doc()
      Y.applyUpdateV2(stale, Y.encodeStateAsUpdateV2(alice.document))
      alice.edit(log, (text) => text.delete(0, 1024 * 1024))
      await log.save({ closing: true })
      const opened = await openRoomLog(store, room, limits)
      // Once the deletion is merged into the room, a copy made before it lacks some of the room.
      opened.state.encode()
      alice.type(opened.log, 'a')
      await opened.log.save()
      expect(opened.log.wantsCopy()).toBe(true)
      expect(opened.log.compactWith(Y.encodeStateAsUpdateV2(stale), taking)).toBe(false)
      expect(opened.log.wantsCopy()).toBe(false)
      expect(opened.state.merged).toBe(false)
      expect(textOf(opened.state) === alice.document.getText('t').toJSON()).toBe(true)
    })

    test('keeps a deletion it loaded from its log when a copy made before it lacks it', async () => {
      const { log, store, alice } = await openLarge()
      const stale = Y.encodeStateAsUpdateV2(alice.document)
      alice.edit(log, (text) => text.delete(0, 1024 * 1024))
      await log.save({ closing: true })
      const opened = await openRoomLog(store, room, limits)
      expect(opened.log.compactWith(stale, taking)).toBe(true)
      await opened.log.save()
      const saved = await store.load(room)
      expect(saved.snapshot?.update).toEqual(Y.convertUpdateFormatV2ToV1(stale))
      expect(saved.updates).toHaveLength(1)
      const text = textOf((await openRoomLog(store, room, limits)).state)
      expect(text === alice.document.getText('t').toJSON()).toBe(true)
    })

    test('keeps its log as it closes, and folds it without a copy only well past its limits', async () => {
      const { log, store, alice } = await openLarge()
      for (let saves = 1; saves <= 2 * limits.updates; saves += 1) {
        alice.type(log, 'a')
        await log.save({ closing: true })
        expect((await store.load(room)).updates).toHaveLength(saves)
      }
      alice.type(log, 'a')
      await log.save()
      expect((await store.load(room)).updates).toEqual([])
    })
  })

  test('keeps its own state when an editor’s copy would not shrink it', async () => {
    const { log, state } = await openLog()
    const alice = editor()
    alice.type(log, 'abc')
    const held = state.encode()
    // A copy holding more than the room, as one with edits still on their way does.
    alice.document.getText('t').insert(3, 'def')
    expect(log.compactWith(Y.encodeStateAsUpdateV2(alice.document), taking)).toBe(false)
    expect(state.encode()).toBe(held)
  })

  test('opens a V2 snapshot with the updates logged after it, and saves it as V1', async () => {
    const memory = memoryStateStore()
    const { log } = await openLog(memory.store)
    const alice = editor()
    alice.type(log, 'a')
    await log.save()
    // A newer server folded the room as V2 before this one took over.
    const update = Y.encodeStateAsUpdateV2(alice.document)
    await memory.store.compact(room, 1, { format: 'v2', update })

    const opened = await openRoomLog(memory.store, room, limits)
    alice.type(opened.log, 'b')
    await opened.log.save()
    const reopened = await openRoomLog(memory.store, room, limits)
    expect((await memory.store.load(room)).updates).toHaveLength(1)
    expect(textOf(reopened.state)).toBe('ab')

    alice.edit(reopened.log, (text) => text.delete(0, 1))
    await reopened.log.save({ closing: true })
    expect((await memory.store.load(room)).snapshot?.format).toBe('v1')
    expect(textOf((await openRoomLog(memory.store, room, limits)).state)).toBe('b')
  })
})
