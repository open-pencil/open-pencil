import { useVirtualList } from '@vueuse/core'
import { sumBy } from 'es-toolkit/math'
import { computed, nextTick, onMounted, watch } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import { remToPx } from '@/app/shell/root-font-size'

import { findRows, type FindRow } from './rows'

/** The heights of `h-7` and, for a row of two lines, `h-11`, which the virtual list counts in. */
const ROW_HEIGHT_REM = 1.75
const TALL_ROW_HEIGHT_REM = 2.75

function rowHeight(row: FindRow): number {
  return remToPx(row.kind === 'match' && row.tall ? TALL_ROW_HEIGHT_REM : ROW_HEIGHT_REM)
}

/** The results as a virtual list, which keeps the current match's row in view. */
export function useFindList() {
  const store = useEditorStore()
  const { options, matches, index } = store.find

  const rows = computed(() => findRows(matches.value, store.graph, options.scope === 'document'))
  const { list, containerProps, wrapperProps } = useVirtualList(rows, {
    itemHeight: (at) => rowHeight(rows.value[at]),
    overscan: 10
  })

  /** Scrolls the current match's row into view, only as far as it takes. */
  async function revealRow() {
    await nextTick()
    const viewport = containerProps.ref.value
    const row = rows.value.findIndex((item) => item.kind === 'match' && item.index === index.value)
    if (!viewport || row === -1) return
    const top = sumBy(rows.value.slice(0, row), rowHeight)
    const bottom = top + rowHeight(rows.value[row])
    if (top < viewport.scrollTop) viewport.scrollTop = top
    else if (bottom > viewport.scrollTop + viewport.clientHeight)
      viewport.scrollTop = bottom - viewport.clientHeight
  }
  watch([rows, index], () => void revealRow())
  // The search outlives the panel, so a list shown again can open on a match further down.
  onMounted(() => void revealRow())

  return { list, containerProps, wrapperProps }
}
