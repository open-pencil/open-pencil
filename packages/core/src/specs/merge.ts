import { simpleDiffString } from 'lib0/diff'

/**
 * `local`, an edit of `base`, made again on `remote`, another edit of `base` that arrived while
 * `local` was being written: each changed one stretch, and the stretch `local` changed moves by
 * what `remote` inserted or removed before it. Edits of overlapping stretches keep `local`'s, the
 * words typed here.
 */
export function rebaseEdit(base: string, local: string, remote: string): string {
  if (remote === base || local === remote) return local
  if (local === base) return remote
  const mine = simpleDiffString(base, local)
  const theirs = simpleDiffString(base, remote)
  const mineEnd = mine.index + mine.remove
  const theirsEnd = theirs.index + theirs.remove
  let at: number
  if (mineEnd <= theirs.index) at = mine.index
  else if (theirsEnd <= mine.index) at = mine.index + theirs.insert.length - theirs.remove
  else return local
  return remote.slice(0, at) + mine.insert + remote.slice(at + mine.remove)
}
