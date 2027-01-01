import type { Easing } from '@open-pencil/scene-graph'

export interface HandleDragOptions {
  /** The easing with the handle where the pointer is, or nothing when it cannot be read. */
  movedTo: (event: PointerEvent) => Easing | undefined
  preview: (easing: Easing) => void
  /** The handle was released where it was dragged to. */
  update: (easing: Easing) => void
  /** The system took the pointer, so the easing goes back to the one the drag started with. */
  cancel: () => void
  /** The drag is over, released or cancelled. */
  done: () => void
}

/** Drags a handle of the easing graph, which holds the pointer from the press on. */
export function dragHandle(
  handle: HTMLElement,
  pointerId: number,
  { movedTo, preview, update, cancel, done }: HandleDragOptions
): void {
  handle.setPointerCapture(pointerId)
  const listeners = new AbortController()
  const { signal } = listeners
  let moved: Easing | undefined
  const finish = () => {
    listeners.abort()
    done()
  }
  handle.addEventListener(
    'pointermove',
    (event) => {
      const next = movedTo(event)
      if (!next) return
      moved = next
      preview(next)
    },
    { signal }
  )
  handle.addEventListener(
    'pointerup',
    () => {
      if (moved) update(moved)
      finish()
    },
    { signal }
  )
  handle.addEventListener(
    'pointercancel',
    () => {
      cancel()
      finish()
    },
    { signal }
  )
}
