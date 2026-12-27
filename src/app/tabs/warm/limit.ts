import * as v from 'valibot'

import { warmTabsSchema } from './schema'

/**
 * Tabs whose editor stays mounted while another is in front, so switching back finds the panels,
 * drafts, and scroll as they were. Each keeps its document's panels in memory; its canvas gives
 * its GPU memory back while hidden.
 */
export const DEFAULT_WARM_TABS = 5

export function resolveWarmTabs(value: unknown): number {
  const result = v.safeParse(warmTabsSchema, value)
  return result.success ? result.output : DEFAULT_WARM_TABS
}
