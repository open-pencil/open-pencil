import type { CloudDatabase } from '#cloud/server/db'
import type { ObjectStore } from '#cloud/server/objects'
import { sha256 } from '@noble/hashes/sha2.js'
import { fromUint8Array } from 'js-base64'
import type { Kysely, Transaction } from 'kysely'

export type CollaborationRoomIdentity = {
  documentId: string
  roomEpoch: number
}

/** A room as the store keeps it: its last snapshot and the updates logged after it. */
export type SavedRoom = {
  snapshot: Uint8Array | null
  /** The updates after the snapshot, in the order they were logged. */
  updates: Uint8Array[]
  /** The sequence of the last update the snapshot or the log holds; 0 for a new room. */
  sequence: number
}

/**
 * The relay's saved copy of each room's document, by document and collaboration epoch: a snapshot
 * and an append-only log of the updates after it. Each room has one writer, the relay that holds
 * it, so sequences only grow.
 */
export type CollaborationStateStore = {
  /**
   * The room as saved. With `maximumBytes`, a room whose snapshot and log hold more is refused with
   * `RoomTooLargeError` before any of it is read.
   */
  load(room: CollaborationRoomIdentity, options?: { maximumBytes?: number }): Promise<SavedRoom>
  /**
   * Logs one update; fails when the sequence is already taken. Writes nothing once a restore moved
   * the document past the room's epoch, since that room never opens again.
   */
  append(room: CollaborationRoomIdentity, sequence: number, update: Uint8Array): Promise<void>
  /**
   * Replaces the snapshot with `state`, which holds every update through `sequence`, and drops
   * those updates; running it again leaves the same room. Like `append`, it changes no room of an
   * epoch a restore replaced.
   */
  compact(room: CollaborationRoomIdentity, sequence: number, state: Uint8Array): Promise<void>
}

/**
 * A saved room larger than the relay can hold. Reading it would only fail later, after the whole
 * room was transferred, and a peer that is told nothing reconnects and pays that transfer again.
 */
export class RoomTooLargeError extends Error {
  constructor(
    room: CollaborationRoomIdentity,
    readonly bytes: number,
    readonly maximumBytes: number
  ) {
    super(
      `Room ${room.documentId}:${room.roomEpoch} holds ${bytes} saved bytes, more than the ${maximumBytes} a relay holds`
    )
    this.name = 'RoomTooLargeError'
  }
}

/**
 * Whether the document is still at the room's epoch, holding its row so a restore, which advances
 * the epoch and deletes the replaced rooms' rows, waits for this write or this write sees it.
 */
async function holdsEpoch(
  transaction: Transaction<CloudDatabase>,
  room: CollaborationRoomIdentity
): Promise<boolean> {
  const document = await transaction
    .selectFrom('document')
    .select('collaborationEpoch')
    .where('id', '=', room.documentId)
    .forShare()
    .executeTakeFirst()
  return document?.collaborationEpoch === room.roomEpoch
}

/** A snapshot is a Yjs update, as the store hands it back. */
const SNAPSHOT_CONTENT_TYPE = 'application/octet-stream'

/**
 * Where a room's snapshots go. Each compaction writes a new file and points the room at it; the one
 * it replaced is no longer referenced, and the object sweep removes it as it does a deleted
 * revision's file.
 */
function snapshotKey(room: CollaborationRoomIdentity): string {
  return `collaboration/${room.documentId}/${room.roomEpoch}/${crypto.randomUUID()}.yjs`
}

/**
 * A store keeping each room's snapshot as a file in the object store and the updates logged after
 * it in the database, so the database holds only what changed since the last snapshot.
 */
export function createCollaborationStateStore(
  database: Kysely<CloudDatabase>,
  objects: Pick<ObjectStore, 'write' | 'read'>
): CollaborationStateStore {
  return {
    async load(room, { maximumBytes } = {}) {
      const snapshot = await database
        .selectFrom('documentRoomSnapshot')
        .innerJoin('storageObject', 'storageObject.id', 'documentRoomSnapshot.snapshotObjectId')
        .select([
          'storageObject.objectKey',
          'storageObject.byteSize',
          'documentRoomSnapshot.throughSequence'
        ])
        .where('documentRoomSnapshot.documentId', '=', room.documentId)
        .where('documentRoomSnapshot.roomEpoch', '=', room.roomEpoch)
        .executeTakeFirst()
      const through = snapshot?.throughSequence ?? 0
      const logged = database
        .selectFrom('documentRoomUpdate')
        .where('documentId', '=', room.documentId)
        .where('roomEpoch', '=', room.roomEpoch)
        .where('sequence', '>', through)
      if (maximumBytes !== undefined) {
        // Measured where the rows are, so a room too large to hold costs no transfer.
        const { logBytes } = await logged
          .select((eb) =>
            eb.fn
              .coalesce(eb.fn.sum<number>(eb.fn<number>('octet_length', ['data'])), eb.lit(0))
              .as('logBytes')
          )
          .executeTakeFirstOrThrow()
        const bytes = Number(snapshot?.byteSize ?? 0) + Number(logBytes)
        if (bytes > maximumBytes) throw new RoomTooLargeError(room, bytes, maximumBytes)
      }
      const state = snapshot ? await objects.read(snapshot.objectKey) : null
      if (snapshot && !state) {
        throw new Error(`The snapshot of room ${room.documentId}:${room.roomEpoch} is missing`)
      }
      const updates = await logged.select(['sequence', 'data']).orderBy('sequence').execute()
      return {
        snapshot: state,
        updates: updates.map((row) => new Uint8Array(row.data)),
        sequence: updates.at(-1)?.sequence ?? through
      }
    },

    async append(room, sequence, update) {
      await database.transaction().execute(async (transaction) => {
        if (!(await holdsEpoch(transaction, room))) return
        await transaction
          .insertInto('documentRoomUpdate')
          .values({
            documentId: room.documentId,
            roomEpoch: room.roomEpoch,
            sequence,
            data: update
          })
          .execute()
      })
    },

    async compact(room, sequence, state) {
      // The file is recorded before it is written and referenced only once the room points at it,
      // so a compaction that fails anywhere leaves a file nothing refers to, which the object sweep
      // removes; none is ever deleted while a room might still point at it.
      const snapshotObjectId = crypto.randomUUID()
      const objectKey = snapshotKey(room)
      const checksum = fromUint8Array(sha256(state))
      await database
        .insertInto('storageObject')
        .values({
          id: snapshotObjectId,
          objectKey,
          checksum,
          byteSize: state.byteLength,
          contentType: SNAPSHOT_CONTENT_TYPE
        })
        .execute()
      await objects.write({
        key: objectKey,
        bytes: state,
        contentType: SNAPSHOT_CONTENT_TYPE,
        checksum
      })
      await database.transaction().execute(async (transaction) => {
        if (!(await holdsEpoch(transaction, room))) return
        await transaction
          .insertInto('documentRoomSnapshot')
          .values({
            documentId: room.documentId,
            roomEpoch: room.roomEpoch,
            snapshotObjectId,
            throughSequence: sequence,
            updatedAt: new Date()
          })
          .onConflict((conflict) =>
            conflict.columns(['documentId', 'roomEpoch']).doUpdateSet({
              snapshotObjectId,
              throughSequence: sequence,
              updatedAt: new Date()
            })
          )
          .execute()
        await transaction
          .deleteFrom('documentRoomUpdate')
          .where('documentId', '=', room.documentId)
          .where('roomEpoch', '=', room.roomEpoch)
          .where('sequence', '<=', sequence)
          .execute()
      })
    }
  }
}
