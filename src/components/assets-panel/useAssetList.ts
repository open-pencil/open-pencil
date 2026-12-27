import { useVirtualList } from '@vueuse/core'
import { watch, type Ref } from 'vue'

import { remToPx } from '@/app/shell/root-font-size'

import type { AssetRow } from './rows'

/** The rows as a virtual list, which starts from the top again when `resetOn` changes. */
export function useAssetList<Asset>(rows: Ref<AssetRow<Asset>[]>, resetOn: Ref<unknown>[]) {
  const { list, containerProps, wrapperProps, scrollTo } = useVirtualList(rows, {
    itemHeight: (at) => remToPx(rows.value[at].height),
    overscan: 6
  })
  watch(resetOn, () => {
    if (rows.value.length > 0) scrollTo(0)
  })

  // VueUse counts the rows a viewport holds from the range it showed before, so after a jump from
  // tall rows to short ones it shows too few; a second pass counts from where the jump landed.
  function onScroll() {
    containerProps.onScroll()
    containerProps.onScroll()
  }

  return { list, containerProps: { ...containerProps, onScroll }, wrapperProps }
}
