import { describe, expect, test } from 'bun:test'

import { roomStateFromSaved, type RoomState } from '#cloud/server/collaboration/relay/state'
import * as Y from 'yjs'

import { decodeRoomUpdate, MAX_COLLAB_MESSAGE_BYTES } from '@open-pencil/collab'

/** A client's document whose edits come out as separate V2 updates. */
function client() {
  const document = new Y.Doc()
  return {
    document,
    edit(change: (text: Y.Text) => void) {
      const before = Y.encodeStateVector(document)
      change(document.getText('t'))
      return Y.encodeStateAsUpdateV2(document, before)
    }
  }
}

/** The state vector of a peer that holds nothing. */
const NOTHING = Y.encodeStateVector(new Map())

function inflated(reply: Uint8Array): Uint8Array {
  const update = decodeRoomUpdate(reply, { limit: MAX_COLLAB_MESSAGE_BYTES, compressed: true })
  if (!update) throw new Error('The reply is past the limit')
  return update
}

/** Brings `peer` what the room holds in the order the relay sends it, and gives its text. */
function sync(state: RoomState, peer: Y.Doc): string {
  const { latest, reply } = state.syncReply(Y.encodeStateVector(peer))
  if (latest) Y.applyUpdateV2(peer, latest)
  Y.applyUpdateV2(peer, inflated(reply))
  return peer.getText('t').toJSON()
}

