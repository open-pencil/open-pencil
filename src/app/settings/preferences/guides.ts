import { useLocalStorage } from '@vueuse/core'

import { siteProfile } from '@/app/settings/site-profile'

export const guidesShown = useLocalStorage(
  () => 'op-guides-visible:' + (siteProfile.value ? 'user:' + siteProfile.value.id : 'guest'),
  true,
  { writeDefaults: false, flush: 'sync' }
)

export function toggleGuides() {
  guidesShown.value = !guidesShown.value
}
