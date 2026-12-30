<script setup lang="ts">
import { isEqual } from 'es-toolkit'
import { computed } from 'vue'

import { formatShortcut } from '@open-pencil/vue/editor/commands'
import { type Locale, useMessages, useLocale } from '@open-pencil/vue/i18n'

import { recoveryEnabled, setRecoveryEnabled } from '@/app/document/recovery/preferences'
import { isRightToLeftLocale, mirrorInterfacePreference } from '@/app/i18n/direction'
import { DEFAULT_RECENT_FILES_LIMIT } from '@/app/recent-files/limit'
import { recentFilesAvailable, recentFilesLimit } from '@/app/recent-files/preferences'
import { RECENT_FILES_LIMIT_MIN, RECENT_FILES_LIMIT_MAX } from '@/app/recent-files/schema'
import {
  appPreferences,
  DEFAULT_APP_PREFERENCES,
  INTERFACE_SCALES,
  updateAccentPreference,
  updateFullscreenShortcut
} from '@/app/settings/preferences/store'
import { DEFAULT_THEME } from '@/app/settings/theme'
import { DEFAULT_ACCENT } from '@/app/shell/accent/palette'
import { interfaceScalePreference } from '@/app/shell/interface-scale'
import { animationPreference } from '@/app/shell/motion'
import { useAppTheme } from '@/app/shell/theme'
import { WINDOW_FRAME_CHOOSABLE, windowFramePreference } from '@/app/shell/title-bar'
import { FULLSCREEN_SHORTCUT } from '@/app/shell/title-bar/keys'
import { DEFAULT_WARM_TABS } from '@/app/tabs/warm/limit'
import { warmTabs } from '@/app/tabs/warm/preference'
import { WARM_TABS_MAX, WARM_TABS_MIN } from '@/app/tabs/warm/schema'
import CredentialSettingsSection from '@/components/settings/credentials/CredentialSettingsSection.vue'
import AccentColorPicker from '@/components/settings/general/AccentColorPicker.vue'
import CacheSettingsSection from '@/components/settings/general/CacheSettingsSection.vue'
import CollaborationNameSection from '@/components/settings/general/CollaborationNameSection.vue'
import SupportSettingsSection from '@/components/settings/general/SupportSettingsSection.vue'
import UpdatesSettingsSection from '@/components/settings/general/UpdatesSettingsSection.vue'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import PresetNumberField from '@/components/ui/input/PresetNumberField.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { settingsSelectUI } from '@/theme/settings/controls'

const menu = useMessages('menu')
const recovery = useMessages('recovery')
const settings = useMessages('settings')
const { availableLocales, locale, localeLabels, setLocale } = useLocale()

const showRecentFiles = recentFilesAvailable()
const recentFilesPresets = [10, 25, 50, 100]
const recentFilesRangeMessage = computed(() =>
  settings.value.recentFilesLimitRange({ min: RECENT_FILES_LIMIT_MIN, max: RECENT_FILES_LIMIT_MAX })
)

const warmTabsPresets = [0, 3, 5, 10]
const warmTabsRangeMessage = computed(() =>
  settings.value.warmTabsRange({ min: WARM_TABS_MIN, max: WARM_TABS_MAX })
)

const { theme } = useAppTheme()

const language = computed<Locale>({
  get: () => locale.value,
  set: setLocale
})

const languageOptions = availableLocales.map((value) => ({
  value,
  label: localeLabels[value]
}))

const defaultAnimations = DEFAULT_APP_PREFERENCES.appearance.animations
const defaultWindowFrame = DEFAULT_APP_PREFERENCES.appearance.windowFrame
const defaultRecovery = DEFAULT_APP_PREFERENCES.recovery.enabled
const accentModified = computed(
  () => !isEqual(appPreferences.value.appearance.accent, DEFAULT_ACCENT)
)

const preserveUnsavedWork = computed({
  get: () => recoveryEnabled.value,
  set: setRecoveryEnabled
})
const defaultInterfaceScale = DEFAULT_APP_PREFERENCES.appearance.interfaceScale
const defaultMirror = DEFAULT_APP_PREFERENCES.appearance.mirrorInterface
const defaultFullscreenShortcut = DEFAULT_APP_PREFERENCES.appearance.fullscreenShortcut
const fullscreenShortcut = computed<boolean>({
  get: () => appPreferences.value.appearance.fullscreenShortcut,
  set: updateFullscreenShortcut
})
const fullscreenShortcutLabel = computed(() =>
  settings.value.fullscreenShortcut({ shortcut: formatShortcut(FULLSCREEN_SHORTCUT) ?? '' })
)
const interfaceScaleOptions = computed(() => {
  const format = new Intl.NumberFormat(locale.value, { style: 'percent' })
  return INTERFACE_SCALES.map((value) => ({ value, label: format.format(value / 100) }))
})
</script>

