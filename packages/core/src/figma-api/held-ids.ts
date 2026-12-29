import { noop } from 'es-toolkit/function'

import type { SceneGraph } from '@open-pencil/scene-graph'

/**
 * A point between two slot claims of a document that gave layers new ids. Each knows only the ones
 * after it, so a claim's renames are kept for as long as something holds an id from before it.
 */
interface Moment {
  next?: { renames: ReadonlyMap<string, string>; moment: Moment }
}

const latestMoments = new WeakMap<SceneGraph, Moment>()
const openedAt = new WeakMap<object, Moment>()

function noteSlotClaims(graph: SceneGraph, first: Moment): void {
  let latest = first
  graph.observeNodeChanges({
    before: noop,
    created: noop,
    slotClaimed: (renames) => {
      const moment: Moment = {}
      latest.next = { renames, moment }
      latest = moment
      latestMoments.set(graph, moment)
    }
  })
}

function latestMoment(graph: SceneGraph): Moment {
  const latest = latestMoments.get(graph)
  if (latest) {
    return latest
  }
  const first: Moment = {}
  latestMoments.set(graph, first)
  noteSlotClaims(graph, first)
  return first
}

/**
 * The id a layer has now, whoever made the first edit of the slot it is in: that edit can change
 * the id here, while Figma's layers never change theirs.
 */
export class HeldId {
  #id: string
  #readAt: Moment

  constructor(id: string, heldSince: Moment) {
    this.#id = id
    this.#readAt = heldSince
  }

  get current(): string {
    while (this.#readAt.next) {
      const { renames, moment } = this.#readAt.next
      this.#id = renames.get(this.#id) ?? this.#id
      this.#readAt = moment
    }
    return this.#id
  }
}

export function holdId(graph: SceneGraph, id: string): HeldId {
  return new HeldId(id, latestMoment(graph))
}

/** What is held of layers, each under the id its layer has now, followed as `HeldId` does. */
export class HeldLayers<T> {
  readonly #layers = new Map<string, T>()
  #readAt: Moment

  constructor(graph: SceneGraph) {
    this.#readAt = latestMoment(graph)
  }

  get(id: string): T | undefined {
    this.#followSlotClaims()
    return this.#layers.get(id)
  }

  set(id: string, held: T): void {
    this.#followSlotClaims()
    this.#layers.set(id, held)
  }

  #followSlotClaims(): void {
    while (this.#readAt.next) {
      const { renames, moment } = this.#readAt.next
      const moved = [...this.#layers].filter(([id]) => renames.has(id))
      for (const [id] of moved) {
        this.#layers.delete(id)
      }
      for (const [id, held] of moved) {
        this.#layers.set(renames.get(id) ?? id, held)
      }
      this.#readAt = moment
    }
  }
}

/** Has `currentIdOf` follow the ids `api` gives out from now on. */
export function followIdsOf(api: object, graph: SceneGraph): void {
  openedAt.set(api, latestMoment(graph))
}

/** The id a layer has after the slot edits since `api` was made, given one it had since then. */
export function currentIdOf(api: object, id: string): string {
  const opened = openedAt.get(api)
  return opened ? new HeldId(id, opened).current : id
}
