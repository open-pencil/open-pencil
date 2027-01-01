import type { CloudDatabase } from '#cloud/server/db'
import type { ObjectStore } from '#cloud/server/objects'
import { sha256 } from '@noble/hashes/sha2.js'
import { fromUint8Array } from 'js-base64'
import type { Kysely, Transaction } from 'kysely'

export type CollaborationRoomIdentity = {
  documentId: string
  roomEpoch: number
}

/** The Yjs update formats a snapshot may be saved in. */
export type RoomSnapshotFormat = 'v1' | 'v2'

/** A room's whole document as one Yjs update. */
export type RoomSnapshot = { format: RoomSnapshotFormat; update: Uint8Array }

/** A room as the store keeps it: its last snapshot and the updates logged after it. */
export type SavedRoom = {
  snapshot: RoomSnapshot | null
  /** The updates after the snapshot, in the order they were logged, always in the V1 format. */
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
  load(room: CollaborationRoomIdentity): Promise<SavedRoom>
  /**
   * Logs one update; fails when the sequence is already taken. Writes nothing once a restore moved
   * the document past the room's epoch, since that room never opens again.
   */
  append(room: CollaborationRoomIdentity, sequence: number, update: Uint8Array): Promise<void>
  /**
   * Replaces the snapshot with `snapshot`, which holds every update through `sequence`, and drops
   * those updates; running it again leaves the same room. Like `append`, it changes no room of an
   * epoch a restore replaced.
   */
  compact(room: CollaborationRoomIdentity, sequence: number, snapshot: RoomSnapshot): Promise<void>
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

/** A snapshot's format, as its stored file's content type names it. */
const SNAPSHOT_CONTENT_TYPES: Record<RoomSnapshotFormat, string> = {
  v1: 'application/octet-stream',
  v2: 'application/vnd.openpencil.room-v2'
}

/** The format a content type names. One this server does not know fails rather than be misread. */
function snapshotFormat(contentType: string): RoomSnapshotFormat {
  if (contentType === SNAPSHOT_CONTENT_TYPES.v1) return 'v1'
  if (contentType === SNAPSHOT_CONTENT_TYPES.v2) return 'v2'
  throw new Error(`Unknown room snapshot format ${contentType}`)
}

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
    async load(room) {
      const saved = await database
        .selectFrom('documentRoomSnapshot')
        .innerJoin('storageObject', 'storageObject.id', 'documentRoomSnapshot.snapshotObjectId')
        .select([
          'storageObject.objectKey',
          'storageObject.contentType',
          'documentRoomSnapshot.throughSequence'
        ])
        .where('documentRoomSnapshot.documentId', '=', room.documentId)
        .where('documentRoomSnapshot.roomEpoch', '=', room.roomEpoch)
        .executeTakeFirst()
      let snapshot: RoomSnapshot | null = null
      if (saved) {
        const format = snapshotFormat(saved.contentType)
        const update = await objects.read(saved.objectKey)
        if (!update) {
          throw new Error(`The snapshot of room ${room.documentId}:${room.roomEpoch} is missing`)
        }
        snapshot = { format, update }
      }
      const through = saved?.throughSequence ?? 0
      const updates = await database
        .selectFrom('documentRoomUpdate')
        .select(['sequence', 'data'])
        .where('documentId', '=', room.documentId)
        .where('roomEpoch', '=', room.roomEpoch)
        .where('sequence', '>', through)
        .orderBy('sequence')
        .execute()
      return {
        snapshot,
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

    async compact(room, sequence, { format, update }) {
      // The file is recorded before it is written and referenced only once the room points at it,
      // so a compaction that fails anywhere leaves a file nothing refers to, which the object sweep
      // removes; none is ever deleted while a room might still point at it.
      const snapshotObjectId = crypto.randomUUID()
      const objectKey = snapshotKey(room)
      const contentType = SNAPSHOT_CONTENT_TYPES[format]
      const checksum = fromUint8Array(sha256(update))
      await database
        .insertInto('storageObject')
        .values({
          id: snapshotObjectId,
          objectKey,
          checksum,
          byteSize: update.byteLength,
          contentType
        })
        .execute()
      await objects.write({
        key: objectKey,
        bytes: update,
        contentType,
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
