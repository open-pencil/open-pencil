import { randomHex } from '@open-pencil/std/random'

/** Which state of a recorded change: as it found the document, or as it left it. */
export type UndoSide = 'before' | 'after'

/**
 * One undo step: plain data, never a closure, so a history can be copied with `structuredClone`
 * and kept apart from the document it changes. Its changes run in order on redo and in reverse
 * on undo, each applied by the manager's `apply`.
 */
export interface UndoEntry<C = unknown> {
  /**
   * The step's own id, given when it is recorded and kept by a copy of it, so whatever refers to
   * a step, such as an agent's reply, still finds it in a history stored and loaded back.
   */
  id?: string
  label: string
  changes: C[]
  coalesceKey?: string
}

/** A step in the history, which always has its id. */
export type UndoStep<C = unknown> = UndoEntry<C> & { id: string }

/** Both stacks of a history, oldest step first, with what it takes to carry on from them. */
export interface UndoStacks<S> {
  undo: readonly S[]
  redo: readonly S[]
  /** The newest step trimmed from the history, whose state undoing every step left leads to. */
  trimmedId?: string
}

/**
 * Why committed history changed: a new step, a change joining the newest step, a run that came
 * back to where it started taking its step away, undo, redo, clearing it, or loading steps kept
 * elsewhere.
 */
export type HistoryChange = 'record' | 'join' | 'drop' | 'undo' | 'redo' | 'clear' | 'load'

export interface UndoManagerOptions<C> {
  /** Puts what `change` touched as it was on `side` of it; the owner of the document does this. */
  apply: (change: C, side: UndoSide) => void
  /**
   * One change doing what `previous` and then `next` did, or null when they cannot be one, so a
   * run joined into one step, such as a coalesced drag, keeps one change rather than every one.
   */
  merge?: (previous: C, next: C) => C | null
  /**
   * Whether a change leaves everything as it found it, as one merged from a run of moves that came
   * back does; a run whose changes all do is no step.
   */
  isEmpty?: (change: C) => boolean
  limit?: number
  /**
   * Roughly how many bytes of memory a change keeps. Without it, history is bounded by its number
   * of steps alone.
   */
  sizeOf?: (change: C) => number
  /** How many bytes, by `sizeOf`, history keeps before it forgets its oldest steps. */
  sizeLimit?: number
  /**
   * Called after recording, joining, undoing, redoing, clearing, or loading committed history, with
   * which, and with the step recorded, joined, undone, or redone.
   */
  onChange?: (change: HistoryChange, step?: UndoStep<C>) => void
  /**
   * Called when an edit ends without a step, its changes undone or amounting to nothing: a batch
   * rolled back, or an edit reported with `discardEdit`. History is unchanged, so `onChange` is not.
   */
  onDiscard?: () => void
  /**
   * Runs an undo or a redo, which the editor runs outside edits in progress
   * (`SceneGraph.runOutsideEdits`), so an agent's edit open meanwhile does not record it.
   */
  runReplay?: (replay: () => void) => void
}

/** How many edits undo keeps by default. */
export const DEFAULT_HISTORY_LIMIT = 200

/**
 * How many bytes of changes undo keeps by default. A step that redraws a screen holds every layer
 * it removed and added, so 200 of them would outweigh the document itself many times over.
 */
export const DEFAULT_HISTORY_SIZE_LIMIT = 256 * 1024 * 1024

export class UndoManager<C = unknown> {
  private undoStack: UndoStep<C>[] = []
  private redoStack: UndoStep<C>[] = []
  private batches: UndoEntry<C>[] = []
  private replaying = 0
  /** Edits opened with `openEdit` and not yet ended, oldest first, by id. */
  private readonly openEdits: number[] = []
  private lastEdit = 0
  private drafts = 0
  private readonly settlers = new Set<() => void>()
  /** As in `UndoStacks`. */
  private trimmedId: string | undefined
  private readonly sizes = new WeakMap<UndoStep<C>, number>()
  private readonly limit: number
  private readonly sizeLimit: number
  private readonly sizeOf: ((change: C) => number) | undefined
  private readonly applyChange: (change: C, side: UndoSide) => void
  private readonly merge: ((previous: C, next: C) => C | null) | undefined
  private readonly isEmpty: ((change: C) => boolean) | undefined
  private readonly onChange: ((change: HistoryChange, step?: UndoStep<C>) => void) | undefined
  private readonly onDiscard: (() => void) | undefined
  private readonly runReplay: (replay: () => void) => void

