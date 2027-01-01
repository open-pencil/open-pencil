import { describe, expect, test } from 'bun:test'

import { roomStateFromSaved } from '#cloud/server/collaboration/relay/state'
import * as Y from 'yjs'

import { decodeRoomUpdate, MAX_COLLAB_MESSAGE_BYTES } from '@open-pencil/collab'

/** A client's document whose edits come out as separate V2 updates. */
function client() {
  const document = new Y.Doc()
  return {
    edit(change: (text: Y.Text) => void) {
      const before = Y.encodeStateVector(document)
      change(document.getText('t'))
      return Y.encodeStateAsUpdateV2(document, before)
    }
  }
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
    const reply = (peer: Y.Doc) => {
      const data = state.syncReply(Y.encodeStateVector(peer))
      const update = decodeRoomUpdate(data, { limit: MAX_COLLAB_MESSAGE_BYTES, compressed: true })
      if (!update) throw new Error('The reply is past the limit')
      Y.applyUpdateV2(peer, update)
      return peer.getText('t').toJSON()
    }
    const bob = new Y.Doc()
    expect(reply(bob)).toBe('hello')
    state.add(alice.edit((text) => text.delete(0, 1)))
    state.add(alice.edit((text) => text.insert(0, 'j')))
    expect(reply(bob)).toBe('jello')
    expect(reply(new Y.Doc())).toBe('jello')
  })
})
