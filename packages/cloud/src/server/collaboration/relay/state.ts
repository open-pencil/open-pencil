import { deflateRawSync } from 'node:zlib'

import * as Y from 'yjs'

import { EDITED_LAYERS_MAP } from '@open-pencil/collab'

import type { RoomSnapshot } from './persistence'

/**
 * A room's document as the relay holds it: encoded V2 updates, never a `Y.Doc`. A document's
 * structures take about ten times its encoded size in memory, so a room of a few megabytes would
 * not fit beside the others a runtime holds; merging and diffing encoded updates works on the bytes
 * as they stream past, in about the memory of their result.
 *
 * Encoded updates keep what a document deletes until something that holds the document collects
 * it: an editor does, so the relay asks one for its copy now and then (`compactWith`).
 */
export type RoomState = {
  /** The encoded size of what the room holds, which only a compaction shrinks. */
  readonly bytes: number
  /** Whether the room is already one update, so `encode` has nothing to merge. */
  readonly merged: boolean
  /**
   * Whether `update` is a V2 update the relay can read, whether it adds structures, and whether it
   * deletes any. The relay reads the whole update once, so one cut short is turned away here
   * rather than failing every merge after it.
   */
  read(update: Uint8Array): { adds: boolean; deletes: boolean } | null
  /**
   * Whether a delete-only update deletes only what the room holds, measured on the merged room:
   * such an update may join a room at its limit, while deletions of what the room never received
   * wait in it and count like any other update.
   */
  deletesOnlyHeld(update: Uint8Array): boolean
  /**
   * Whether all `update` adds is the edit marks an editor records with a deletion: first `true`
   * flags on the edited-layers map, each key once, no more of them than the structures it
   * deletes. Reads only the update.
   */
  addsOnlyDeletionMarks(update: Uint8Array): boolean
  /** Takes a peer's V2 update, which `read` must already have accepted. */
  add(update: Uint8Array): void
  /** Everything the room holds, as one V2 update. */
  encode(): Uint8Array
  /** Which updates the room holds, as a state vector. */
  stateVector(): Uint8Array
  /** What the room holds that a peer with `stateVector` lacks. */
  syncReply(stateVector: Uint8Array): SyncAnswer
  /**
   * Takes an editor's whole document in place of what the room last merged, when the copy holds all
   * of that, deletions included, keeping the updates since that the copy lacks apart. Copies and
   * updates are compared as they stream past, so this needs little memory beside the two documents.
   *
   * A copy that lacks something is turned away unless `merge` allows adding it, which merges the
   * whole room, and then only when that leaves the room smaller. So is one that would grow the room
   * past `budget` bytes, which would leave no space for the next edit. Null when the room did not
   * take the copy; either way nothing the room has is lost.
   */
  compactWith(document: Uint8Array, options: { merge: boolean; budget: number }): Compaction | null
}

/** A room as an editor's copy left it. */
export type Compaction = {
  /** The document the room now holds, but for `left`. */
  document: Uint8Array
  /** The room's updates that `document` lacks. */
  left: Uint8Array[]
}

/**
 * What a peer lacks of a room, in the two parts the relay holds it in: merging them first takes
 * several times the room's size in memory, more than a Durable Object has for a large room.
 */
export type SyncAnswer = {
  /**
   * The room's latest edits as a V2 update, small beside the room, to send before `reply`: Yjs
   * keeps edits that build on structures it lacks until those arrive. Null when `reply` has them,
   * as in a room that misses structures its edits build on: a peer may never apply such edits
   * when they reach it in parts.
   */
  latest: Uint8Array | null
  /** The rest, compressed as sync replies travel. */
  reply: Uint8Array
}

/** The room's state from its saved snapshot and the V1 updates logged after it. */
export function roomStateFromSaved(
  snapshot: RoomSnapshot | null,
  updates: Uint8Array[]
): RoomState {
  if (snapshot?.format === 'v2') {
    // The snapshot is held as it was saved. Converting a room, or merging its log in before
    // something reads it, takes several times the room's size in memory.
    const state = createRoomState(snapshot.update)
    if (updates.length > 0) state.add(Y.convertUpdateFormatV1ToV2(Y.mergeUpdates(updates)))
    return state
  }
  const [first, ...rest] = snapshot ? [snapshot.update, ...updates] : updates
  // A document with nothing in it, made here: a Worker may not make one while its module loads.
  if (!first) return createRoomState(Y.encodeStateAsUpdateV2(new Y.Doc()))
  // One merge first, so the conversion holds one copy of the room beside its result.
  const merged = rest.length === 0 ? first : Y.mergeUpdates([first, ...rest])
  return createRoomState(Y.convertUpdateFormatV1ToV2(merged))
}

