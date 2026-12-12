<script setup lang="ts">
import { computed, onMounted } from 'vue'

import {
  DEFAULT_WEB_FONT_PROVIDER_SETTINGS,
  WEB_FONT_PROVIDER_IDS,
  WEB_FONT_PROVIDER_LABELS
} from '@open-pencil/core/text'
import type { WebFontProviderId } from '@open-pencil/core/text'
import { useMessages } from '@open-pencil/vue/i18n'

import { DEFAULT_ONLINE_FONTS } from '@/app/editor/fonts'
import { keepsDownloadedFonts } from '@/app/editor/fonts/cache'
import { useFontSettings } from '@/app/settings/fonts/use'
import { isTauri } from '@/app/tauri/env'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/**
 * Where text gets its fonts: the system's, online providers', the downloaded cache wherever
 * downloads are kept, and on desktop fallback packs.
 */
const fonts = useMessages('fonts')
const common = useMessages('common')
/** The desktop app reads the system fonts and keeps fallback packs on disk. */
const desktop = isTauri()
const keepsDownloads = keepsDownloadedFonts()
const {
  accessState,
  accessStateLabel,
  busyAction,
  cacheCount,
  cacheSize,
  cacheUpdatedLabel,
  canRequestLocalFonts,
  status,
  onlineFontsEnabled,
  fontProviderSettings,
  clearCache,
  fontsKept,
  keepFonts,
  downloadFallbacks,
  refreshSummary,
  requestAccess,
  setFontProviderEnabled,
  setOnlineFontsEnabled
} = useFontSettings()

const online = computed(() => onlineFontsEnabled.value)
const providerEnabled = (provider: WebFontProviderId) => fontProviderSettings.value[provider]

onMounted(() => {
  void refreshSummary()
})
</script>

<template>
  <SettingsPage data-test-id="font-settings-panel">
    <div class="flex flex-col gap-6">
      <SettingsSection>
        <template #title>{{ fonts.settingsTitle }}</template>
        <template #description>{{
          desktop ? fonts.settingsDesktopDescription : fonts.settingsBrowserDescription
        }}</template>
        <SettingsGroup>
          <SettingsRow
            :label="fonts.systemFontAccess"
            :description="
              accessState === 'granted' ? fonts.systemFontsAvailable : fonts.allowBrowserFontAccess
            "
          >
            <AppButton
              v-if="canRequestLocalFonts"
              variant="outline"
              data-test-id="font-settings-request-access"
              :loading="busyAction === 'access'"
              :disabled="busyAction !== null"
              @click="requestAccess"
            >
              {{ common.allow }}
            </AppButton>
            <span v-else class="text-xs text-surface">{{ accessStateLabel }}</span>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection>
        <template #title>{{ fonts.onlineFontProviders }}</template>
        <template #description>{{ fonts.downloadMissingWebFonts }}</template>
        <SettingsGroup>
          <SettingsRow
            as="label"
            :label="fonts.onlineFonts"
            :modified="online !== DEFAULT_ONLINE_FONTS"
            :reset-disabled="busyAction !== null"
            @reset="setOnlineFontsEnabled(DEFAULT_ONLINE_FONTS)"
          >
            <AppSwitch
              :model-value="online"
              :label="fonts.onlineFonts"
              :disabled="busyAction !== null"
              @update:model-value="setOnlineFontsEnabled"
            />
          </SettingsRow>
          <SettingsRow
            v-for="provider in WEB_FONT_PROVIDER_IDS"
            :key="provider"
            as="label"
            :label="WEB_FONT_PROVIDER_LABELS[provider]"
            :modified="providerEnabled(provider) !== DEFAULT_WEB_FONT_PROVIDER_SETTINGS[provider]"
            :reset-disabled="busyAction !== null || !online"
            @reset="setFontProviderEnabled(provider, DEFAULT_WEB_FONT_PROVIDER_SETTINGS[provider])"
          >
            <AppSwitch
              :model-value="providerEnabled(provider)"
              :label="WEB_FONT_PROVIDER_LABELS[provider]"
              :disabled="busyAction !== null || !online"
              @update:model-value="setFontProviderEnabled(provider, $event)"
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection v-if="keepsDownloads">
        <template #title>{{ fonts.downloadedCache }}</template>
        <SettingsGroup>
          <SettingsRow
            :label="`${fonts.cachedFontCount(cacheCount)} · ${cacheSize}`"
            :description="desktop ? `${common.lastUpdated}: ${cacheUpdatedLabel}` : undefined"
          >
            <span class="flex gap-2">
              <AppButton
                variant="outline"
                data-test-id="font-settings-refresh-cache"
                :disabled="busyAction !== null"
                @click="refreshSummary"
              >
                {{ common.refresh }}
              </AppButton>
              <AppButton
                variant="outline"
                data-test-id="font-settings-clear-cache"
                :loading="busyAction === 'clear'"
                :disabled="busyAction !== null || cacheCount === 0"
                @click="clearCache"
              >
                {{ fonts.clearCache }}
              </AppButton>
            </span>
          </SettingsRow>
          <SettingsRow
            v-if="fontsKept !== null"
            :label="fonts.keepDownloadedFonts"
            :description="fonts.keepDownloadedFontsDescription"
          >
            <span v-if="fontsKept" class="text-xs text-muted">{{ fonts.downloadedFontsKept }}</span>
            <AppButton
              v-else
              variant="outline"
              data-test-id="font-settings-keep-fonts"
              :loading="busyAction === 'keep'"
              :disabled="busyAction !== null"
              @click="keepFonts"
            >
              {{ fonts.keep }}
            </AppButton>
          </SettingsRow>
          <SettingsRow
            v-if="desktop"
            :label="fonts.fallbackPacks"
            :description="fonts.downloadFallbackPacksDescription"
          >
            <AppButton
              variant="outline"
              data-test-id="font-settings-download-fallbacks"
              :loading="busyAction === 'download'"
              :disabled="busyAction !== null"
              @click="downloadFallbacks"
            >
              {{ common.download }}
            </AppButton>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <p v-if="status" role="status" class="text-2xs leading-relaxed text-muted">
        {{ status }}
      </p>
    </div>
  </SettingsPage>
</template>
