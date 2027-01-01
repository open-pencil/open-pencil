import { useEventListener } from '@vueuse/core'
import { onScopeDispose, watch, type Ref } from 'vue'

import { previewSeconds } from '@open-pencil/core'
import { SCROLLER } from '@open-pencil/dom-css/export'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import {
  easingPosition,
  easingSeconds,
  type ResolvedMotion
} from '@open-pencil/scene-graph/variables'

import type { ScrollPlaces } from '#vue/canvas/islands/session'

/** Marks what scrolls around a whole screen, where the window is smaller than it. */
export const SCREEN_SCROLLER = 'data-screen-scroller'

/** The layer whose parts an element scrolls: its own, or the one it is inside. */
const scrolledLayer = (scroller: HTMLElement) =>
  scroller.closest<HTMLElement>('[data-layer]')?.dataset.layer ?? ''

/** Keeps how far each part of a screen is scrolled, and puts it back when the screen is shown. */
export function useScrollMemory(
  container: Readonly<Ref<HTMLElement | null>>,
  places: () => ScrollPlaces | undefined
) {
  // Scrolling does not bubble, so it is heard on its way down.
  useEventListener(
    container,
    'scroll',
    ({ target }) => {
      if (target instanceof HTMLElement && target.hasAttribute(SCROLLER))
        places()?.set(scrolledLayer(target), { x: target.scrollLeft, y: target.scrollTop })
    },
    { capture: true, passive: true }
  )
  watch(
    [container, places],
    ([element, kept]) => {
      for (const scroller of element?.querySelectorAll<HTMLElement>(`[${SCROLLER}]`) ?? []) {
        const place = kept?.get(scrolledLayer(scroller))
        scroller.scrollTo({ left: place?.x ?? 0, top: place?.y ?? 0, behavior: 'instant' })
      }
    },
    { flush: 'post', immediate: true }
  )
}

/** Which ways an element scrolls: a screen's own box may hold its layers without scrolling them. */
export function scrollsAlong(element: Element): { x: boolean; y: boolean } {
  const { overflowX, overflowY } = getComputedStyle(element)
  return { x: overflowX === 'auto', y: overflowY === 'auto' }
}

function scrollerOf(element: Element): HTMLElement | null {
  const inside = element.parentElement?.closest<HTMLElement>(`[${SCROLLER}]`)
  if (inside) {
    const { x, y } = scrollsAlong(inside)
    return x || y ? inside : scrollerOf(inside)
  }
  const root = element.getRootNode()
  return root instanceof ShadowRoot ? root.host.closest<HTMLElement>(`[${SCREEN_SCROLLER}]`) : null
}

/** Scrolls what holds a layer until the layer is at its top left, as far as it goes, unless `showing` changes first. */
export function useScrollTo(showing: () => unknown) {
  let frame = 0
  const stop = () => cancelAnimationFrame(frame)
  onScopeDispose(stop)
  watch(showing, stop)
  return (element: Element, offset: Vector, motion: ResolvedMotion | null) => {
    stop()
    const scroller = scrollerOf(element)
    if (!scroller) return
    const view = scroller.getBoundingClientRect()
    const layer = element.getBoundingClientRect()
    // Both are measured on screen, where the canvas's zoom scales them.
    const scale = view.width / scroller.offsetWidth || 1
    const from = { x: scroller.scrollLeft, y: scroller.scrollTop }
    const end = (at: number, moved: number, most: number) => Math.min(Math.max(at + moved, 0), most)
    const to = {
      x: end(
        from.x,
        (layer.left - view.left) / scale + offset.x,
        scroller.scrollWidth - scroller.clientWidth
      ),
      y: end(
        from.y,
        (layer.top - view.top) / scale + offset.y,
        scroller.scrollHeight - scroller.clientHeight
      )
    }
    const show = (position: number) =>
      scroller.scrollTo({
        left: from.x + (to.x - from.x) * position,
        top: from.y + (to.y - from.y) * position,
        behavior: 'instant'
      })
    if (!motion) return show(1)
    const start = previewSeconds()
    const seconds = easingSeconds(motion.easing, motion.duration)
    const draw = () => {
      const elapsed = previewSeconds() - start
      if (elapsed >= seconds) return show(1)
      show(easingPosition(motion.easing, elapsed, motion.duration))
      frame = requestAnimationFrame(draw)
    }
    draw()
  }
}
