import { compact } from 'es-toolkit/array'
import { isPlainObject } from 'es-toolkit/predicate'
import filenamify from 'filenamify/browser'

/**
 * A name segment as a DTCG token name, which cannot hold `{`, `}`, or `.`, nor start with `$`:
 * those characters become `-`. A name that changed keeps its original in OpenPencil's extension.
 */
function tokenSegment(segment: string): string {
  return segment.replaceAll(/[{}.]/g, '-').replace(/^\$+/, '') || 'token'
}

/** `Brand/Primary` as the token path `["Brand", "Primary"]`. */
export function tokenPath(name: string): string[] {
  const segments = compact(name.split('/').map((segment) => segment.trim())).map(tokenSegment)
  return segments.length > 0 ? segments : ['token']
}

/** A token path back as a layer-panel name: `["Brand", "Primary"]` is `Brand/Primary`. */
export function pathName(path: readonly string[]): string {
  return path.filter((segment) => segment !== '$root').join('/')
}

/**
 * How long a name may get, in UTF-16 units. ext4 keeps 255 bytes and a unit takes at most three
 * in UTF-8, so 80 stays under it with room for a ` (2)` or `.tokens.json` added afterwards.
 */
const MAX_FILE_NAME_LENGTH = 80

/** Dots and spaces a name starts with, which would hide the file or climb out of a folder. */
const LEADING_DOTS = /^[.\s]+/

/**
 * A name as a file name every desktop system accepts: separators and characters Windows refuses
 * become `-`, Windows device names such as `CON` and trailing dots are dealt with, and leading
 * dots go, so no name such as `..` reaches outside the export's folder.
 */
export function fileSegment(name: string): string {
  // Leading dots go again after shortening, which can leave a name that starts with its extension.
  const safe = filenamify(name.replace(LEADING_DOTS, '') || 'Untitled', {
    replacement: '-',
    maxLength: MAX_FILE_NAME_LENGTH
  })
  return safe.replace(LEADING_DOTS, '') || 'Untitled'
}

/**
 * The key two file names share when a case-insensitive system, as Windows' and macOS's are by
 * default, takes them for one: decomposed and case-folded, as APFS compares. JavaScript has no
 * case folding; lower, upper, then lower again joins what it joins, such as `ß`, `ẞ`, and `ss`,
 * `ς` and `σ`, or `İ` and `i̇`.
 */
export function fileSegmentKey(name: string): string {
  return name.normalize('NFD').toLowerCase().toUpperCase().toLowerCase().normalize('NFD')
}

/** Where each entry sits in the tree, by key: a path that is also a group's sits at `$root`. */
export interface TokenPlacement<Key> {
  placed: Map<Key, string[]>
  /** Entries whose path another entry already took. */
  duplicates: Key[]
}

/**
 * Places tokens by path. DTCG has no token that is also a group, so a token whose path other
 * tokens extend, such as `Space` beside `Space/Small`, becomes that group's `$root` token.
 */
export function placeTokens<Key>(
  entries: ReadonlyArray<{ key: Key; path: readonly string[] }>
): TokenPlacement<Key> {
  const groups = new Set<string>()
  for (const { path } of entries)
    for (let length = 1; length < path.length; length++)
      groups.add(path.slice(0, length).join('\u0000'))
  const placed = new Map<Key, string[]>()
  const taken = new Set<string>()
  const duplicates: Key[] = []
  for (const { key, path } of entries) {
    const position = groups.has(path.join('\u0000')) ? [...path, '$root'] : [...path]
    const id = position.join('\u0000')
    if (taken.has(id)) {
      duplicates.push(key)
      continue
    }
    taken.add(id)
    placed.set(key, position)
  }
  return { placed, duplicates }
}

/**
 * Sets a group's own entry. A token name such as `__proto__` is a key like any other: assigned,
 * it would set the group's prototype, or, read through, reach `Object.prototype`.
 */
function setOwn(group: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(group, key, { value, enumerable: true, writable: true, configurable: true })
}

/** Nests tokens into groups by their placed paths. */
export function tokenTree(
  tokens: ReadonlyArray<{ path: readonly string[]; token: unknown }>
): Record<string, unknown> {
  const root: Record<string, unknown> = {}
  for (const { path, token } of tokens) {
    let group = root
    for (const segment of path.slice(0, -1)) {
      const next = Object.hasOwn(group, segment) ? group[segment] : undefined
      const child: Record<string, unknown> = isPlainObject(next) ? next : {}
      setOwn(group, segment, child)
      group = child
    }
    setOwn(group, path.at(-1) ?? 'token', token)
  }
  return root
}

/** A `{group.token}` reference to a placed path. */
export function tokenReference(path: readonly string[]): string {
  return `{${path.join('.')}}`
}