/**
 * The share of the room its latest edits may reach before a peer that joins has them merged in: a
 * log of the same share is folded into the snapshot (`log.ts`), which merges them anyway.
 */
const LATEST_SHARE = 0.25

/** How many of each client's structures a room holds, counted from its first without a gap. */
type Clocks = Map<number, number>

/** The number that marks a gap among an encoded update's structures, where others give a type. */
const SKIP_INFO = 10

/**
 * The clocks of a room at `clocks` once it takes `update`, or null when it would still miss
 * something: structures between those it has, or ones they build on. Reads the update as it
 * streams past, without holding its structures.
 */
function clocksWith(clocks: Clocks, update: Uint8Array): Clocks | null {
  let whole = true
  /** The clocks that hold everything the update's structures name as a neighbour or parent. */
  const needed = new Map<number, number>()
  const need = (id: Y.ID) => {
    needed.set(id.client, Math.max(needed.get(id.client) ?? 0, id.clock + 1))
    return id
  }
  class Decoder extends Y.UpdateDecoderV2 {
    override readInfo() {
      const info = super.readInfo()
      if (info === SKIP_INFO) whole = false
      return info
    }
    override readLeftID() {
      return need(super.readLeftID())
    }
    override readRightID() {
      return need(super.readRightID())
    }
  }
  const { from, to } = Y.parseUpdateMetaV2(update, Decoder)
  const next = new Map(clocks)
  for (const [client, end] of to) {
    const known = clocks.get(client) ?? 0
    if ((from.get(client) ?? 0) > known) whole = false
    next.set(client, Math.max(known, end))
  }
  for (const [client, end] of needed) if (end > (next.get(client) ?? 0)) whole = false
  return whole ? next : null
}

/** What an update deletes, as ranges of each client's structures. */
type Deletions = ReturnType<typeof Y.decodeUpdateV2>['ds']['clients']

/** What `update` deletes, and the clocks its structures end at, read as it streams past. */
function readEnds(update: Uint8Array): { to: Clocks; deletions: Deletions } {
  const { to } = Y.parseUpdateMetaV2(update)
  // Cutting away every structure first leaves only the deletions to decode.
  const cut = Y.diffUpdateV2(update, Y.encodeStateVector(to))
  return { to, deletions: Y.decodeUpdateV2(cut).ds.clients }
}

/**
 * Tells whether an update adds nothing to `document`, neither structures nor deletions. Null for a
 * document with a gap, whose clocks do not say what it holds.
 */
function holderOf(document: Uint8Array): ((update: Uint8Array) => boolean) | null {
  const clocks = clocksWith(new Map(), document)
  if (!clocks) return null
  // A document lists each client's deletions in order, with neighbours joined.
  const { deletions } = readEnds(document)
  return (update) => {
    const other = readEnds(update)
    for (const [client, end] of other.to) if (end > (clocks.get(client) ?? 0)) return false
    for (const [client, ranges] of other.deletions) {
      const held = deletions.get(client) ?? []
      let index = 0
      for (const { clock, len } of ranges.toSorted((a, b) => a.clock - b.clock)) {
        let range = held[index]
        while (range && range.clock + range.len < clock + len) {
          index += 1
          range = held[index]
        }
        if (!range || range.clock > clock) return false
      }
    }
    return true
  }
}