<template>
  <section class="flex flex-col gap-6" data-test-id="settings-general-panel">
    <SettingsSection>
      <template #title>{{ menu.language }}</template>
      <template #description>{{ settings.languageDescription }}</template>
      <SettingsGroup>
        <SettingsRow as="label" :label="menu.language">
          <AppSelect
            v-model="language"
            :label="menu.language"
            :options="languageOptions"
            :ui="settingsSelectUI"
            data-test-id="settings-language"
          />
        </SettingsRow>
        <SettingsRow
          v-if="isRightToLeftLocale(locale)"
          as="label"
          :label="settings.mirrorInterface"
          :description="settings.mirrorInterfaceDescription"
          :modified="mirrorInterfacePreference !== defaultMirror"
          @reset="mirrorInterfacePreference = defaultMirror"
        >
          <AppSwitch
            v-model="mirrorInterfacePreference"
            :label="settings.mirrorInterface"
            data-test-id="settings-mirror-interface"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <SettingsSection>
      <template #title>{{ settings.appearance }}</template>
      <SettingsGroup>
        <SettingsRow
          :label="settings.interfaceScale"
          :description="settings.interfaceScaleDescription"
          :modified="interfaceScalePreference !== defaultInterfaceScale"
          class="flex-wrap"
          @reset="interfaceScalePreference = defaultInterfaceScale"
        >
          <AppSelect
            v-model="interfaceScalePreference"
            :label="settings.interfaceScale"
            :options="interfaceScaleOptions"
            :ui="settingsSelectUI"
            data-test-id="settings-interface-scale"
          />
        </SettingsRow>
        <SettingsRow
          as="label"
          :label="menu.theme"
          :modified="theme !== DEFAULT_THEME"
          @reset="theme = DEFAULT_THEME"
        >
          <AppSelect
            v-model="theme"
            :label="menu.theme"
            :options="[
              { value: 'auto', label: menu.themeAuto },
              { value: 'light', label: menu.themeLight },
              { value: 'dark', label: menu.themeDark }
            ]"
            :ui="settingsSelectUI"
          />
        </SettingsRow>
        <SettingsRow
          v-if="WINDOW_FRAME_CHOOSABLE"
          as="label"
          :label="settings.windowFrame"
          :description="settings.windowFrameDescription"
          :modified="windowFramePreference !== defaultWindowFrame"
          @reset="windowFramePreference = defaultWindowFrame"
        >
          <AppSelect
            v-model="windowFramePreference"
            :label="settings.windowFrame"
            :options="[
              { value: 'system', label: settings.windowFrameSystem },
              { value: 'compact', label: settings.windowFrameCompact }
            ]"
            :ui="settingsSelectUI"
            data-test-id="settings-window-frame"
          />
        </SettingsRow>
        <SettingsRow
          :label="settings.accentColor"
          :modified="accentModified"
          class="flex-wrap gap-y-2"
          @reset="updateAccentPreference({ ...DEFAULT_ACCENT })"
        >
          <AccentColorPicker />
        </SettingsRow>
        <SettingsRow
          as="label"
          :label="settings.animations"
          :modified="animationPreference !== defaultAnimations"
          @reset="animationPreference = defaultAnimations"
        >
          <AppSelect
            v-model="animationPreference"
            :label="settings.animations"
            :options="[
              { value: 'system', label: settings.animationsSystem },
              { value: 'off', label: settings.animationsOff }
            ]"
            :ui="settingsSelectUI"
          />
        </SettingsRow>
        <SettingsRow
          as="label"
          :label="fullscreenShortcutLabel"
          :description="settings.fullscreenShortcutDescription"
          :modified="fullscreenShortcut !== defaultFullscreenShortcut"
          @reset="fullscreenShortcut = defaultFullscreenShortcut"
        >
          <AppSwitch
            v-model="fullscreenShortcut"
            :label="fullscreenShortcutLabel"
            data-test-id="settings-fullscreen-shortcut"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <CollaborationNameSection />

    <SettingsSection>
      <template #title>{{ recovery.settingsTitle }}</template>

      <SettingsGroup>
        <SettingsRow
          as="label"
          :label="recovery.preserveUnsavedWork"
          :description="recovery.preserveUnsavedWorkDescription"
          :modified="preserveUnsavedWork !== defaultRecovery"
          @reset="preserveUnsavedWork = defaultRecovery"
        >
          <AppSwitch
            v-model="preserveUnsavedWork"
            :label="recovery.preserveUnsavedWork"
            data-test-id="settings-recovery-enabled"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <SettingsSection v-if="showRecentFiles">
      <template #title>{{ settings.recentFiles }}</template>
      <template #description>{{ settings.recentFilesDescription }}</template>
      <SettingsGroup>
        <SettingsRow
          :label="settings.recentFilesLimit"
          class="max-sm:flex-col max-sm:items-stretch"
          :modified="recentFilesLimit !== DEFAULT_RECENT_FILES_LIMIT"
          @reset="recentFilesLimit = DEFAULT_RECENT_FILES_LIMIT"
        >
          <PresetNumberField
            v-model:number="recentFilesLimit"
            :presets="recentFilesPresets"
            :min="RECENT_FILES_LIMIT_MIN"
            :max="RECENT_FILES_LIMIT_MAX"
            :label="settings.recentFilesLimit"
            :custom-label="settings.recentFilesLimitCustom"
            :range-message="recentFilesRangeMessage"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <SettingsSection>
      <template #title>{{ settings.tabs }}</template>
      <template #description>{{ settings.tabsDescription }}</template>
      <SettingsGroup>
        <SettingsRow
          :label="settings.warmTabs"
          class="max-sm:flex-col max-sm:items-stretch"
          :modified="warmTabs !== DEFAULT_WARM_TABS"
          @reset="warmTabs = DEFAULT_WARM_TABS"
        >
          <PresetNumberField
            v-model:number="warmTabs"
            :presets="warmTabsPresets"
            :min="WARM_TABS_MIN"
            :max="WARM_TABS_MAX"
            :label="settings.warmTabs"
            :custom-label="settings.warmTabsCustom"
            :range-message="warmTabsRangeMessage"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <UpdatesSettingsSection />

    <CacheSettingsSection />

    <CredentialSettingsSection />

    <SupportSettingsSection />
  </section>
</template>
