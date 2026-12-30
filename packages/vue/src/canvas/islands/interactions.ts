import { useElementVisibility, useEventListener, useRafFn } from '@vueuse/core'
import { onScopeDispose, watch, type Ref, type ShallowRef } from 'vue'

import { PlayInteractions, type PendingChange, type PlayVariants } from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { SECOND_MS } from '@open-pencil/std/timing'

/** The layers an event happened on, by path, outermost first. */
function layersOf(event: Event, container: EventTarget): string[] {
  const elements = event.composedPath()
  return elements
    .slice(0, Math.max(elements.indexOf(container), 0))
    .flatMap((target) =>
      target instanceof Element ? (target.getAttribute('data-layer') ?? []) : []
    )
    .toReversed()
}

/**
 * Plays an island's "Change to" interactions with the pointer and with time. Core decides what
 * each changes; this only tells it where the pointer is and when a wait is over.
 */
export function usePlayInteractions(
  container: Readonly<Ref<HTMLElement | null>>,
  options: {
    rootId: () => string
    /** Changing it starts every instance again as designed. */
    revision: () => number
    /** What the interactions changed so far, which `shown` draws. */
    variants: ShallowRef<PlayVariants>
    shown: () => SceneGraph
    controlled: (path: string) => boolean
  }
) {
  const { variants } = options
  const play = new PlayInteractions({
    rootId: options.rootId,
    shown: options.shown,
    read: () => variants.value,
    write: (next) => (variants.value = next),
    controlled: options.controlled
  })

  const visible = useElementVisibility(container)
  const waiting = new Map<string, number>()
  let due: PendingChange[] = []
  // Those due in the same frame are made together, as many loaders of a page tick at once.
  const { resume: makeDue, pause } = useRafFn(
    () => {
      pause()
      const changes = due
      due = []
      play.due(changes)
    },
    { immediate: false }
  )
  function wait(change: PendingChange) {
    if (waiting.has(change.key)) return
    const timer = window.setTimeout(() => {
      waiting.delete(change.key)
      due.push(change)
      makeDue()
    }, change.delay * SECOND_MS)
    waiting.set(change.key, timer)
  }
  function stopWaiting() {
    for (const timer of waiting.values()) window.clearTimeout(timer)
    waiting.clear()
    due = []
  }
  onScopeDispose(stopWaiting)

  watch([options.rootId, options.revision], () => {
    stopWaiting()
    play.reset()
  })
  // A variant's own wait starts when it is drawn, and again when the island comes into view; one
  // no longer shown changes nothing when due.
  watch(
    [visible, options.shown],
    ([seen]) => {
      if (seen) play.timed().forEach(wait)
      else stopWaiting()
    },
    { flush: 'post' }
  )

  const at = (event: Event) => (container.value ? layersOf(event, container.value) : [])
  useEventListener(container, 'pointerover', (event) => play.hover(at(event)).forEach(wait))
  useEventListener(container, 'pointerleave', () => play.hover([]).forEach(wait))
  useEventListener(container, 'pointerdown', (event) => {
    if (event.button === 0) play.press(at(event)).forEach(wait)
  })
  // Let go anywhere, as a press lasts wherever the pointer goes.
  useEventListener(window, ['pointerup', 'pointercancel'], (event) => {
    play.release(at(event)).forEach(wait)
  })
  useEventListener(container, 'click', (event) => play.click(at(event)))
}