export function createRoomState(initial: Uint8Array): RoomState {
  /** The room as of the last merge, and the updates since, merged in only when something reads it. */
  let base = initial
  let recent: Uint8Array[] = []
  let bytes = initial.byteLength
  /** The clocks of `base`, or null past a gap, read once for each merge: every join needs them. */
  let held: { clocks: Clocks | null } | null = null

  function baseClocks(): Clocks | null {
    held ??= { clocks: clocksWith(new Map(), base) }
    return held.clocks
  }

  /**
   * The updates since the last merge as one, apart from the room, with the clocks of both, or null
   * when there are none. They are merged into the room instead once they are no longer small beside
   * it, or when either part has a gap.
   */
  function latest(): { update: Uint8Array; clocks: Clocks } | null {
    const size = recent.reduce((total, update) => total + update.byteLength, 0)
    if (size <= base.byteLength * LATEST_SHARE) {
      if (recent.length > 1) recent = [Y.mergeUpdatesV2(recent)]
      const [update] = recent
      if (!update) return null
      const known = baseClocks()
      const clocks = known && clocksWith(known, update)
      if (clocks) return { update, clocks }
    }
    encode()
    return null
  }

  function replace(next: Uint8Array) {
    base = next
    bytes = next.byteLength
    held = null
  }

  function encode(): Uint8Array {
    if (recent.length > 0) {
      replace(Y.mergeUpdatesV2([base, ...recent]))
      recent = []
    }
    return base
  }

  function stateVector(): Uint8Array {
    const clocks = latest()?.clocks ?? baseClocks()
    return clocks ? Y.encodeStateVector(clocks) : Y.encodeStateVectorFromUpdateV2(base)
  }

  return {
    get bytes() {
      return bytes
    },
    get merged() {
      return recent.length === 0
    },
    read(update) {
      try {
        const { from, to } = Y.parseUpdateMetaV2(update)
        // Reading an update's structures stops short of its deletions. Cutting every structure
        // away reads the whole update and leaves only its deletions: as a V1 update, two zero
        // counts when it has none.
        const deletions = Y.convertUpdateFormatV2ToV1(
          Y.diffUpdateV2(update, Y.encodeStateVector(to))
        )
        return {
          adds: [...to].some(([client, clock]) => from.get(client) !== clock),
          deletes: deletions.byteLength > 2
        }
      } catch {
        return null
      }
    },
    deletesOnlyHeld(update) {
      encode()
      // A state vector counts each client's updates from its first without a gap, so it names
      // only what the room holds.
      const clocks = Y.decodeStateVector(stateVector())
      const { ds } = Y.decodeUpdateV2(update)
      return [...ds.clients].every(([client, deletions]) =>
        deletions.every((deletion) => deletion.clock + deletion.len <= (clocks.get(client) ?? 0))
      )
    },
    addsOnlyDeletionMarks(update) {
      const { structs, ds } = Y.decodeUpdateV2(update)
      const keys = new Set<string>()
      for (const struct of structs) {
        const key = deletionMarkKey(struct)
        if (key === null || keys.has(key)) return false
        keys.add(key)
      }
      let deleted = 0
      for (const deletions of ds.clients.values()) {
        for (const deletion of deletions) deleted += deletion.len
      }
      return keys.size > 0 && keys.size <= deleted
    },
    add(update) {
      recent.push(update)
      bytes += update.byteLength
    },
    encode,
    stateVector,
    syncReply(stateVector) {
      // A peer new to the room lacks all of it: telling what it lacks would read the whole room.
      const isNew = Y.decodeStateVector(stateVector).size === 0
      const lacked = (update: Uint8Array) => (isNew ? update : Y.diffUpdateV2(update, stateVector))
      const edits = latest()
      return { latest: edits && lacked(edits.update), reply: deflateRawSync(lacked(base)) }
    },
    compactWith(document, { merge, budget }) {
      // Without updates to merge in, a copy is worth taking only when it is smaller.
      const useful = recent.length > 0 || document.byteLength < base.byteLength
      const holds = useful ? holderOf(document) : null
      if (holds?.(base)) {
        const left = recent.filter((update) => !holds(update))
        const size = left.reduce((total, update) => total + update.byteLength, document.byteLength)
        if (size <= Math.max(bytes, budget)) {
          replace(document)
          recent = left
          bytes = size
          return { document, left: [...left] }
        }
      }
      if (!merge) return null
      const current = encode()
      if (document.byteLength >= current.byteLength) return null
      const missing = Y.diffUpdateV2(current, Y.encodeStateVectorFromUpdateV2(document))
      const next = Y.mergeUpdatesV2([document, missing])
      if (next.byteLength >= current.byteLength) return null
      replace(next)
      return { document: next, left: [] }
    }
  }
}

/**
 * A room's V2 document as its store saves it. Every server reads V1; one released before V2 snapshots
 * could be read would misread them, so V2 is written only once no deployment rolls back to one.
 */
export const savedDocument = (document: Uint8Array): RoomSnapshot => ({
  format: 'v1',
  update: Y.convertUpdateFormatV2ToV1(document)
})

/** Updates as the room's log keeps them: one V1 update for each save. */
export const savedUpdates = (updates: Uint8Array[]) =>
  Y.convertUpdateFormatV2ToV1(Y.mergeUpdatesV2(updates))

/**
 * The key of an edit mark as an editor first records it: a `true` flag set on the edited-layers
 * map with no earlier entry beside it. A decoded update names a root type by its name, where a
 * document holds the type. Null for any other structure.
 */
function deletionMarkKey(struct: Y.Item | Y.GC | Y.Skip): string | null {
  if (!(struct instanceof Y.Item)) return null
  const parent: unknown = struct.parent
  const key = struct.parentSub
  if (parent !== EDITED_LAYERS_MAP || typeof key !== 'string') return null
  if (struct.origin !== null || struct.rightOrigin !== null) return null
  const content = struct.content
  if (!(content instanceof Y.ContentAny) || content.getContent().length !== 1) return null
  return content.getContent()[0] === true ? key : null
}
