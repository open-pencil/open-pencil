import { diffChars } from 'diff'

/** A change of `base`: its characters from `start` to `end` replaced by `insert`. */
interface Hunk {
  start: number
  end: number
  insert: string
}

/** The separate stretches `edited` changed in `base`, in order. */
function hunks(base: string, edited: string): Hunk[] {
  const found: Hunk[] = []
  let at = 0
  for (const part of diffChars(base, edited)) {
    if (!part.added && !part.removed) {
      at += part.value.length
      continue
    }
    const last = found.at(-1)
    const current = last?.end === at ? last : { start: at, end: at, insert: '' }
    if (current !== last) found.push(current)
    if (part.removed) {
      current.end += part.value.length
      at += part.value.length
    } else current.insert += part.value
  }
  return found
}

/** Whether two changes touch the same characters, or insert at the same place inside one. */
function overlaps(a: Hunk, b: Hunk): boolean {
  if (a.start === a.end && b.start === b.end) return false
  return a.start < b.end && b.start < a.end ? true : a.start === b.start
}

/**
 * `local`, an edit of `base`, made again on `remote`, another edit of `base` that arrived while
 * `local` was being written: each stretch either changed is kept, and where both changed the same
 * characters, `local`'s, the words typed here, wins.
 */
export function rebaseEdit(base: string, local: string, remote: string): string {
  if (remote === base || local === remote) return local
  if (local === base) return remote
  const mine = hunks(base, local)
  const theirs = hunks(base, remote).filter((hunk) => !mine.some((own) => overlaps(own, hunk)))
  // Applied from the end, so each change's offsets into `base` still hold; at one place, the
  // insertion made here comes first.
  const changes = [
    ...mine.map((hunk) => ({ hunk, own: 1 })),
    ...theirs.map((hunk) => ({ hunk, own: 0 }))
  ]
  changes.sort((a, b) => b.hunk.start - a.hunk.start || a.own - b.own)
  let merged = base
  for (const { hunk } of changes)
    merged = merged.slice(0, hunk.start) + hunk.insert + merged.slice(hunk.end)
  return merged
}
