import { ref } from 'vue'

import { cacheUsage, clearCache, type CacheUsage } from '@/app/cache/usage'

export type CacheClearOutcome = 'cleared' | 'failed'

/** Cache sizes for Settings and clearing them; the outcome stays for the section to report. */
export function useCacheSettings() {
  const usage = ref<CacheUsage | null>(null)
  const busy = ref(false)
  const outcome = ref<CacheClearOutcome | null>(null)
  /** The last measurement failed; with no sizes yet, the section says so and offers another. */
  const measureFailed = ref(false)

  /** Measures the cache again; a failed measurement keeps the sizes shown before it. */
  async function refresh() {
    try {
      usage.value = await cacheUsage()
      measureFailed.value = false
    } catch (error) {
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
