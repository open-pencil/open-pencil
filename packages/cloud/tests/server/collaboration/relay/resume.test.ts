import { describe, expect, test } from 'bun:test'

import {
  connectTestClient,
  memoryStateStore,
  relaySecret,
  relayTicket,
  textOfSyncReply,
  textUpdate,
  until,
  user
} from '#cloud-tests/helpers/relay'
import { RELAY_CLOSE } from '#cloud/contract'
import {
  createCollaborationRelay,
  type CollaborationRelay,
  type CollaborationRelayOptions
} from '#cloud/server'
import { readRelayPeerState, type RelayPeerState } from '#cloud/server/collaboration/relay/resume'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as Y from 'yjs'

import { COLLAB_ACTIONS, RELAY_SERVER_PEER } from '@open-pencil/collab'

const documentId = crypto.randomUUID()

/**
 * A relay over `store` with the production message limit (1 MiB) and room for every peer these
 * tests join, saving at once so a second relay reads what the first kept.
 */
function hubOver(
  store: ReturnType<typeof memoryStateStore>['store'],
  onError: CollaborationRelayOptions['onError'] = () => undefined
) {
  return createCollaborationRelay({
    authSecret: relaySecret,
    store,
    maximumMessageBytes: 1_048_576,
    maximumConnectionsPerRoom: 100,
    persistDelayMs: 0,
    onError
  })
}

/** An editor joined to `hub`, with the state the hub asks its runtime to keep. */
async function joinRemembered(hub: CollaborationRelay, expiresInSeconds?: number) {
  const remembered: { state: RelayPeerState | null } = { state: null }
  const client = connectTestClient((socket) =>
    hub.connect({ ...socket, remember: (state) => (remembered.state = state) })
  )
  client.send({
    type: 'auth',
    token: await relayTicket({
      documentId,
      permission: 'edit',
      principal: user(crypto.randomUUID()),
      expiresInSeconds
    })
  })
  await until(() => client.peerId() !== undefined)
  return { client, remembered }
}

function presence(name: string) {
  const awareness = new awarenessProtocol.Awareness(new Y.Doc())
  awareness.setLocalState({ user: { name } })
  return awarenessProtocol.encodeAwarenessUpdate(awareness, [awareness.clientID])
}

