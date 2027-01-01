import { nextTick, watch, type Ref } from 'vue'

import { SCROLLER } from '@open-pencil/dom-css/export'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { SECOND_MS } from '@open-pencil/std/timing'

interface ShownLayer {
  element: HTMLElement | SVGElement
  parent: string | undefined
  /** Where it is in the layer around it, in the design's pixels. */
  box: { left: number; top: number; width: number; height: number }
  opacity: string
}

const LAYER = '[data-layer]'

function shownLayers(container: HTMLElement): Map<string, ShownLayer> {
  const layers = new Map<string, ShownLayer>()
  // The canvas's zoom scales what is measured on screen.
  const scale = container.getBoundingClientRect().width / container.offsetWidth || 1
  for (const element of container.querySelectorAll<HTMLElement | SVGElement>(LAYER)) {
    const path = element.dataset.layer ?? ''
    if (layers.has(path)) continue
    const holder = element.parentElement?.closest<HTMLElement>(LAYER)
    const at = element.getBoundingClientRect()
    const around = (holder ?? container).getBoundingClientRect()
    layers.set(path, {
      element,
      parent: holder?.dataset.layer,
      box: {
        left: (at.left - around.left) / scale,
        top: (at.top - around.top) / scale,
        width: at.width / scale,
        height: at.height / scale
      },
      opacity: getComputedStyle(element).opacity
    })
  }
  return layers
}

/** How far each part of a screen that scrolls is scrolled. */
function scrolledBy(container: HTMLElement): Map<HTMLElement, Vector> {
  return new Map(
    [...container.querySelectorAll<HTMLElement>(`[${SCROLLER}]`)].map((scroller) => [
      scroller,
      { x: scroller.scrollLeft, y: scroller.scrollTop }
    ])
  )
}

/** Eases what changed about where a layer is drawn, over whatever else moves it. */
function moveFrom(element: Element, { x, y }: Vector, options: KeyframeAnimationOptions) {
  if (x === 0 && y === 0) return
  element.animate(
    { transform: [`translate(${x}px, ${y}px)`, 'translate(0px, 0px)'] },
    { ...options, composite: 'add' }
  )
}

/**
 * Fades the layers only one of two screens has, as Smart animate does, while the ones they share
 * keep their elements and move. The ones that go are kept where they were until they are gone. A
 * layer that scrolls on one screen and stays on the other moves too, and what was scrolled starts
 * from where it was seen.
 */
export function useLayerFades(
  container: Readonly<Ref<HTMLElement | null>>,
  screenId: () => string,
  /** How the change under way plays, or null for one that is instant. */
  timing: () => { seconds: number; easing: string } | null
) {
  watch(screenId, async () => {
    const root = container.value
    const plays = timing()
    if (!root || !plays) return
    const before = shownLayers(root)
    const scrolledBefore = scrolledBy(root)
    await nextTick()
    const after = shownLayers(root)
    /** The element both screens show a layer in, if they share it. */
    const shared = (path: string | undefined) => {
      const element = path === undefined ? undefined : after.get(path)?.element
      return path !== undefined && before.get(path)?.element === element ? element : undefined
    }
    const options = { duration: plays.seconds * SECOND_MS, easing: plays.easing }
    for (const [path, { element, parent, box, opacity }] of after) {
      if (shared(path) || !shared(parent)) continue
      const from = before.get(path)?.box
      if (from) moveFrom(element, { x: from.left - box.left, y: from.top - box.top }, options)
      else element.animate({ opacity: ['0', opacity] }, options)
    }
    for (const [scroller, now] of scrolledBy(root)) {
      const was = scrolledBefore.get(scroller)
      if (!was) continue
      for (const layer of scroller.children)
        if (layer instanceof HTMLElement && shared(layer.dataset.layer))
          moveFrom(layer, { x: now.x - was.x, y: now.y - was.y }, options)
    }
    for (const [path, { element, parent, box, opacity }] of before) {
      // Only the outermost of the layers that go: it takes the ones inside it along.
      const holder = after.has(path) ? undefined : shared(parent)
      if (!holder) continue
      const leaving = element.cloneNode(true)
      if (!(leaving instanceof HTMLElement || leaving instanceof SVGElement)) continue
      for (const layer of [leaving, ...leaving.querySelectorAll<HTMLElement>(LAYER)])
        delete layer.dataset.layer
      Object.assign(leaving.style, {
        position: 'absolute',
        margin: '0',
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        pointerEvents: 'none'
      })
      // A control in it is a picture of the one that was there.
      leaving.setAttribute('inert', '')
      leaving.setAttribute('aria-hidden', 'true')
      holder.append(leaving)
      const fade = leaving.animate({ opacity: [opacity, '0'] }, { ...options, fill: 'forwards' })
      fade.addEventListener('finish', () => leaving.remove())
      fade.addEventListener('cancel', () => leaving.remove())
    }
  })
}
