<script setup lang="ts">
import { computed } from 'vue'

import { useMessages, useLocale } from '@open-pencil/vue/i18n'

import {
  appPreferences,
  DEFAULT_APP_PREFERENCES,
  updateNavigationPreferences,
  ZOOM_SPEEDS,
  type ZoomSpeed
} from '@/app/settings/preferences/store'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { settingsSelectUI } from '@/theme/settings/controls'

const settings = useMessages('settings')
const { locale } = useLocale()

const zoomSpeed = computed<ZoomSpeed>({
  get: () => appPreferences.value.navigation.zoomSpeed,
  set: (value) => updateNavigationPreferences({ zoomSpeed: value })
})

const scrubbyZoom = computed<boolean>({
  get: () => appPreferences.value.navigation.scrubbyZoom,
  set: (value) => updateNavigationPreferences({ scrubbyZoom: value })
})

const defaultZoomSpeed = DEFAULT_APP_PREFERENCES.navigation.zoomSpeed
const defaultScrubbyZoom = DEFAULT_APP_PREFERENCES.navigation.scrubbyZoom

const zoomSpeedOptions = computed(() => {
  const format = new Intl.NumberFormat(locale.value)
  return ZOOM_SPEEDS.map((value) => ({ value, label: `${format.format(value)}×` }))
})
</script>

<template>
  <SettingsSection>
    <template #title>{{ settings.navigation }}</template>
    <template #description>{{ settings.navigationDescription }}</template>

    <SettingsGroup>
      <SettingsRow
        :label="settings.zoomSpeed"
        :description="settings.zoomSpeedDescription"
        :modified="zoomSpeed !== defaultZoomSpeed"
        @reset="zoomSpeed = defaultZoomSpeed"
      >
        <AppSelect
          v-model="zoomSpeed"
          :label="settings.zoomSpeed"
          :options="zoomSpeedOptions"
          :ui="settingsSelectUI"
          data-test-id="settings-zoom-speed"
        />
      </SettingsRow>
      <SettingsRow
        as="label"
        :label="settings.scrubbyZoom"
        :description="settings.scrubbyZoomDescription"
        :modified="scrubbyZoom !== defaultScrubbyZoom"
        @reset="scrubbyZoom = defaultScrubbyZoom"
      >
        <AppSwitch
          v-model="scrubbyZoom"
          :label="settings.scrubbyZoom"
          data-test-id="settings-scrubby-zoom"
        />
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