describe('resuming collaboration peers', () => {
  test('keeps what a resumed peer needs, and takes it back without loading the room', async () => {
    const memory = memoryStateStore()
    const first = hubOver(memory.store)
    const alice = await joinRemembered(first)
    const bob = await joinRemembered(first)
    alice.client.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: textUpdate('kept')
    })
    alice.client.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.awareness,
      target: null,
      payload: presence('Alice')
    })
    await until(
      async () => (await memory.store.load({ documentId, roomEpoch: 0 })).updates.length > 0
    )
    const aliceState = readRelayPeerState(alice.remembered.state)
    const bobState = readRelayPeerState(bob.remembered.state)
    expect(aliceState?.peerId).toBe(alice.client.peerId())
    expect(aliceState?.presenceClients).toHaveLength(1)
    if (!aliceState || !bobState) throw new Error('Expected kept peer states')

    // The runtime set the relay aside and wakes a new one; the sockets stayed open.
    let loads = 0
    const woken = hubOver({
      ...memory.store,
      async load(room) {
        loads++
        return memory.store.load(room)
      }
    })
    const resumedAlice = connectTestClient((socket) => woken.resume(socket, aliceState))
    const resumedBob = connectTestClient((socket) => woken.resume(socket, bobState))

    resumedAlice.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.awareness,
      target: null,
      payload: presence('Alice')
    })
    expect(resumedBob.messages(COLLAB_ACTIONS.awareness)).toHaveLength(1)
    expect(resumedBob.messages(COLLAB_ACTIONS.awareness)[0]?.from).toBe(aliceState.peerId)
    expect(loads).toBe(0)

    // Asking the relay for the document loads it, and it holds what was saved before.
    resumedBob.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.syncStep1,
      target: RELAY_SERVER_PEER,
      payload: Y.encodeStateVector(new Y.Doc())
    })
    await until(() => resumedBob.messages(COLLAB_ACTIONS.syncReply).length > 0)
    expect(loads).toBe(1)
    expect(
      textOfSyncReply(resumedBob.messages(COLLAB_ACTIONS.syncReply)[0]?.payload ?? new Uint8Array())
    ).toBe('kept')
    await woken.close()
    await first.close()
  })

  test('folds the log into a snapshot when the last resumed peer leaves', async () => {
    const memory = memoryStateStore()
    const first = hubOver(memory.store)
    const alice = await joinRemembered(first)
    alice.client.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: textUpdate('logged')
    })
    const room = { documentId, roomEpoch: 0 }
    await until(async () => (await memory.store.load(room)).updates.length > 0)
    const aliceState = readRelayPeerState(alice.remembered.state)
    if (!aliceState) throw new Error('Expected a kept peer state')

    // The relay woke for the close alone: nothing loaded the room since.
    const woken = hubOver(memory.store)
    const resumed = connectTestClient((socket) => woken.resume(socket, aliceState))
    resumed.connection.closed()
    await until(async () => (await memory.store.load(room)).updates.length === 0)
    const saved = await memory.store.load(room)
    const document = new Y.Doc()
    Y.applyUpdate(document, saved.snapshot?.update ?? new Uint8Array())
    expect(document.getText('t').toString()).toBe('logged')
    await woken.close()
    await first.close()
  })

  test('closes a peer whose ticket lapsed when it next speaks, instead of sending it edits', async () => {
    const hub = hubOver(memoryStateStore().store)
    const lapsing = await joinRemembered(hub, 1)
    const other = await joinRemembered(hub)
    await Bun.sleep(1100)

    other.client.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.yjsUpdate,
      target: null,
      payload: textUpdate('after expiry')
    })
    expect(lapsing.client.closed?.code).toBe(RELAY_CLOSE.expired)
    expect(lapsing.client.messages(COLLAB_ACTIONS.yjsUpdate)).toHaveLength(0)
    await hub.close()
  })

  test('closes a resumed peer whose ticket lapsed while the relay was set aside', async () => {
    const hub = hubOver(memoryStateStore().store)
    const state: RelayPeerState = {
      peerId: crypto.randomUUID(),
      authorization: {
        roomId: `cloud:${documentId}:0`,
        documentId,
        roomEpoch: 0,
        permission: 'edit',
        treeFormat: 0,
        principal: user('alice'),
        expiresAt: Date.now() - 1
      },
      presenceClients: [],
      toolHost: false
    }
    const resumed = connectTestClient((socket) => hub.resume(socket, state))
    await until(() => resumed.closed !== null)
    expect(resumed.closed?.code).toBe(RELAY_CLOSE.expired)
    await hub.close()
  })

  test('drops a message whose sender’s ticket lapsed while the room loaded', async () => {
    const memory = memoryStateStore()
    let release: (() => void) | undefined
    let loading = false
    const loaded = new Promise<void>((resolve) => {
      release = resolve
    })
    const hub = hubOver({
      ...memory.store,
      async load(room) {
        loading = true
        await loaded
        return memory.store.load(room)
      }
    })
    const state: RelayPeerState = {
      peerId: crypto.randomUUID(),
      authorization: {
        roomId: `cloud:${documentId}:0`,
        documentId,
        roomEpoch: 0,
        permission: 'edit',
        treeFormat: 0,
        principal: user('alice'),
        expiresAt: Date.now() + 500
      },
      presenceClients: [],
      toolHost: false
    }
    const resumed = connectTestClient((socket) => hub.resume(socket, state))
    resumed.send({
      type: 'message',
      namespace: COLLAB_ACTIONS.syncStep1,
      target: RELAY_SERVER_PEER,
      payload: Y.encodeStateVector(new Y.Doc())
    })
    // The message passed the ticket check and started the load; only then does the ticket lapse.
    await until(() => loading)
    expect(resumed.closed).toBeNull()
    await Bun.sleep(Math.max(0, state.authorization.expiresAt - Date.now()) + 20)
    release?.()
    await until(() => resumed.closed !== null)
    expect(resumed.closed?.code).toBe(RELAY_CLOSE.expired)
    expect(resumed.messages(COLLAB_ACTIONS.syncReply)).toHaveLength(0)
    await hub.close()
  })

  test('refuses kept state that is not a peer', () => {
    expect(readRelayPeerState({ peerId: 'not-a-uuid' })).toBeNull()
    expect(readRelayPeerState(null)).toBeNull()
  })

  test('names the refreshed ticket’s document and person when a refresh fails', async () => {
    const memory = memoryStateStore()
    const alice = await joinRemembered(hubOver(memory.store))
    const saved = readRelayPeerState(alice.remembered.state)
    if (!saved) throw new Error('Expected a remembered peer')
    const reports: unknown[] = []
    const second = hubOver(memory.store, (message, _error, ids) => reports.push({ message, ids }))
    const resumed = connectTestClient((socket) =>
      second.resume(
        {
          ...socket,
          remember: () => {
            throw new Error('Attachment too large')
          }
        },
        saved
      )
    )
    const { principal } = saved.authorization
    resumed.send({
      type: 'auth',
      token: await relayTicket({ documentId, permission: 'edit', principal })
    })
    await until(() => reports.length > 0)
    expect(resumed.closed?.code).toBe(RELAY_CLOSE.protocol)
    expect(reports).toEqual([
      {
        message: 'Checking a collaboration ticket failed',
        ids: { documentId, userId: principal.kind === 'user' ? principal.userId : undefined }
      }
    ])
    await second.close()
  })
})

test('a resumed room is held to the format the document records before writes reach it', async () => {
  const memory = memoryStateStore()
  const first = hubOver(memory.store)
  const remembered: { state: RelayPeerState | null } = { state: null }
  const older = connectTestClient((socket) =>
    first.connect({ ...socket, remember: (state) => (remembered.state = state) })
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
  const state = readRelayPeerState(remembered.state)
  if (!state) throw new Error('Expected the kept peer state')

  // A newer build edited the document and left while the older socket was set aside with the relay.
  const woken = createCollaborationRelay({
    authSecret: relaySecret,
    store: memory.store,
    maximumMessageBytes: 1_048_576,
    maximumConnectionsPerRoom: 100,
    persistDelayMs: 0,
    currentRoomFormat: async () => 8
  })
  const resumed = connectTestClient((socket) => woken.resume(socket, state))
  resumed.send({
    type: 'message',
    namespace: COLLAB_ACTIONS.yjsUpdate,
    target: null,
    payload: textUpdate('old format')
  })
  await until(() => resumed.closed !== null)
  expect(resumed.closed?.code).toBe(RELAY_CLOSE.outdated)
  expect((await memory.store.load({ documentId, roomEpoch: 0 })).updates).toEqual([])
  await woken.close()
  await first.close()
})
