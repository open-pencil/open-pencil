import { clamp } from 'es-toolkit'
import { computed, type Ref } from 'vue'

/** Ruler steps between labels, in seconds: 1, 2, and 5 of each power of ten. */
const RULER_STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60]
/** The least room between two ruler labels, in CSS pixels. */
const LABEL_ROOM = 90
const MIN_PIXELS_PER_SECOND = 20
const MAX_PIXELS_PER_SECOND = 4000

export interface TimelineTick {
  /** Seconds from the start of the timeline. */
  at: number
  /** Whole seconds read "1s", the rest their milliseconds within the second, as Figma's ruler. */
  label: string
}

/**
 * How time maps onto the lanes: a zoom set in pixels a second, or, before one is set, the whole
 * timeline fitted into `width` less `inset` at both ends.
 */
export function useTimelineScale(options: {
  duration: Ref<number>
  width: Ref<number>
  inset: Ref<number>
  zoom: Ref<number | null>
}) {
  const { duration, width, inset, zoom } = options
  const pixelsPerSecond = computed(
    () =>
      zoom.value ??
      Math.max(
        MIN_PIXELS_PER_SECOND,
        (width.value - inset.value * 2) / Math.max(duration.value, 0.001)
      )
  )

  /** Where `seconds` falls in a lane, in pixels from its start. */
  const x = (seconds: number) => inset.value + seconds * pixelsPerSecond.value

  const ticks = computed<TimelineTick[]>(() => {
    const step = RULER_STEPS.find((s) => s * pixelsPerSecond.value >= LABEL_ROOM) ?? 60
    const list: TimelineTick[] = []
    for (let index = 0; index * step <= duration.value + 1e-6; index++) {
      const at = index * step
      const ms = Math.round(at * 1000)
      list.push({ at, label: ms % 1000 === 0 ? `${ms / 1000}s` : `${ms % 1000}ms` })
    }
    return list
  })

  /** Zooms by `factor`, from the fitted scale the first time. */
  function zoomBy(factor: number) {
    zoom.value = clamp(pixelsPerSecond.value * factor, MIN_PIXELS_PER_SECOND, MAX_PIXELS_PER_SECOND)
  }

  return { pixelsPerSecond, x, ticks, zoomBy }
}