  constructor(options: UndoManagerOptions<C>) {
    this.limit = options.limit ?? DEFAULT_HISTORY_LIMIT
    this.sizeLimit = options.sizeLimit ?? DEFAULT_HISTORY_SIZE_LIMIT
    this.sizeOf = options.sizeOf
    this.applyChange = options.apply
    this.merge = options.merge
    this.isEmpty = options.isEmpty
    this.onChange = options.onChange
    this.onDiscard = options.onDiscard
    this.runReplay = options.runReplay ?? ((replay) => replay())
  }

  /** Records a step, or adds its changes to the batch open around it. */
  push(entry: UndoEntry<C>): void {
    const batch = this.currentBatch
    if (batch) {
      this.append(batch.changes, entry.changes)
      return
    }
    this.pushUndoEntry(entry)
  }

  /**
   * Records an entry as a step of its own, outside the batches being built, such as an agent's
   * edit made while a colour picker is open. Batches settle first, so the step follows the
   * changes they hold so far.
   */
  pushStep(entry: UndoEntry<C>): void {
    this.settle()
    this.pushUndoEntry(entry)
  }

  /**
   * Registers a hook that commits an edit still being coalesced, such as a run of picker changes.
   * Undo and redo run every hook first, so they act on the newest change.
   */
  onBeforeHistory(settle: () => void): () => void {
    this.settlers.add(settle)
    return () => this.settlers.delete(settle)
  }

  private settle() {
    for (const settle of this.settlers) settle()
  }

  undo(): string | null {
    this.settle()
    const entry = this.undoStack.at(-1)
    if (!entry) return null
    // A step that cannot be replayed, which leaves the document as it was, stays where it is.
    this.replay(() => this.applyAll(entry.changes, 'before'))
    this.undoStack.pop()
    this.redoStack.push(entry)
    this.onChange?.('undo', entry)
    return entry.label
  }

  redo(): string | null {
    this.settle()
    const entry = this.redoStack.at(-1)
    if (!entry) return null
    this.replay(() => this.applyAll(entry.changes, 'after'))
    this.redoStack.pop()
    this.undoStack.push(entry)
    // Replaying can record the step again, as redoing a page's deletion does, so it is measured again.
    this.sizes.delete(entry)
    this.trimHistory()
    this.onChange?.('redo', entry)
    return entry.label
  }

  beginBatch(label: string, coalesceKey?: string): void {
    this.batches.push({ label, changes: [], coalesceKey })
  }

  commitBatch(): void {
    const batch = this.batches.pop()
    if (!batch || batch.changes.length === 0) return

    const parentBatch = this.currentBatch
    if (parentBatch) {
      this.append(parentBatch.changes, batch.changes)
      return
    }
    this.pushUndoEntry({
      label: batch.label,
      changes: batch.changes,
      ...(batch.coalesceKey ? { coalesceKey: batch.coalesceKey } : {})
    })
  }

  runBatch<T>(label: string, fn: () => T, coalesceKey?: string): T {
    this.beginBatch(label, coalesceKey)
    try {
      const result = fn()
      this.commitBatch()
      return result
    } catch (error) {
      this.rollbackBatch()
      throw error
    }
  }

  rollbackBatch(): void {
    const batch = this.batches.at(-1)
    if (!batch) return
    // Still open while it rolls back, so what the rollback changes belongs to the batch.
    try {
      this.applyAll(batch.changes, 'before')
    } finally {
      this.batches.pop()
    }
    this.onDiscard?.()
  }

  /**
   * Reports an edit that ended without a step, rolled back or changing nothing, as a rolled-back
   * batch does. Called once the edit has closed, so `isRecording` tells whether another is open.
   */
  discardEdit(): void {
    this.onDiscard?.()
  }

  /** Abandon provisional history without replaying it or changing committed undo/redo entries. */
  discardBatches(): void {
    this.batches = []
  }

  clear(): void {
    this.undoStack = []
    this.redoStack = []
    this.trimmedId = undefined
    this.discardBatches()
    this.onChange?.('clear')
  }

  /** Whether undo or redo is replaying a step, whose changes are history rather than new edits. */
  get isReplaying(): boolean {
    return this.replaying > 0
  }

  /**
   * Adds a change that the newest step caused, as one an editor makes in response to it, so undo
   * and redo apply them together. Inside a batch it joins the batch. False with no step to join.
   */
  extendLastStep(entry: UndoEntry<C>): boolean {
    if (this.currentBatch) {
      this.append(this.currentBatch.changes, entry.changes)
      return true
    }
    const last = this.undoStack.at(-1)
    if (!last) return false
    // The step keeps its identity, so callers that hold it still find it in the history.
    this.append(last.changes, entry.changes)
    this.sizes.delete(last)
    this.trimHistory()
    this.onChange?.('join', last)
    return true
  }

  private replay(step: () => void) {
    this.replaying++
    try {
      this.runReplay(step)
    } finally {
      this.replaying--
    }
  }

