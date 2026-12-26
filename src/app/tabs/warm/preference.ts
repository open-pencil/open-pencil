import { computed } from 'vue'

import { appPreferences, storedPreferences } from '@/app/settings/preferences/store'

import { resolveWarmTabs } from './limit'

/** How many tabs keep their editor while another is in front; Settings › General changes it. */
export const warmTabs = computed({
  get: () => resolveWarmTabs(appPreferences.value.tabs.warmEditors),
  set: (value: number) => {
    appPreferences.value = {
      ...storedPreferences(),
      tabs: { ...storedPreferences().tabs, warmEditors: resolveWarmTabs(value) }
    }
  }
})
