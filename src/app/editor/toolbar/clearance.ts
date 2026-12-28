import { useElementBounding, useResizeObserver } from '@vueuse/core'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'

import { toolbarOrientation, type ToolbarSide } from '@open-pencil/vue/primitives/Toolbar'

/** A box on the page, in CSS pixels. */
export interface ClearanceBox {
  left: number
  right: number
  top: number
  bottom: number
}

/** How far a bar moves from its corner: along the reading direction, and down. */
export interface Clearance {
  inline: number
  block: number
}

/**
 * How far a bar in the canvas's top starting corner moves to clear the toolbar: under a toolbar
 * along the top edge, beside one along the starting edge, and not at all when they do not meet.
 */
export function toolbarClearance(
  bar: ClearanceBox,
  toolbar: ClearanceBox,
  side: ToolbarSide,
  direction: 'ltr' | 'rtl'
): Clearance {
  const meet =
    bar.left < toolbar.right &&
    toolbar.left < bar.right &&
    bar.top < toolbar.bottom &&
    toolbar.top < bar.bottom
  if (!meet) return { inline: 0, block: 0 }
  if (toolbarOrientation(side) === 'horizontal') {
    return { inline: 0, block: toolbar.bottom - bar.top }
  }
  const inline = direction === 'rtl' ? bar.right - toolbar.left : toolbar.right - bar.left
  return { inline, block: 0 }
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
    if (!toValue(toolbar)) return { inline: 0, block: 0 }
    const box = ({ left, right, top, bottom }: typeof barBox): ClearanceBox => ({
      left: left.value,
      right: right.value,
      top: top.value,
      bottom: bottom.value
    })
    return toolbarClearance(box(barBox), box(toolbarBox), toValue(side), toValue(direction))
  })
}
