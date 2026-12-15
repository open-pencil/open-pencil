/** Whether a record field holds an index into its message's blobs, as path geometry does. */
export function isBlobIndexField(key: string): boolean {
  return key === 'commandsBlob' || key === 'vectorNetworkBlob' || key === 'dataBlob'
}

/** FNV-1a over the bytes, to find blobs that may hold the same ones. */
function bytesKey(bytes: Uint8Array): number {
  let hash = 0x811c9dc5
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193)
  return hash >>> 0
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * The blobs a message is written with, each set of bytes added once: adding bytes the table
 * already holds gives back their index. Writes that share a table give equal geometry an equal
 * index, whatever order they write it in. The blobs it starts with belong to someone else, such
 * as the archive a patch is written into: it adds after them and never names them.
 */
export class FigBlobTable {
  readonly blobs: Uint8Array[]
  private readonly byKey = new Map<number, number[]>()

  constructor(blobs: Uint8Array[] = []) {
    this.blobs = blobs
  }

  add(bytes: Uint8Array): number {
    const key = bytesKey(bytes)
    const candidates = this.byKey.get(key)
    const found = candidates?.find((index) => sameBytes(this.blobs[index], bytes))
    if (found !== undefined) return found
    const index = this.blobs.push(bytes) - 1
    if (candidates) candidates.push(index)
    else this.byKey.set(key, [index])
    return index
  }
}

type IndexMap = (index: number) => number

/**
 * A copy of a record, or any value in one, with each blob index it holds put through `map`. Every
 * object and array is copied, blob bytes aside, so the caller may change the result freely.
 */
export function mapBlobIndices<T>(value: T, map: IndexMap): T {
  return remap(value, map) as T
}

/**
 * A record, or any value in one, with each blob index it holds put through `map`, sharing what
 * `map` leaves alone: only the objects and arrays on the way to an index it changes are copied,
 * and `value` itself comes back when it changes none. The result must be treated as read only,
 * as `value` is.
 */
export function shareMappedBlobIndices<T>(value: T, map: IndexMap): T {
  return share(value, map) as T
}

function remap(value: unknown, map: IndexMap): unknown {
  if (value instanceof Uint8Array) return value
  if (Array.isArray(value)) return value.map((item) => remap(item, map))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      isBlobIndexField(key) && typeof child === 'number' ? map(child) : remap(child, map)
    ])
  )
}

function share(value: unknown, map: IndexMap): unknown {
  if (value instanceof Uint8Array || !value || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    // Every item is visited, as `map` may note each index it sees, but the copy starts only at the
    // first item that changes.
    let items: unknown[] | undefined
    value.forEach((item, index) => {
      const mapped = share(item, map)
      if (Object.is(mapped, item)) return
      items ??= value.slice()
      items[index] = mapped
    })
    return items ?? value
  }
  let changed: Record<string, unknown> | undefined
  for (const [key, child] of Object.entries(value)) {
    const mapped =
      isBlobIndexField(key) && typeof child === 'number' ? map(child) : share(child, map)
    if (Object.is(mapped, child)) continue
    changed ??= { ...value }
    changed[key] = mapped
  }
  return changed ?? value
}
