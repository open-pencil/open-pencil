import { ref } from 'vue'

import { cacheUsage, clearCache, type CacheUsage } from '@/app/cache/usage'

export type CacheClearOutcome = 'cleared' | 'failed'

/** Cache sizes for Settings and clearing them; the outcome stays for the section to report. */
export function useCacheSettings() {
  const usage = ref<CacheUsage | null>(null)
  const busy = ref(false)
  const outcome = ref<CacheClearOutcome | null>(null)
  /** The last measurement failed, so the sizes shown, if any, may be out of date. */
  const measureFailed = ref(false)
  // Only the latest measurement lands: one still walking the folder when Clear starts would
  // otherwise report files Clear has removed since.
  let measurement = 0

  /** Measures the cache again; a failed measurement keeps the sizes shown before it. */
  async function refresh() {
    const run = ++measurement
    try {
      const measured = await cacheUsage()
      if (run !== measurement) return
      usage.value = measured
      measureFailed.value = false
    } catch (error) {
      if (run !== measurement) return
      console.warn('[Cache] Could not measure the cache', error)
      measureFailed.value = true
    }
  }

  async function clear() {
    if (busy.value) return
    busy.value = true
    outcome.value = null
    try {
      await clearCache()
      outcome.value = 'cleared'
      // The sizes from before are gone; until a measurement lands, none are known.
      usage.value = null
    } catch (error) {
      console.warn('[Cache] Could not clear the cache', error)
      outcome.value = 'failed'
    } finally {
      await refresh()
      busy.value = false
    }
  }

  return { usage, busy, outcome, measureFailed, refresh, clear }
}
