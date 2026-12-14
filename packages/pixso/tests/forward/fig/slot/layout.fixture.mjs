import { completeSlotInstanceCaches as completeCaches } from '#pixso/forward/fig/slot/cache/index.mjs'

import { computeLayout } from '@open-pencil/core/layout'

export function completeSlotInstanceCaches(message, report) {
  return completeCaches(message, report, computeLayout)
}
