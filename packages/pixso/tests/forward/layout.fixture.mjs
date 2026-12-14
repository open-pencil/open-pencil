import { computeLayout } from '@open-pencil/core/layout'

import { completeSlotInstanceCaches as completeCaches } from '#pixso/forward/fig-slot-cache.mjs'

export function completeSlotInstanceCaches(message, report) {
  return completeCaches(message, report, computeLayout)
}