  /**
   * Redo applies changes in the order they were made; undo takes them back in reverse. A change
   * that throws leaves the document as it was before the step: those already applied are put
   * back, latest first, and the error goes on, with any of them that could not be put back.
   */
  private applyAll(changes: readonly C[], side: UndoSide) {
    const ordered = side === 'after' ? changes : changes.toReversed()
    const opposite: UndoSide = side === 'after' ? 'before' : 'after'
    const applied: C[] = []
    try {
      for (const change of ordered) {
        this.applyChange(change, side)
        applied.push(change)
      }
    } catch (error) {
      // Every change already applied is put back, even past one that fails to; the error that
      // stopped the step comes first, so the caller sees what failed before what could not be
      // put back.
      const unreverted: unknown[] = []
      for (const change of applied.toReversed()) {
        try {
          this.applyChange(change, opposite)
        } catch (failure) {
          unreverted.push(failure)
        }
      }
      if (unreverted.length === 0) throw error
      throw new AggregateError(
        [error, ...unreverted],
        `The step failed to replay, and ${unreverted.length} of its changes could not be put back`
      )
    }
  }

  /** Appends `changes` to `target`, merging each into the one before it where they can be one. */
  private append(target: C[], changes: readonly C[]) {
    for (const change of changes) {
      const previous = target.at(-1)
      const merged = previous === undefined ? null : (this.merge?.(previous, change) ?? null)
      if (merged === null) target.push(change)
      else target[target.length - 1] = merged
    }
  }

  get isBatching(): boolean {
    return this.batches.length > 0
  }

  /**
   * Marks an edit whose step is recorded when it ends, such as an agent's call that awaits fonts
   * or a layout before it finishes. Returns the function that ends it; ending it twice is a no-op.
   */
  openEdit(): () => void {
    const edit = ++this.lastEdit
    this.openEdits.push(edit)
    let open = true
    return () => {
      if (!open) return
      open = false
      this.openEdits.splice(this.openEdits.indexOf(edit), 1)
    }
  }

  /**
   * The newest edit still open, which the changes made now belong to: an edit opened inside
   * another, or while another awaits, records its own. Undefined with none open.
   */
  get currentEdit(): number | undefined {
    return this.openEdits.at(-1)
  }

  /** Whether the edit `currentEdit` named is still open, with neither its step nor its discard. */
  isEditOpen(edit: number): boolean {
    return this.openEdits.includes(edit)
  }

  /**
   * Opens an edit that shows in the document while it is being made, over several tasks, such as
   * a connector drawn by the pointer: until it ends, with a step or given up, the document holds
   * changes no step accounts for, whatever other steps are recorded, undone, or redone meanwhile.
   */
  openDraft(): () => void {
    const end = this.openEdit()
    this.drafts++
    let open = true
    return () => {
      if (!open) return
      open = false
      this.drafts--
      end()
    }
  }

  /** Whether an edit opened with `openDraft` is still being made. */
  get isDrafting(): boolean {
    return this.drafts > 0
  }

  /**
   * Whether a batch or an edit opened with `openEdit` will record a step for the changes made now,
   * so they are not edits outside the history.
   */
  get isRecording(): boolean {
    return this.isBatching || this.openEdits.length > 0
  }

