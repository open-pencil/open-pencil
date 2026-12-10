<script setup lang="ts">
import { computed, onMounted } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { useCacheSettings } from '@/app/cache/settings/use'
import { isTauri } from '@/app/tauri/env'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppSkeleton from '@/components/ui/feedback/AppSkeleton.vue'
import { formatBytes } from '@/components/ui/feedback/progress'

/** What the desktop app keeps in its cache folder, and clearing it. */
const settings = useMessages('settings')
const { usage, busy, outcome, refresh, clear } = useCacheSettings()

/** Only the desktop app keeps a cache folder; its sizes show once the first scan finishes. */
const desktop = isTauri()
const rows = computed(() => {
  const value = usage.value
  return [
    { label: settings.value.cacheFonts, bytes: value?.fonts.bytes ?? null },
    { label: settings.value.cachePreviews, bytes: value?.previews.bytes ?? null },
    { label: settings.value.cacheOther, bytes: value?.other.bytes ?? null }
  ]
})
const empty = computed(() => rows.value.every((row) => !row.bytes))

onMounted(refresh)
</script>

<template>
  <SettingsSection v-if="desktop" data-test-id="settings-cache">
    <template #title>{{ settings.cache }}</template>
    <template #description>{{ settings.cacheDescription }}</template>
    <template #actions>
      <AppButton
        size="sm"
        variant="outline"
        :disabled="busy || empty"
        data-test-id="settings-cache-clear"
        @click="clear"
      >
        {{ settings.clearCache }}
      </AppButton>
    </template>
    <SettingsGroup>
      <SettingsRow v-for="row in rows" :key="row.label" :label="row.label">
        <span v-if="row.bytes !== null" class="text-xs text-muted tabular-nums">
          {{ formatBytes(row.bytes) }}
        </span>
        <AppSkeleton v-else class="h-3 w-12" />
      </SettingsRow>
    </SettingsGroup>
    <AppAlert v-if="outcome === 'failed'" tone="error" :heading="settings.cacheClearFailed" />
  </SettingsSection>
</template>
