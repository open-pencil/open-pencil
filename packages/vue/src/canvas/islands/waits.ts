import type { PendingChange } from '@open-pencil/core'
import { SECOND_MS } from '@open-pencil/std/timing'

/** The changes an island waits to make, each once, and `due` for one whose time came. */
export function createWaits(due: (change: PendingChange) => void) {
  const waiting = new Map<string, { change: PendingChange; timer: ReturnType<typeof setTimeout> }>()
  function drop(key: string) {
    clearTimeout(waiting.get(key)?.timer)
    waiting.delete(key)
  }
  /** Starts a wait; one that runs already goes on. */
  const start = (change: PendingChange) => {
    if (waiting.has(change.key)) return
    const timer = setTimeout(() => {
      waiting.delete(change.key)
      due(change)
    }, change.delay * SECOND_MS)
    waiting.set(change.key, { change, timer })
  }
  /** Ends the waits `keeps` refuses, so one asked for again starts from the beginning. */
  const keep = (keeps: (change: PendingChange) => boolean) => {
    for (const [key, { change }] of waiting) if (!keeps(change)) drop(key)
  }
  return { start, keep, stop: () => keep(() => false) }
}