  /** Committed history, or changes in an open batch that a settling hook commits first. */
  get canUndo(): boolean {
    if (this.undoStack.length > 0) return true
    return this.settlers.size > 0 && this.batches.some((batch) => batch.changes.length > 0)
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  /**
   * The entry `depth` steps below the top of the undo stack, so a caller that pushed entries
   * can tell whether they are still the most recent ones.
   */
  peekUndo(depth = 0): UndoStep<C> | undefined {
    return this.undoStack.at(-1 - depth)
  }

  /**
   * The id of the step that left the document as it is now, so a caller can tell when undo or redo
   * returns to a state it knew. Once every step left is undone, that is the newest step trimmed;
   * undefined means nothing was recorded before this state.
   */
  get currentStepId(): string | undefined {
    return this.undoStack.at(-1)?.id ?? this.trimmedId
  }

  /** The entry `depth` steps below the top of the redo stack, the next one Redo applies at 0. */
  peekRedo(depth = 0): UndoStep<C> | undefined {
    return this.redoStack.at(-1 - depth)
  }

  /**
   * Both stacks, oldest step first, for a caller that keeps or inspects the history. They are the
   * live steps: copy them before changing them.
   */
  get stacks(): UndoStacks<UndoStep<C>> {
    return { undo: this.undoStack, redo: this.redoStack, trimmedId: this.trimmedId }
  }

  /**
   * Replaces both stacks with steps kept elsewhere, oldest first, as a document rebuilt from a
   * stored copy takes back its history; batches in progress are dropped. The steps must describe
   * the document as it is now: the newest undo step its last edit, the newest redo step the next.
   */
  load(stacks: UndoStacks<UndoEntry<C>>): void {
    this.batches = []
    this.trimmedId = stacks.trimmedId
    this.undoStack = stacks.undo.map((step) => withId(step))
    this.redoStack = stacks.redo.map((step) => withId(step))
    this.trimHistory()
    this.onChange?.('load')
  }

  /**
   * Whether the step `id` is applied (on the undo stack) or undone (on the redo stack); null once
   * it left the history, trimmed or dropped when an edit cleared Redo.
   */
  stateOf(id: string): 'applied' | 'undone' | null {
    if (this.undoStack.some((step) => step.id === id)) return 'applied'
    if (this.redoStack.some((step) => step.id === id)) return 'undone'
    return null
  }

  get undoLabel(): string | null {
    return this.undoStack.at(-1)?.label ?? null
  }

  get redoLabel(): string | null {
    return this.redoStack.at(-1)?.label ?? null
  }

  private get currentBatch(): UndoEntry<C> | null {
    return this.batches.at(-1) ?? null
  }

  private pushUndoEntry(entry: UndoEntry<C>): void {
    const previous = this.undoStack.at(-1)
    if (entry.coalesceKey && previous?.coalesceKey === entry.coalesceKey) {
      // The run is one step: each change in it may touch something the others do not, so redo
      // makes them all in order and undo takes them all back in reverse, as a batch does.
      // The run is a new state of the document, so it takes a new id: one saved at its earlier
      // state is not this one.
      const changes = [...previous.changes]
      this.append(changes, entry.changes)
      if (this.isEmpty && changes.every(this.isEmpty)) {
        // A run that came back to where it started, such as Right then Left, is no step.
        this.undoStack.pop()
        this.redoStack = []
        this.onChange?.('drop', previous)
        return
      }
      this.undoStack[this.undoStack.length - 1] = withId({ ...entry, id: undefined, changes })
    } else {
      this.undoStack.push(withId(entry))
    }
    this.redoStack = []
    this.trimHistory()
    this.onChange?.('record', this.undoStack.at(-1))
  }

  /**
   * Forgets the oldest undo steps past either limit, then the Redo steps furthest away that still
   * do not fit the size limit. The newest undo step, or with none the next Redo step, stays however
   * large.
   */
  private trimHistory(): void {
    const overflow = Math.max(this.stepOverflow(), this.sizeOverflow())
    if (overflow > 0) this.trimmedId = this.undoStack.splice(0, overflow).at(-1)?.id
    this.redoStack.splice(0, this.redoOverflow())
  }

  private stepOverflow(): number {
    if (!Number.isFinite(this.limit) || this.limit <= 0) return 0
    return this.undoStack.length - this.limit
  }

  private get hasSizeLimit(): boolean {
    return this.sizeOf !== undefined && Number.isFinite(this.sizeLimit) && this.sizeLimit > 0
  }

  /** How many of the oldest undo steps do not fit the size limit beside the newer ones and Redo. */
  private sizeOverflow(): number {
    if (!this.hasSizeLimit) return 0
    let size = 0
    for (const step of this.redoStack) size += this.stepSize(step)
    for (let index = this.undoStack.length - 1; index >= 0; index--) {
      size += this.stepSize(this.undoStack[index])
      if (size > this.sizeLimit) return Math.min(index + 1, this.undoStack.length - 1)
    }
    return 0
  }

  /** How many of the furthest Redo steps do not fit the size limit beside the nearer ones and undo. */
  private redoOverflow(): number {
    if (!this.hasSizeLimit) return 0
    const removable = this.undoStack.length > 0 ? this.redoStack.length : this.redoStack.length - 1
    let size = 0
    for (const step of this.undoStack) size += this.stepSize(step)
    for (let index = this.redoStack.length - 1; index >= 0; index--) {
      size += this.stepSize(this.redoStack[index])
      if (size > this.sizeLimit) return Math.min(index + 1, removable)
    }
    return 0
  }

  /** What `step` keeps by `sizeOf`, measured once until a change joins it. */
  private stepSize(step: UndoStep<C>): number {
    let size = this.sizes.get(step)
    if (size === undefined) {
      size = 0
      for (const change of step.changes) size += this.sizeOf?.(change) ?? 0
      this.sizes.set(step, size)
    }
    return size
  }
}

/** `entry` as a step of the history, given an id if it has none, so it stays the same object. */
function withId<C>(entry: UndoEntry<C>): UndoStep<C> {
  return Object.assign(entry, { id: entry.id ?? randomHex(8) })
}
