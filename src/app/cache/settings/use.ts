import { ref } from 'vue'

import { cacheUsage, clearCache, type CacheUsage } from '@/app/cache/usage'

export type CacheClearOutcome = 'cleared' | 'failed'

/** Cache sizes for Settings and clearing them; the outcome stays for the section to report. */
export function useCacheSettings() {
  const usage = ref<CacheUsage | null>(null)
  const busy = ref(false)
  const outcome = ref<CacheClearOutcome | null>(null)

  async function refresh() {
    usage.value = await cacheUsage()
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

  return { usage, busy, outcome, refresh, clear }
}
