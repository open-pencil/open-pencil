import { clamp } from 'es-toolkit'
import { computed, type Ref } from 'vue'

/** Ruler steps between labels, in seconds: 1, 2, and 5 of each power of ten. */
const RULER_STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600]
/** The least room between two ruler labels, in CSS pixels. */
const LABEL_ROOM = 90
/** How far zooming out and in go, beyond which only fitting a very long or short timeline goes. */
const MIN_PIXELS_PER_SECOND = 20
const MAX_PIXELS_PER_SECOND = 4000

/** The ruler's step at a zoom: past the longest listed step, whole multiples of it. */
function rulerStep(pixelsPerSecond: number): number {
  const listed = RULER_STEPS.find((step) => step * pixelsPerSecond >= LABEL_ROOM)
  if (listed) return listed
  const longest = RULER_STEPS[RULER_STEPS.length - 1]
  return longest * Math.ceil(LABEL_ROOM / (longest * pixelsPerSecond))
}

export interface TimelineTick {
  /** Seconds from the start of the timeline. */
  at: number
  /** Whole seconds read "1s", the rest their milliseconds within the second, as Figma's ruler. */
  label: string
}

/**
 * How time maps onto the lanes: a zoom set in pixels a second, or, before one is set, the whole
 * timeline fitted into `width` less `inset` at both ends, and, zoomed in, how far the lanes are
 * scrolled through it. Zooming keeps the moment under a point of the lanes where it is.
 */
export function useTimelineScale(options: {
  duration: Ref<number>
  width: Ref<number>
  inset: Ref<number>
  zoom: Ref<number | null>
  scrolled: Ref<number>
}) {
  const { duration, width, inset, zoom, scrolled } = options
  const room = computed(() => Math.max(0, width.value - inset.value * 2))
  // The whole timeline, however long: a long one fits below the zoom range, a short one above it.
  const fitted = computed(() => Math.max(room.value, 1) / Math.max(duration.value, 0.001))
  const pixelsPerSecond = computed(() => zoom.value ?? fitted.value)

  /** The moment at the lanes' leading edge: scrolled, but never past either end of the timeline. */
  const start = computed(() =>
    clamp(scrolled.value, 0, Math.max(0, duration.value - room.value / pixelsPerSecond.value))
  )

  /** Where `seconds` falls in a lane, in pixels from its start. */
  const x = (seconds: number) => inset.value + (seconds - start.value) * pixelsPerSecond.value

  /** The moment at `px` pixels into a lane. */
  const secondsAt = (px: number) => start.value + (px - inset.value) / pixelsPerSecond.value

  const ticks = computed<TimelineTick[]>(() => {
    const step = rulerStep(pixelsPerSecond.value)
    const list: TimelineTick[] = []
    for (let index = 0; index * step <= duration.value + 1e-6; index++) {
      const at = index * step
      const ms = Math.round(at * 1000)
      list.push({ at, label: ms % 1000 === 0 ? `${ms / 1000}s` : `${ms % 1000}ms` })
    }
    return list
  })

  /**
   * Zooms by `factor` about `px` pixels into a lane, the middle unless given: the moment there
   * stays there. Zoomed out as far as the whole timeline fits, it fits it again.
   */
  function zoomBy(factor: number, px = inset.value + room.value / 2) {
    const anchor = secondsAt(px)
    const next = clamp(
      pixelsPerSecond.value * factor,
      Math.min(MIN_PIXELS_PER_SECOND, fitted.value),
      Math.max(MAX_PIXELS_PER_SECOND, fitted.value)
    )
    zoom.value = next <= fitted.value ? null : next
    scrolled.value = anchor - (px - inset.value) / pixelsPerSecond.value
  }

  /** Scrolls the lanes `dx` pixels through the timeline. */
  function panBy(dx: number) {
    scrolled.value = start.value + dx / pixelsPerSecond.value
  }

  return { pixelsPerSecond, start, x, secondsAt, ticks, zoomBy, panBy }
}
