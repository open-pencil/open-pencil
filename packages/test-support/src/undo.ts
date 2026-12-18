import {
  UndoManager,
  type UndoEntry,
  type UndoManagerOptions,
  type UndoSide
} from '@open-pencil/scene-graph/undo'

/** A change of one number: `key` goes from `from` to `to`. Plain data, as every undo change is. */
export interface ValueChange {
  key: string
  from: number
  to: number
}

/** One `apply` call, in the order the manager made them. */
export type AppliedChange = `${'undo' | 'redo'} ${string}`

/**
 * An undo manager over `state`, a record of numbers, whose changes are `ValueChange`s: redo writes
 * each one's `to`, undo its `from`. `applied` lists the calls, so a test can check their order.
 */
export function createValueHistory(
  options: Omit<UndoManagerOptions<ValueChange>, 'apply'> = {},
  state: Record<string, number> = {}
) {
  const applied: AppliedChange[] = []
  const undo = new UndoManager<ValueChange>({
    ...options,
    apply: (change: ValueChange, side: UndoSide) => {
      state[change.key] = side === 'after' ? change.to : change.from
      applied.push(`${side === 'after' ? 'redo' : 'undo'} ${change.key}`)
    }
  })
  return { undo, state, applied }
}

/**
 * Sets `key` to `to` in `state` and returns the entry recording it, labelled `label`, as an edit
 * makes its change and then records it.
 */
export function setValue(
  state: Record<string, number>,
  key: string,
  to: number,
  label = key,
  coalesceKey?: string
): UndoEntry<ValueChange> {
  const from = state[key] ?? 0
  state[key] = to
  return { label, changes: [{ key, from, to }], ...(coalesceKey ? { coalesceKey } : {}) }
}

/** An entry that changes nothing, for tests that only care about labels and order. */
export function emptyEntry(label: string, coalesceKey?: string): UndoEntry<ValueChange> {
  return { label, changes: [], ...(coalesceKey ? { coalesceKey } : {}) }
}
