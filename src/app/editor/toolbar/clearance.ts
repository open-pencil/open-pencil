import { useElementBounding, useResizeObserver } from '@vueuse/core'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'

import type { ToolbarSide } from '@open-pencil/vue/primitives/Toolbar'

/** A box on the page, in CSS pixels. */
export interface ClearanceBox {
  left: number
  right: number
  top: number
  bottom: number
}

/** How a bar makes way: it moves along the reading direction or down, or keeps to a width. */
export interface Clearance {
  inline: number
  block: number
  /** The width up to a toolbar on the far edge; none while nothing limits the bar. */
  room: number | null
}

const CLEAR: Readonly<Clearance> = { inline: 0, block: 0, room: null }

/**
 * How a bar in the canvas's top starting corner makes way for the toolbar: it moves under one
 * along the top edge and beside one along the starting edge, and ends before one along the far
 * edge. It stays as it is when they do not meet.
 */
export function toolbarClearance(
  bar: ClearanceBox,
  toolbar: ClearanceBox,
  side: ToolbarSide,
  direction: 'ltr' | 'rtl'
): Clearance {
  if (bar.top >= toolbar.bottom || toolbar.top >= bar.bottom) return CLEAR
  const mirrored = direction === 'rtl'
  // The far edge limits the width whether or not they meet now, so a bar cut short stays so.
  if (side === 'right') {
    const room = mirrored ? bar.right - toolbar.right : toolbar.left - bar.left
    return { ...CLEAR, room: Math.max(0, room) }
  }
  if (bar.left >= toolbar.right || toolbar.left >= bar.right) return CLEAR
  if (side === 'top') return { ...CLEAR, block: toolbar.bottom - bar.top }
  if (side === 'left') {
    return { ...CLEAR, inline: mirrored ? bar.right - toolbar.left : toolbar.right - bar.left }
  }
  return CLEAR
}

/**
 * Keeps a bar clear of the toolbar as either one moves or changes size. `bar` is the element at
 * the bar's corner, which must stay there itself, so moving what it holds is not measured again.
 */
export function useToolbarClearance(
  bar: MaybeRefOrGetter<HTMLElement | null | undefined>,
  toolbar: MaybeRefOrGetter<HTMLElement | null | undefined>,
  side: MaybeRefOrGetter<ToolbarSide>,
  direction: MaybeRefOrGetter<'ltr' | 'rtl'>
) {
  const barBox = useElementBounding(bar)
  const toolbarBox = useElementBounding(toolbar)
  // Resizing the canvas can move a docked toolbar without changing its size.
  useResizeObserver(
    () => toValue(bar)?.parentElement,
    () => {
      barBox.update()
      toolbarBox.update()
    }
  )
  return computed<Clearance>(() => {
    if (!toValue(toolbar)) return CLEAR
    const box = ({ left, right, top, bottom }: typeof barBox): ClearanceBox => ({
      left: left.value,
      right: right.value,
      top: top.value,
      bottom: bottom.value
    })
    return toolbarClearance(box(barBox), box(toolbarBox), toValue(side), toValue(direction))
  })
}