describe('room state', () => {
  test('knows deletions of what a gap left out from those of what it holds', () => {
    const state = roomStateFromSaved(null, [])
    const alice = client()
    const first = alice.edit((text) => text.insert(0, 'ab'))
    const second = alice.edit((text) => text.insert(2, 'cd'))
    // Only Alice's later edit reached the room, so it holds none of her text without a gap.
    state.add(second)
    const deletion = alice.edit((text) => text.delete(3, 1))
    expect(state.read(deletion)).toEqual({ adds: false, deletes: true })
    expect(state.deletesOnlyHeld(deletion)).toBe(false)
    // Once the gap is filled, the room holds everything the deletion names.
    state.add(first)
    expect(state.deletesOnlyHeld(deletion)).toBe(true)
  })

  test('turns away an update cut short before its deletions', () => {
    const state = roomStateFromSaved(null, [])
    const update = client().edit((text) => text.insert(0, 'hello'))
    expect(state.read(update)).toEqual({ adds: true, deletes: false })
    expect(state.read(update.subarray(0, -1))).toBeNull()
  })

  test('sends a new peer all it holds, and a returning one what it missed, deletions included', () => {
    const state = roomStateFromSaved(null, [])
    const alice = client()
    state.add(alice.edit((text) => text.insert(0, 'hello')))
    const bob = new Y.Doc()
    expect(sync(state, bob)).toBe('hello')
    state.add(alice.edit((text) => text.delete(0, 1)))
    state.add(alice.edit((text) => text.insert(0, 'j')))
    expect(sync(state, bob)).toBe('jello')
    expect(sync(state, new Y.Doc())).toBe('jello')
  })

  test('sends edits small beside the room apart from it, leaving the room as it was saved', () => {
    const alice = client()
    const snapshot = alice.edit((text) => text.insert(0, 'long ago '.repeat(40)))
    const state = roomStateFromSaved({ format: 'v2', update: snapshot }, [])
    expect(state.syncReply(NOTHING).latest).toBeNull()

    const first = alice.edit((text) => text.insert(0, 'a'))
    const second = alice.edit((text) => text.insert(1, 'b'))
    state.add(first)
    state.add(second)
    const { latest, reply } = state.syncReply(NOTHING)
    expect(latest).toEqual(Y.mergeUpdatesV2([first, second]))
    expect(inflated(reply)).toEqual(snapshot)
    expect(state.stateVector()).toEqual(Y.encodeStateVector(alice.document))

    // Edits that are no longer small beside the room are merged into it.
    state.add(alice.edit((text) => text.insert(0, 'lately '.repeat(40))))
    expect(state.syncReply(NOTHING).latest).toBeNull()
    expect(sync(state, new Y.Doc())).toBe(alice.document.getText('t').toJSON())
  })

  test.each(['v1', 'v2'] as const)('opens a room saved as %s without merging its log', (format) => {
    const alice = client()
    const saved = alice.edit((text) => text.insert(0, 'long ago '.repeat(40)))
    const logged = [
      alice.edit((text) => text.insert(0, 'ab')),
      alice.edit((text) => text.delete(1, 1))
    ]
    const update = format === 'v1' ? Y.convertUpdateFormatV2ToV1(saved) : saved
    const state = roomStateFromSaved(
      { format, update },
      logged.map((edit) => Y.convertUpdateFormatV2ToV1(edit))
    )
    expect(state.merged).toBe(false)
    expect(state.stateVector()).toEqual(Y.encodeStateVector(alice.document))

    const { latest, reply } = state.syncReply(NOTHING)
    expect(latest).toEqual(Y.mergeUpdatesV2(logged))
    expect(inflated(reply)).toEqual(saved)
    expect(state.merged).toBe(false)
    expect(sync(state, new Y.Doc())).toBe(alice.document.getText('t').toJSON())
  })

  test('asks for what a gap in the latest edits left out, and no longer once it is filled', () => {
    const alice = client()
    const snapshot = alice.edit((text) => text.insert(0, 'long ago '.repeat(40)))
    const state = roomStateFromSaved({ format: 'v2', update: snapshot }, [])
    const before = state.stateVector()
    const missed = alice.edit((text) => text.insert(0, 'a'))
    state.add(alice.edit((text) => text.insert(0, 'b')))
    expect(state.stateVector()).toEqual(before)
    state.add(missed)
    expect(state.stateVector()).toEqual(Y.encodeStateVector(alice.document))
    expect(sync(state, new Y.Doc())).toBe(alice.document.getText('t').toJSON())
  })

  test('answers in one part while the room misses what its edits build on', () => {
    const snapshot = client().edit((text) => text.insert(0, 'long ago '.repeat(40)))
    const alice = client()
    const bob = client()
    const first = alice.edit((text) => text.insert(0, 'a'))
    Y.applyUpdateV2(bob.document, first)
    // Bob's first edit follows none of his own, so only what it names shows that Alice's is missing.
    const second = bob.edit((text) => text.insert(1, 'b'))
    const third = bob.edit((text) => text.insert(2, 'c'))

    const edited = roomStateFromSaved({ format: 'v2', update: snapshot }, [])
    edited.add(second)
    expect(edited.syncReply(NOTHING).latest).toBeNull()

    const saved = Y.mergeUpdatesV2([snapshot, second])
    const state = roomStateFromSaved({ format: 'v2', update: saved }, [])
    state.add(third)
    expect(state.syncReply(NOTHING).latest).toBeNull()

    // Once the missing edit is merged in, later ones travel apart from the room again.
    state.add(first)
    expect(state.syncReply(NOTHING).latest).toBeNull()
    state.add(bob.edit((text) => text.insert(3, 'd')))
    expect(state.syncReply(NOTHING).latest).not.toBeNull()
  })

  test('brings a returning peer edits that reached the room and the peer out of order', () => {
    const [alice, bob] = [client(), client()]
    alice.document.clientID = 1
    bob.document.clientID = 2
    const write = (
      writer: typeof alice,
      digit: string,
      received: Uint8Array[],
      position: number
    ) => {
      for (const update of received) Y.applyUpdateV2(writer.document, update)
      return writer.edit((text) => text.insert(position, digit))
    }
    const zero = write(alice, '0', [], 0)
    const one = write(alice, '1', [], 0)
    const two = write(bob, '2', [zero], 1)
    const three = write(bob, '3', [zero, one], 0)
    const four = write(alice, '4', [two, three], 0)
    const five = write(alice, '5', [zero, two, four], 4)

    const other = new Y.Doc()
    other.getText('other').insert(0, 'long ago '.repeat(400))
    const update = Y.mergeUpdatesV2([Y.encodeStateAsUpdateV2(other), one, four])
    const state = roomStateFromSaved({ format: 'v2', update }, [])
    state.add(two)
    state.add(five)
    const peer = new Y.Doc()
    Y.applyUpdateV2(peer, zero)
    Y.applyUpdateV2(peer, three)
    expect(sync(state, peer)).toBe('431052')
  })

  test('takes a copy that grows it only within the budget, counting what the copy lacks', () => {
    const [alice, bob] = [client(), client()]
    const snapshot = alice.edit((text) => text.insert(0, 'a'.repeat(1_000)))
    const state = roomStateFromSaved({ format: 'v2', update: snapshot }, [])
    const late = bob.edit((text) => text.insert(0, 'b'.repeat(4_000)))
    state.add(late)
    const { bytes } = state
    // Alice's copy holds edits still on their way, and fits the smaller budget without Bob's.
    alice.edit((text) => text.insert(0, 'c'.repeat(6_000)))
    const copy = Y.encodeStateAsUpdateV2(alice.document)
    expect(copy.byteLength).toBeLessThan(8_000)
    expect(state.compactWith(copy, { merge: false, budget: 8_000 })).toBeNull()
    expect(state.bytes).toBe(bytes)
    const taken = state.compactWith(copy, { merge: false, budget: 12_000 })
    expect(taken).toEqual({ document: copy, left: [late] })
    expect(state.bytes).toBe(copy.byteLength + late.byteLength)
  })
})
