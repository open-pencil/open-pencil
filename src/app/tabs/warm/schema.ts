import * as v from 'valibot'

/** None keeps only the tab in front mounted, as before tabs kept their editors. */
export const WARM_TABS_MIN = 0
export const WARM_TABS_MAX = 20

/** How many document tabs other than the one in front keep their editor mounted. */
export const warmTabsSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(WARM_TABS_MIN),
  v.maxValue(WARM_TABS_MAX)
)
