import { isEqual } from 'es-toolkit/predicate'

import type { SlotPlace } from '../schema'

/** Where the element `id` names is, or nothing while the component does not show it. */
function placeOf(id: string): SlotPlace[] {
  const element = document.getElementById(id)
  if (!element || element.getClientRects().length === 0) return []
  if (getComputedStyle(element).visibility !== 'visible') return []
  const { x, y } = element.getBoundingClientRect()
  return [{ id, x, y }]
}

/** Follows the elements that stand in for slot layers while components are shown live. */
export interface SlotWatch {
  /** Goes on following, or starts to, for as long as there are elements to follow. */
  follow(): void
  stop(): void
}

/**
 * Reports where the elements `ids` names are, at first and whenever one moves, appears or goes.
 * They are read once a frame, since what moves them, such as a transition or a scroll, tells
 * nobody.
 */
export function watchSlots(ids: () => string[], report: (places: SlotPlace[]) => void): SlotWatch {
  let frame: number | undefined
  let last: SlotPlace[] | undefined

  function read(): void {
    const followed = ids()
    if (followed.length === 0) {
      frame = undefined
      last = undefined
      return
    }
    frame = requestAnimationFrame(read)
    const places = followed.flatMap(placeOf)
    if (isEqual(places, last)) return
    last = places
    report(places)
  }

  return {
    follow() {
      if (ids().length > 0) frame ??= requestAnimationFrame(read)
    },
    stop() {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = undefined
    }
  }
}
