import { afterEach, expect, test } from 'bun:test'

import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { DEFAULT_WARM_TABS } from '@/app/tabs/warm/limit'
import { warmTabs } from '@/app/tabs/warm/preference'
import { WARM_TABS_MAX, WARM_TABS_MIN } from '@/app/tabs/warm/schema'

afterEach(() => {
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
})

test('tabs keep their editor up to the count chosen, none at all included', () => {
  expect(warmTabs.value).toBe(DEFAULT_WARM_TABS)
  warmTabs.value = WARM_TABS_MIN
  expect(appPreferences.value.tabs.warmEditors).toBe(WARM_TABS_MIN)
  warmTabs.value = WARM_TABS_MAX
  expect(warmTabs.value).toBe(WARM_TABS_MAX)
})

test('a count outside the range or not whole keeps the default', () => {
  for (const value of [WARM_TABS_MAX + 1, -1, 2.5, Number.NaN]) {
    warmTabs.value = value
    expect(warmTabs.value).toBe(DEFAULT_WARM_TABS)
  }
})
