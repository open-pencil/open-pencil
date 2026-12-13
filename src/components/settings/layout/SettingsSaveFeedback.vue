<script setup lang="ts">
import { compact } from 'es-toolkit'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { SettingsSaveResult } from '@/app/settings/save-result'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

const { error, result } = defineProps<{
  /** Why the save failed, shown under the heading. */
  error?: string | null
  result?: SettingsSaveResult | null
}>()
const settings = useMessages('settings')
const failed = computed(() => Boolean(error) || result === 'failed' || result === 'partial')
const tone = computed(() => (result === 'partial' ? 'warning' : 'error'))
const description = computed(
  () =>
    compact([error, result === 'partial' ? settings.value.partialSaveWarning : null]).join(' ') ||
    undefined
)
</script>

<template>
  <AppAlert v-if="failed" :tone="tone" :heading="settings.saveFailed" :description="description" />
</template>
