<script setup lang="ts">
import { isEqual } from 'es-toolkit'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { DEFAULT_FRAME_HEADER } from '@/app/editor/frame-header/layout'
import { applyFrameHeader } from '@/app/settings/preferences/apply'
import { appPreferences } from '@/app/settings/preferences/store'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'

import FrameHeaderList from './FrameHeaderList.vue'

/** What the canvas shows in the titles above frames and components: marks and buttons. */
const settings = useMessages('settings')
const layout = computed({
  get: () => appPreferences.value.frameHeader,
  set: applyFrameHeader
})
function reset() {
  layout.value = structuredClone(DEFAULT_FRAME_HEADER)
}

const modified = computed(() => {
  const { hiddenMarks, ...rest } = layout.value
  const { hiddenMarks: defaultHidden, ...defaults } = DEFAULT_FRAME_HEADER
  return !isEqual(rest, defaults) || !isEqual(new Set(hiddenMarks), new Set(defaultHidden))
})
</script>

<template>
  <SettingsSection data-test-id="settings-frame-header" :modified="modified" @reset="reset">
    <template #title>{{ settings.frameHeader }}</template>
    <template #description>{{ settings.frameHeaderDescription }}</template>
    <div class="flex flex-col gap-4">
      <FrameHeaderList v-model="layout" list="marks" :label="settings.frameHeaderMarks" />
      <FrameHeaderList v-model="layout" list="actions" :label="settings.frameHeaderActions" />
    </div>
  </SettingsSection>
</template>
