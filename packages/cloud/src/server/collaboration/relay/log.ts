import type { CollaborationRoomIdentity, CollaborationStateStore } from './persistence'
import {
  roomStateFromSaved,
  savedDocument,
  savedUpdates,
  type Compaction,
  type RoomState
} from './state'

/**
 * When a room folds its log into a fresh snapshot: after this many updates or bytes logged, though a
 * large room waits for more bytes (see `LOG_SHARE`).
 */
export type RoomLogLimits = { updates: number; bytes: number }

/**
 * The share of its snapshot a room's log reaches before the log's bytes, or the room closing, fold
 * it. A fold writes the whole room again, so it is never spent on a small change.
 */
const LOG_SHARE = 0.25

/**
 * The snapshot size from which folding a log waits for an editor's copy. Merging a log into its
 * room takes about eight times the room in memory, which a Durable Object has only for smaller ones.
 */
const LARGE_SNAPSHOT_BYTES = 8 * 1024 * 1024
/** How far past its limits the log of a large room grows before it is folded without a copy. */
const LARGE_ROOM_PATIENCE = 2
/** How full, of its limits, the log of a large room is when the relay first asks for a copy. */
const COPY_FROM = 0.5
/** How much fuller it gets before the relay asks again, after a copy the room could not take. */
const COPY_AGAIN_AFTER = 0.25

export type RoomLog = {
  /** Takes a peer's V2 update into the room, for the next save to log. */
  add(update: Uint8Array): void
  /**
   * Saves what the room took since the last save: one merged update in the log, or a snapshot in
   * the log's place once it reaches its limits, as a room with enough logged closes, after a
   * failed save, or after an editor's copy compacted the room. A large room waits longer for its
   * log to fold, and closes without folding it, since an editor's copy may yet spare the merge.
   * Saves run one at a time; a refused one rejects, and the next save writes a snapshot.
   */
  save(options?: { closing?: boolean }): Promise<void>
  /** Whether an editor's copy of the document would spare a large room merging its log soon. */
  wantsCopy(): boolean
  /**
   * Takes an editor's whole document in place of the room's (see `RoomState.compactWith`), for the
   * next save to write as the snapshot. Whether it took it. A room small enough to merge always
   * may, and a large one when `merge` says so. `budget` is the size the copy may grow the room to.
   */
  compactWith(document: Uint8Array, options: { merge: boolean; budget: number }): boolean
}

/**
 * A room's state as its store saved it, its snapshot with the updates logged after it, and the
 * log its saves go to. Each room has one writer, the relay holding it, so sequences only grow.
 */
export async function openRoomLog(
  store: CollaborationStateStore,
  room: CollaborationRoomIdentity,
  limits: RoomLogLimits
): Promise<{ state: RoomState; log: RoomLog }> {
  const saved = await store.load(room)
  const state = roomStateFromSaved(saved.snapshot, saved.updates)

  /** Updates since the last save, which the next one logs. */
  let pending: Uint8Array[] = []
  /** The last sequence a save may have written: an append that failed may still have landed. */
  let sequence = saved.sequence
  let loggedCount = saved.updates.length
  let loggedBytes = saved.updates.reduce((total, update) => total + update.byteLength, 0)
  let snapshotBytes = saved.snapshot?.update.byteLength ?? 0
  /** Set by a failed save, after which only a snapshot is sure to hold the room. */
  let compactNext = false
  /** An editor's copy the room took since the last save, which the next one writes as the snapshot. */
  let copied: Compaction | null = null
  /** How full of its limits the log is when the relay next asks for a copy. */
  let copyFrom = COPY_FROM
  /** The save in flight; the next one waits for it, so two never claim one sequence. */
  let saving: Promise<void> = Promise.resolve()

  /** Whether folding the log means a merge the runtime may not have the memory for. */
  const isCostly = () => !state.merged && snapshotBytes >= LARGE_SNAPSHOT_BYTES
  const byteLimit = () => Math.max(limits.bytes, snapshotBytes * LOG_SHARE)

  async function append(update: Uint8Array) {
    sequence += 1
    await store.append(room, sequence, update)
    loggedCount += 1
    loggedBytes += update.byteLength
  }

  /** Writes `document` as the snapshot, in place of the log through `sequence`. */
  async function fold(document: Uint8Array, through: number) {
    const snapshot = savedDocument(document)
    await store.compact(room, through, snapshot)
    snapshotBytes = snapshot.update.byteLength
    loggedCount = 0
    loggedBytes = 0
    copyFrom = COPY_FROM
  }

  /**
   * Writes an editor's copy as the snapshot. What the copy lacks is logged first, past the
   * sequence the snapshot replaces, so the store holds every edit if either write fails.
   */
  async function writeCopy({ document }: Compaction, left: Uint8Array[]) {
    const through = sequence
    const update = left.length > 0 ? savedUpdates(left) : null
    if (update) await append(update)
    await fold(document, through)
    if (!update) return
    loggedCount = 1
    loggedBytes = update.byteLength
  }

  async function write(closing: boolean) {
    // Updates that arrive while this save is in flight go to the next one, as does a compaction
    // asked for meanwhile; a failed save asks for one again.
    const batch = pending
    const copy = copied
    const patience = isCostly() ? LARGE_ROOM_PATIENCE : 1
    const asked = compactNext || loggedCount >= limits.updates * patience
    pending = []
    copied = null
    compactNext = false
    // The copy and the updates since hold whatever a save that failed before it came did not write.
    if (copy) return writeCopy(copy, batch)
    // The row this save would log, measured as stored, so a large save, such as an editor's whole
    // document on joining an empty room, becomes the snapshot instead of a row every load reads.
    const update = !asked && batch.length > 0 ? savedUpdates(batch) : null
    const unfolded = loggedBytes + (update?.byteLength ?? 0)
    const compact =
      asked ||
      (unfolded > 0 && unfolded >= byteLimit() * patience) ||
      (closing && patience === 1 && unfolded > 0 && unfolded >= snapshotBytes * LOG_SHARE)
    if (compact) await fold(state.encode(), sequence)
    else if (update) await append(update)
  }

  const log: RoomLog = {
    add(update) {
      state.add(update)
      pending.push(update)
    },
    wantsCopy() {
      if (!isCostly() || copied) return false
      return Math.max(loggedCount / limits.updates, loggedBytes / byteLimit()) >= copyFrom
    },
    compactWith(document, { merge, budget }) {
      const taken = state.compactWith(document, { merge: merge || !isCostly(), budget })
      if (!taken) {
        copyFrom = Math.max(copyFrom, loggedCount / limits.updates, loggedBytes / byteLimit())
        copyFrom += COPY_AGAIN_AFTER
        return false
      }
      copied = taken
      pending = taken.left
      return true
    },
    save({ closing = false } = {}) {
      const run = saving.then(() => write(closing))
      saving = run.catch(() => {
        compactNext = true
      })
      return run
    }
  }
  return { state, log }
}
