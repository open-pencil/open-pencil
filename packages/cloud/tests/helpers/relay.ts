import {
  createRelayServerAssembler,
  decodeRelayServerFrame,
  encodeRelayClientFrame,
  relayClientMessages,
  type CollaborationPrincipal,
  type DocumentPermission,
  type RelayClientFrame,
  type RelayServerFrame
} from '#cloud/contract'
import {
  createCollaborationRelay,
  type CollaborationRelay,
  type CollaborationRelayOptions,
  type CollaborationRoomIdentity,
  type CollaborationStateStore,
  type PairingSocket,
  type RelayConnection,
  type RelayPeerState,
  type RelaySocket
} from '#cloud/server'
import { RoomTooLargeError } from '#cloud/server/collaboration/relay/persistence'
import { sumBy } from 'es-toolkit'
import { SignJWT } from 'jose'
import * as Y from 'yjs'

import { decodeRoomUpdate, MAX_COLLAB_MESSAGE_BYTES } from '@open-pencil/collab'

export const relaySecret = 'relay-test-secret-at-least-32-characters'

export type RelayTicketOptions = {
  documentId: string
  permission: DocumentPermission
  principal: CollaborationPrincipal
  roomEpoch?: number
  roomId?: string
  expiresInSeconds?: number
}

export async function relayTicket(options: RelayTicketOptions): Promise<string> {
  const roomEpoch = options.roomEpoch ?? 0
  const issuedAt = Math.floor(Date.now() / 1000)
  return new SignJWT({
    documentId: options.documentId,
    roomId: options.roomId ?? `cloud:${options.documentId}:${roomEpoch}`,
    principal: options.principal,
    permission: options.permission,
    roomEpoch,
    serverEnforcedWrites: true
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + (options.expiresInSeconds ?? 300))
    .sign(new TextEncoder().encode(relaySecret))
}

export function user(userId: string, name = userId): CollaborationPrincipal {
  return { kind: 'user', userId, name, email: `${userId}@example.com` }
}

export function guest(guestId: string, name = guestId): CollaborationPrincipal {
  return { kind: 'guest', guestId, name }
}

/** An in-memory socket that records what the relay sends and how it closed. */
export type TestRelayClient = {
  frames: RelayServerFrame[]
  closed: { code: number; reason: string } | null
  /** What the relay last kept about the peer, as a resumed connection would read it. */
  remembered: RelayPeerState | null
  connection: RelayConnection
  /** Sends the frame in one message, as a peer that never splits frames would. */
  send(frame: RelayClientFrame): void
  /** Sends the frame as the editor does: in fragments once it is large. */
  sendFragmented(frame: RelayClientFrame): void
  /** How many socket messages the relay sent. */
  received: number
  /** The peer ID from the relay's welcome. */
  peerId(): string | undefined
  messages(namespace: string): Extract<RelayServerFrame, { type: 'message' }>[]
}

export function connectTestClient(connect: (socket: RelaySocket) => RelayConnection) {
  const client: Omit<TestRelayClient, 'connection'> = {
    frames: [],
    closed: null,
    remembered: null,
    received: 0,
    send(frame) {
      connection.receive(encodeRelayClientFrame(frame))
    },
    sendFragmented(frame) {
      for (const message of relayClientMessages(frame)) connection.receive(message)
    },
    peerId() {
      const welcome = client.frames.find((frame) => frame.type === 'welcome')
      return welcome?.type === 'welcome' ? welcome.peerId : undefined
    },
    messages(namespace) {
      return client.frames.flatMap((frame) =>
        frame.type === 'message' && frame.namespace === namespace ? [frame] : []
      )
    }
  }
  const assembler = createRelayServerAssembler(() => MAX_COLLAB_MESSAGE_BYTES)
  const connection = connect({
    send(data) {
      client.received++
      const assembled = assembler.push(data)
      const frame = assembled.type === 'frame' ? decodeRelayServerFrame(assembled.data) : null
      if (frame) client.frames.push(frame)
    },
    remember(state) {
      client.remembered = state
    },
    close(code, reason) {
      if (client.closed) return
      client.closed = { code, reason }
      connection.closed()
    }
  })
  return Object.assign(client, { connection })
}

/** Resolves once `condition` holds, yielding to pending work between checks. */
export async function until(
  condition: () => boolean | Promise<boolean>,
  attempts = 200
): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (await condition()) return
    await new Promise((resolve) => {
      setTimeout(resolve, 1)
    })
  }
  throw new Error('Condition was not met')
}

