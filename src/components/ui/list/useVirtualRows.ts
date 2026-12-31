import { useVirtualList } from '@vueuse/core'
import { sumBy } from 'es-toolkit/math'
import type { Ref } from 'vue'

type VirtualRowsOptions<Row> = {
  /** A row's height in pixels, which may differ from row to row. */
  height: (row: Row) => number
  /** How many rows stay mounted past each edge of the viewport. */
  overscan: number
}

/**
 * A list that mounts only the rows near its viewport. Bind `containerProps` to the element that
 * scrolls, `wrapperProps` to its only child, and render `list` inside that; the rows start at the
 * container's top, so nothing else can sit above them in it.
 */
export function useVirtualRows<Row>(
  rows: Ref<Row[]>,
  { height, overscan }: VirtualRowsOptions<Row>
) {
  const { list, containerProps, wrapperProps, scrollTo } = useVirtualList(rows, {
    itemHeight: (at) => height(rows.value[at]),
    overscan
  })

  // VueUse counts the rows a viewport holds from the range it showed before, so after a jump from
  // tall rows to short ones it shows too few; a second pass counts from where the jump landed.
  function onScroll() {
    containerProps.onScroll()
    containerProps.onScroll()
  }

  /** How far down the list the row at `index` starts, in pixels. */
  function rowTop(index: number): number {
    return sumBy(rows.value.slice(0, index), height)
  }

  return { list, containerProps: { ...containerProps, onScroll }, wrapperProps, scrollTo, rowTop }
}
