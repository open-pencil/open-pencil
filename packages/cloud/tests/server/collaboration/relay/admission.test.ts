import { describe, expect, test } from 'bun:test'

import {
  connectTestClient,
  joinTestRelay,
  relayTicket,
  startTestRelay,
  textOfSyncReply,
  textUpdate,
  until,
  user,
  type RelayTicketOptions
} from '#cloud-tests/helpers/relay'
import { RELAY_CLOSE } from '#cloud/contract'
import { type CollaborationRelay } from '#cloud/server'
import * as Y from 'yjs'

import { COLLAB_ACTIONS, encodeSyncReply, RELAY_SERVER_PEER } from '@open-pencil/collab'

const documentId = crypto.randomUUID()

const join = (hub: CollaborationRelay, ticket: Partial<RelayTicketOptions> = {}) =>
  joinTestRelay(hub, documentId, ticket)
describe('collaboration relay admission', () => {
  test('closes a socket that sends too much before it joins the room', async () => {
    let releaseLimit: (() => void) | undefined
    const { relay: hub } = startTestRelay({
      maximumMessageBytes: 4096,
      async maximumParticipants() {
        await new Promise<void>((resolve) => {
          releaseLimit = resolve
        })
        return 10
      }
    })
    const client = connectTestClient((socket) => hub.connect(socket))
    client.send({
      type: 'auth',
      token: await relayTicket({ documentId, permission: 'edit', principal: user('flooder') })
    })
    await until(() => releaseLimit !== undefined)
    for (let index = 0; index < 4; index++) {
      client.send({
        type: 'message',
        namespace: COLLAB_ACTIONS.yjsUpdate,
        target: null,
        payload: new Uint8Array(2048)
      })
    }
    expect(client.closed?.code).toBe(RELAY_CLOSE.messageTooLarge)
    releaseLimit?.()
  })

  test('holds the editors in a room to the newest format one of them records', async () => {
    const { relay: hub } = startTestRelay()
    const older = await join(hub, { treeFormat: 7 })
    const viewer = await join(hub, { permission: 'view' })
    const newer = await join(hub, { treeFormat: 8, principal: user('newer') })
    // Editors from older builds connect again, with tickets that now only view.
    await until(() => older.closed !== null)
    expect(older.closed?.code).toBe(RELAY_CLOSE.outdated)
    expect(viewer.closed).toBeNull()
    expect(newer.closed).toBeNull()

    // A ticket issued before the newer editor joined no longer edits here.
    const stale = await join(hub, { treeFormat: 7 })
    expect(stale.closed?.code).toBe(RELAY_CLOSE.outdated)
    const unsaid = await join(hub)
    expect(unsaid.closed?.code).toBe(RELAY_CLOSE.outdated)

    // Nor does a refreshed one.
    newer.send({
      type: 'auth',
      token: await relayTicket({
        documentId,
        permission: 'edit',
        principal: user('newer'),
        treeFormat: 7
      })
    })
    await until(() => newer.closed !== null)
    expect(newer.closed?.code).toBe(RELAY_CLOSE.outdated)
    await hub.close()
  })

  test('drops what an editor below the format of the room writes while its socket closes', async () => {
    const { relay: hub } = startTestRelay()
    // A socket that is told to close stays open until the peer answers, as a WebSocket does.
    let closing: number | undefined
    const older = connectTestClient((socket) =>
      hub.connect({
        ...socket,
        close: (code) => {
          closing = code
        }
      })
    )
    older.send({
      type: 'auth',
      token: await relayTicket({
        documentId,
        permission: 'edit',
        principal: user('older'),
        treeFormat: 7
      })
    })
    await until(() => older.peerId() !== undefined)
    const newer = await join(hub, { treeFormat: 8 })
    expect(closing).toBe(RELAY_CLOSE.outdated)
    older.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: textUpdate('old format')
    })

    expect(newer.messages(COLLAB_ACTIONS.yjsUpdate)).toEqual([])
    const reader = await join(hub, { permission: 'view' })
    reader.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.syncStep1,
      target: RELAY_SERVER_PEER,
      payload: Y.encodeStateVector(new Y.Doc())
    })
    await until(() => reader.messages(COLLAB_ACTIONS.syncReply).length > 0)
    expect(
      textOfSyncReply(reader.messages(COLLAB_ACTIONS.syncReply)[0]?.payload ?? new Uint8Array())
    ).toBe('')
    await hub.close()
  })

  test('a room opened again holds editors to the format the document records', async () => {
    const { relay: hub } = startTestRelay({ currentRoomFormat: async () => 8 })
    // A ticket issued before a newer build edited the document, still unexpired.
    const stale = await join(hub, { treeFormat: 7 })
    expect(stale.closed?.code).toBe(RELAY_CLOSE.outdated)
    const current = await join(hub, { treeFormat: 8 })
    expect(current.closed).toBeNull()
    const viewer = await join(hub, { permission: 'view' })
    expect(viewer.closed).toBeNull()
    await hub.close()
  })

  test('a room kept open is held to a format the document records later', async () => {
    let recorded = 7
    const { relay: hub } = startTestRelay({ currentRoomFormat: async () => recorded })
    const viewer = await join(hub, { permission: 'view' })
    // A newer build got an edit ticket but has not joined; an older ticket is still unexpired.
    recorded = 8
    const stale = await join(hub, { treeFormat: 7 })
    expect(stale.closed?.code).toBe(RELAY_CLOSE.outdated)
    expect(viewer.closed).toBeNull()
    await hub.close()
  })

  test('a refreshed ticket is held to a format the document records meanwhile', async () => {
    let recorded = 7
    const { relay: hub } = startTestRelay({ currentRoomFormat: async () => recorded })
    const principal = user('older')
    const older = await join(hub, { principal, treeFormat: 7 })
    const token = await relayTicket({ documentId, permission: 'edit', principal, treeFormat: 7 })
    older.send({ type: 'auth', token })
    // A newer build gets an edit ticket and has not joined; the older one is still unexpired.
    recorded = 8
    older.send({ type: 'auth', token })
    await until(() => older.closed !== null)
    expect(older.closed?.code).toBe(RELAY_CLOSE.outdated)
    await hub.close()
  })

  test('a refreshed ticket for a room its document has left ends the connection', async () => {
    let epoch = 0
    const { relay: hub } = startTestRelay({ currentRoomEpoch: async () => epoch })
    for (const permission of ['edit', 'view'] as const) {
      epoch = 0
      const principal = user(permission)
      const peer = await join(hub, { principal, permission })
      const token = await relayTicket({ documentId, permission, principal })
      // Someone lost access, or the document was restored, as this ticket was decided.
      epoch = 1
      peer.send({ type: 'auth', token })
      await until(() => peer.closed !== null)
      expect(peer.closed?.code).toBe(RELAY_CLOSE.restored)
    }
    await hub.close()
  })

  test('drops what a peer sent behind a refused refresh while its socket closes', async () => {
    let epoch = 0
    const { relay: hub } = startTestRelay({ currentRoomEpoch: async () => epoch })
    const reader = await join(hub, { permission: 'view' })
    const update = {
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: textUpdate('after removal')
    } as const
    const principal = user('removed')
    const refusals = [
      { ticket: { principal }, code: RELAY_CLOSE.restored },
      { ticket: { principal: user('someone else') }, code: RELAY_CLOSE.unauthorized },
      { ticket: { principal, expiresInSeconds: -60 }, code: RELAY_CLOSE.unauthorized }
    ]
    for (const { ticket, code } of refusals) {
      epoch = 0
      // A socket that is told to close stays open until the peer answers, as a WebSocket does.
      let closing: number | undefined
      const peer = connectTestClient((socket) =>
        hub.connect({
          ...socket,
          close: (sent) => {
            closing ??= sent
          }
        })
      )
      const valid = { documentId, permission: 'edit', principal } as const
      peer.send({ type: 'auth', token: await relayTicket(valid) })
      await until(() => peer.peerId() !== undefined)
      const token = await relayTicket({ ...valid, ...ticket })
      epoch = 1
      peer.send({ type: 'auth', token })
      peer.send(update)
      await until(() => closing !== undefined)
      peer.send(update)
      // The others are told it left at once, which follows anything it sent before.
      await until(() =>
        reader.frames.some((frame) => frame.type === 'leave' && frame.peerId === peer.peerId())
      )
      expect(closing).toBe(code)
      expect(reader.messages(COLLAB_ACTIONS.yjsUpdate)).toEqual([])
    }
    await hub.close()
  })

  test('a refreshed ticket for a document deleted meanwhile ends the connection', async () => {
    let epoch: number | null = 0
    const { relay: hub } = startTestRelay({ currentRoomEpoch: async () => epoch })
    const principal = user('editor')
    const editor = await join(hub, { principal })
    const token = await relayTicket({ documentId, permission: 'edit', principal })
    epoch = null
    editor.send({ type: 'auth', token })
    await until(() => editor.closed !== null)
    expect(editor.closed?.code).toBe(RELAY_CLOSE.unauthorized)
    await hub.close()
  })

  test('a refreshed ticket keeps its peer when the room of the document cannot be read', async () => {
    let readable = true
    let failed = 0
    const { relay: hub } = startTestRelay({
      currentRoomEpoch: async () => {
        if (readable) return 0
        failed++
        throw new Error('Database unavailable')
      }
    })
    const principal = user('editor')
    const editor = await join(hub, { principal })
    readable = false
    editor.send({
      type: 'auth',
      token: await relayTicket({ documentId, permission: 'view', principal })
    })
    await until(() => editor.remembered?.authorization.permission === 'view')
    expect([failed, editor.closed]).toEqual([1, null])
    await hub.close()
  })

  test('a refreshed ticket keeps its editor when the recorded format cannot be read', async () => {
    let readable = true
    let failed = 0
    const { relay: hub } = startTestRelay({
      currentRoomFormat: async () => {
        if (readable) return 7
        failed++
        throw new Error('Database unavailable')
      }
    })
    const principal = user('editor')
    const editor = await join(hub, { principal, treeFormat: 7 })
    const reader = await join(hub, { permission: 'view' })
    readable = false
    editor.send({
      type: 'auth',
      token: await relayTicket({ documentId, permission: 'edit', principal, treeFormat: 7 })
    })
    editor.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: textUpdate('kept')
    })
    await until(() => reader.messages(COLLAB_ACTIONS.yjsUpdate).length > 0)
    expect([failed, editor.closed]).toEqual([1, null])
    await hub.close()
  })

  test('refuses sockets without a valid ticket for the room', async () => {
    const { relay: hub } = startTestRelay({ authTimeoutMs: 5 })
    const silent = connectTestClient((socket) => hub.connect(socket))
    await until(() => silent.closed !== null)
    expect(silent.closed?.code).toBe(RELAY_CLOSE.unauthorized)

    const forged = connectTestClient((socket) => hub.connect(socket))
    forged.send({ type: 'auth', token: 'not-a-ticket' })
    await until(() => forged.closed !== null)
    expect(forged.closed?.code).toBe(RELAY_CLOSE.unauthorized)

    const elsewhere = await join(hub, { roomId: `cloud:${crypto.randomUUID()}:0` })
    expect(elsewhere.closed?.code).toBe(RELAY_CLOSE.unauthorized)

    const early = connectTestClient((socket) => hub.connect(socket))
    early.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: textUpdate('x')
    })
    expect(early.closed?.code).toBe(RELAY_CLOSE.unauthorized)
  })

  test('a relay for one document refuses tickets for another', async () => {
    const { relay: hub } = startTestRelay({ documentId })
    const stranger = await joinTestRelay(hub, crypto.randomUUID())
    expect(stranger.closed?.code).toBe(RELAY_CLOSE.unauthorized)
    expect((await join(hub)).closed).toBeNull()
  })

  test('keeps a peer that refreshes its ticket and closes one that changes identity', async () => {
    const { relay: hub } = startTestRelay()
    const principal = user('alice')
    const alice = await join(hub, { principal })
    alice.send({
      type: 'auth',
      token: await relayTicket({ documentId, permission: 'view', principal })
    })
    await until(() => alice.closed === null)
    alice.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: textUpdate('x')
    })
    const bob = await join(hub)
    expect(bob.messages(COLLAB_ACTIONS.yjsUpdate)).toEqual([])

    alice.send({
      type: 'auth',
      token: await relayTicket({ documentId, permission: 'edit', principal: user('mallory') })
    })
    await until(() => alice.closed !== null)
    expect(alice.closed?.code).toBe(RELAY_CLOSE.unauthorized)
  })

  test('enforces room capacity, participant limits, and message size', async () => {
    const full = startTestRelay({ maximumConnectionsPerRoom: 1 })
    await join(full.relay)
    expect((await join(full.relay)).closed?.code).toBe(RELAY_CLOSE.roomFull)

    const limited = startTestRelay({ maximumParticipants: async () => 1 })
    await join(limited.relay)
    expect((await join(limited.relay)).closed?.code).toBe(RELAY_CLOSE.roomFull)

    const small = startTestRelay({ maximumMessageBytes: 4_096 })
    const alice = await join(small.relay)
    alice.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: new Uint8Array(8_192)
    })
    expect(alice.closed?.code).toBe(RELAY_CLOSE.messageTooLarge)
  })

  test('turns away an editor whose update would grow the room past its limit', async () => {
    const { relay: hub } = startTestRelay({ maximumRoomBytes: 4_096 })
    const alice = await join(hub)
    const send = () =>
      alice.send({
        type: 'message',
        namespace: COLLAB_ACTIONS.yjsUpdate,
        target: null,
        payload: textUpdate('x'.repeat(1_000))
      })
    for (let index = 0; index < 4; index++) send()
    expect(alice.closed).toBeNull()
    send()
    expect(alice.closed?.code).toBe(RELAY_CLOSE.messageTooLarge)

    const bob = await join(hub, { permission: 'view' })
    bob.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.syncStep1,
      target: RELAY_SERVER_PEER,
      payload: Y.encodeStateVector(new Y.Doc())
    })
    const [reply] = bob.messages(COLLAB_ACTIONS.syncReply)
    expect(textOfSyncReply(reply?.payload ?? new Uint8Array())).toHaveLength(4_000)
  })

  test('frees a full room once an editor’s copy compacts what it deleted', async () => {
    const editor = new Y.Doc()
    const text = editor.getText('t')
    const change = (edit: () => void) => {
      const before = Y.encodeStateVector(editor)
      edit()
      return Y.encodeStateAsUpdateV2(editor, before)
    }
    const inserts = [1, 2, 3].map(() => change(() => text.insert(0, 'x'.repeat(1_200))))
    const deletion = change(() => text.delete(0, text.length))
    const full = inserts.reduce((total, update) => total + update.byteLength, 0)
    const { relay: hub } = startTestRelay({ maximumRoomBytes: full })
    const alice = await join(hub)
    let answered = 0
    // Alice answers what the relay asks as an editor does: with what she holds that it lacks.
    const answer = (holding: Y.Doc) => {
      for (const request of alice.messages(COLLAB_ACTIONS.syncStep1).slice(answered)) {
        answered++
        alice.send({
          type: 'message',
          namespace: COLLAB_ACTIONS.syncReply,
          target: RELAY_SERVER_PEER,
          payload: encodeSyncReply(holding, request.payload)
        })
      }
    }
    // She joins holding nothing, and sends her edits after.
    answer(new Y.Doc())
    const send = (payload: Uint8Array) =>
      alice.send({ type: 'message', namespace: COLLAB_ACTIONS.yjsUpdate, target: null, payload })
    for (const insert of inserts) send(insert)
    // Deleting what the room holds adds nothing, so it goes through however full the room is.
    send(deletion)
    expect(alice.closed).toBeNull()
    // The full room asked Alice for her whole copy, which no longer holds what she deleted.
    expect(alice.messages(COLLAB_ACTIONS.syncStep1)).toHaveLength(2)
    answer(editor)
    send(change(() => text.insert(0, 'y'.repeat(1_200))))
    expect(alice.closed).toBeNull()

    const bob = await join(hub, { permission: 'view' })
    bob.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.syncStep1,
      target: RELAY_SERVER_PEER,
      payload: Y.encodeStateVector(new Y.Doc())
    })
    const [reply] = bob.messages(COLLAB_ACTIONS.syncReply)
    expect(textOfSyncReply(reply?.payload ?? new Uint8Array())).toBe('y'.repeat(1_200))
  })

  test('counts deletions of what the room never received against its limit', async () => {
    const { relay: hub } = startTestRelay({ maximumRoomBytes: 512 })
    const alice = await join(hub)
    // A document the room never saw: deleting from it leaves deletions the room must keep.
    const ghost = new Y.Doc()
    const text = ghost.getText('t')
    text.insert(0, 'x'.repeat(1_000))
    for (let sent = 0; sent < 500 && alice.closed === null; sent++) {
      // Every other character, so no two deletions join into one range.
      text.delete(sent, 1)
      // Everything the ghost deleted, and none of its content.
      const deletions = Y.diffUpdateV2(Y.encodeStateAsUpdateV2(ghost), Y.encodeStateVector(ghost))
      alice.send({
        type: 'message',
        namespace: COLLAB_ACTIONS.yjsUpdate,
        target: null,
        payload: deletions
      })
    }
    expect(alice.closed?.code).toBe(RELAY_CLOSE.messageTooLarge)
  })

  test('closes a peer whose update is cut short before its deletions', async () => {
    const { relay: hub } = startTestRelay()
    const alice = await join(hub)
    const update = textUpdate('hello')
    alice.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: update.subarray(0, -1)
    })
    expect(alice.closed?.code).toBe(RELAY_CLOSE.protocol)
  })

  test('closes peers that send malformed document updates', async () => {
    const { relay: hub } = startTestRelay()
    const alice = await join(hub)
    alice.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: new Uint8Array([255, 255, 255])
    })
    expect(alice.closed?.code).toBe(RELAY_CLOSE.protocol)
  })
})
