import { useEventListener, useRafFn } from '@vueuse/core'
import { uniq } from 'es-toolkit'
import { onScopeDispose, watch, type Ref, type ShallowRef } from 'vue'

import {
  PlayInteractions,
  type PendingChange,
  type PlayLinks,
  type PlayVariants
} from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { createWaits } from './waits'

/** The layers an event happened on, by path, outermost first. */
function layersOf(event: Event, container: EventTarget): string[] {
  const elements = event.composedPath()
  // A layer can be drawn in more than one element, as a frame and what it scrolls are.
  return uniq(
    elements
      .slice(0, Math.max(elements.indexOf(container), 0))
      .flatMap((target) =>
        target instanceof Element ? (target.getAttribute('data-layer') ?? []) : []
      )
  ).toReversed()
}

/**
 * Plays an island's interactions with the pointer and with time. Core decides what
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
    /** Whether the island is far from the view, where nothing waits. */
    away: () => boolean
    /** Follows what the layers lead to, on a screen of a prototype. */
    links?: PlayLinks
    /** Whether something else has the pointer, as an overlay over the screen. */
    inert?: () => boolean
    /** A click that no layer took, and the layers that would have. */
    missed?: (hotspots: string[]) => void
  }
) {
  const { variants } = options
  const play = new PlayInteractions({
    rootId: options.rootId,
    shown: options.shown,
    read: () => variants.value,
    write: (next) => (variants.value = next),
    controlled: options.controlled,
    links: options.links
  })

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
  const waits = createWaits((change) => {
    due.push(change)
    makeDue()
  })
  function stopWaiting() {
    waits.stop()
    due = []
  }
  onScopeDispose(stopWaiting)

  watch(options.revision, () => {
    stopWaiting()
    play.reset()
  })
  // Another screen shown in the same place keeps what the layers they share were changed to.
  watch(options.rootId, () => {
    stopWaiting()
    play.leave()
  })
  watch(
    () => options.inert?.(),
    (inert) => {
      if (inert) play.hover([]).forEach(waits.start)
    }
  )
  // A variant's own wait lasts while it is drawn, and starts again when it is drawn again or the
  // island comes back near the view.
  watch(
    [options.away, options.shown],
    ([away]) => {
      if (away) stopWaiting()
      else {
        waits.keep((change) => play.stillWaits(change))
        play.timed().forEach(waits.start)
      }
    },
    { flush: 'post', immediate: true }
  )

  const at = (event: Event) => (container.value ? layersOf(event, container.value) : [])
  useEventListener(container, 'pointerover', (event) => play.hover(at(event)).forEach(waits.start))
  useEventListener(container, 'pointerleave', () => play.hover([]).forEach(waits.start))
  useEventListener(container, 'pointerdown', (event) => {
    if (event.button === 0) play.press(at(event)).forEach(waits.start)
  })
  // Let go anywhere, as a press lasts wherever the pointer goes.
  useEventListener(window, ['pointerup', 'pointercancel'], (event) => {
    play.release(at(event)).forEach(waits.start)
  })
  useEventListener(container, 'click', (event) => {
    const paths = at(event)
    if (!play.click(paths) && !paths.some(options.controlled)) options.missed?.(play.hotspots())
  })
  onScopeDispose(() => play.leave())
}
