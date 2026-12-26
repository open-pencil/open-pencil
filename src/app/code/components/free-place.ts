import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'

/**
 * Where `box` goes so that it stays `gap` away from each of `others`: where it is when that is
 * free, or else moved along its row, past what stands in the way, to the first room for it.
 */
export function freePlace(box: Rect, others: readonly Rect[], gap: number): Vector {
  const inRow = others
    .filter((other) => other.y < box.y + box.height + gap && other.y + other.height + gap > box.y)
    .sort((a, b) => a.x - b.x)
  let { x } = box
  // From left to right, so room between two layers is taken before room past the last.
  for (const other of inRow) {
    if (other.x + other.width + gap <= x) continue
    if (other.x >= x + box.width + gap) break
    x = other.x + other.width + gap
  }
  return { x, y: box.y }
}