export function memoryStateStore() {
  /** Each room's snapshot, through which sequence it holds, and its logged updates by sequence. */
  const states = new Map<
    string,
    { snapshot: Uint8Array | null; through: number; updates: Map<number, Uint8Array> }
  >()
  const key = (room: CollaborationRoomIdentity) => `${room.documentId}:${room.roomEpoch}`
  const saved = (room: CollaborationRoomIdentity) => {
    const entry = states.get(key(room)) ?? { snapshot: null, through: 0, updates: new Map() }
    states.set(key(room), entry)
    return entry
  }
  const store: CollaborationStateStore = {
    async load(room, { maximumBytes } = {}) {
      const entry = states.get(key(room))
      if (!entry) return { snapshot: null, updates: [], sequence: 0 }
      const sequences = [...entry.updates.keys()].filter((sequence) => sequence > entry.through)
      sequences.sort((a, b) => a - b)
      const bytes =
        (entry.snapshot?.byteLength ?? 0) +
        sumBy(sequences, (sequence) => entry.updates.get(sequence)?.byteLength ?? 0)
      if (maximumBytes !== undefined && bytes > maximumBytes) {
        throw new RoomTooLargeError(room, bytes, maximumBytes)
      }
      return {
        snapshot: entry.snapshot,
        updates: sequences.flatMap((sequence) => entry.updates.get(sequence) ?? []),
        sequence: sequences.at(-1) ?? entry.through
      }
    },
    async append(room, sequence, update) {
      const entry = saved(room)
      if (entry.updates.has(sequence)) throw new Error(`Sequence ${sequence} is taken`)
      entry.updates.set(sequence, update)
    },
    async compact(room, sequence, state) {
      const entry = saved(room)
      entry.snapshot = state
      entry.through = sequence
      for (const logged of entry.updates.keys()) {
        if (logged <= sequence) entry.updates.delete(logged)
      }
    }
  }
  /** Whether the store holds anything for a room. */
  const holds = (room: CollaborationRoomIdentity) => states.has(key(room))
  return { store, states, holds }
}

/** A relay over an in-memory store that saves at once, with whatever a test changes. */
export function startTestRelay(options: Partial<CollaborationRelayOptions> = {}) {
  const state = memoryStateStore()
  const instance = createCollaborationRelay({
    authSecret: relaySecret,
    store: state.store,
    maximumMessageBytes: 1_048_576,
    maximumConnectionsPerRoom: 100,
    persistDelayMs: 0,
    onError: () => undefined,
    ...options
  })
  return { relay: instance, ...state }
}

/** A peer in the room of `documentId`, an editor unless the ticket says otherwise. */
export async function joinTestRelay(
  hub: CollaborationRelay,
  documentId: string,
  ticket: Partial<RelayTicketOptions> = {}
) {
  const client = connectTestClient((socket) => hub.connect(socket))
  client.send({
    type: 'auth',
    token: await relayTicket({
      documentId,
      permission: 'edit',
      principal: user(crypto.randomUUID()),
      ...ticket
    })
  })
  await until(() => client.peerId() !== undefined || client.closed !== null)
  return client
}

/** A V2 update that writes `text` into a document's `t` text. */
export function textUpdate(text: string) {
  const document = new Y.Doc()
  document.getText('t').insert(0, text)
  return Y.encodeStateAsUpdateV2(document)
}

/** The text a sync reply carries, which travels as a compressed V2 update. */
export function textOfSyncReply(reply: Uint8Array) {
  const document = new Y.Doc()
  const update = decodeRoomUpdate(reply, { limit: MAX_COLLAB_MESSAGE_BYTES, compressed: true })
  if (update) Y.applyUpdateV2(document, update)
  return document.getText('t').toString()
}

/** A test client's socket as the agent pairing hub takes it, which keeps no relay peer state. */
export function pairingSocket(socket: RelaySocket): PairingSocket {
  return { send: (data) => socket.send(data), close: (code, reason) => socket.close(code, reason) }
}
