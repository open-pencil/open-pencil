<script setup lang="ts">
import { tryOnScopeDispose } from '@vueuse/core'
import { AlertDialogCancel, DialogClose } from 'reka-ui'
import { computed, type Component } from 'vue'
import IconActivity from '~icons/lucide/activity'
import IconBell from '~icons/lucide/bell'
import IconBlocks from '~icons/lucide/blocks'
import IconBookOpen from '~icons/lucide/book-open'
import IconChartNoAxesCombined from '~icons/lucide/chart-no-axes-combined'
import IconCloud from '~icons/lucide/cloud'
import IconDatabase from '~icons/lucide/database'
import IconMessageSquareText from '~icons/lucide/message-square-text'
import IconPenTool from '~icons/lucide/pen-tool'
import IconPlug from '~icons/lucide/plug'
import IconSettings from '~icons/lucide/settings'
import IconShield from '~icons/lucide/shield'
import IconSlidersHorizontal from '~icons/lucide/sliders-horizontal'
import IconSparkles from '~icons/lucide/sparkles'
import IconType from '~icons/lucide/type'

import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
import { useMessages } from '@open-pencil/vue/i18n'

import { CLOUD_INCLUDED } from '@/app/cloud/integration'
import {
  settingsDialogOpen,
  registerSettingsNavigation,
  settingsDialogSection,
  type SettingsSection
} from '@/app/settings/dialog'
import { MCP_SETTINGS_ENABLED } from '@/app/settings/mcp/feature'
import { provideSettingsNavigation } from '@/app/settings/navigation/use'
import CampaignNoteHost from '@/components/campaigns/CampaignNoteHost.vue'
import { CloudSettingsSection } from '@/components/cloud/integration'
import ChatSettingsSection from '@/components/settings/chat/ChatSettingsSection.vue'
import DiagnosticsSettingsPanel from '@/components/settings/diagnostics/DiagnosticsSettingsPanel.vue'
import EditorSettingsPanel from '@/components/settings/editor/EditorSettingsPanel.vue'
import FontSettingsPanel from '@/components/settings/fonts/FontSettingsPanel.vue'
import GeneralSettingsPanel from '@/components/settings/general/GeneralSettingsPanel.vue'
import SettingsBreadcrumb from '@/components/settings/layout/SettingsBreadcrumb.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import MCPWorkspacePanel from '@/components/settings/mcp/MCPWorkspacePanel.vue'
import MediaSettingsPanel from '@/components/settings/media/MediaSettingsPanel.vue'
import ModelsPanel from '@/components/settings/models/ModelsPanel.vue'
import NotificationSettingsSection from '@/components/settings/notifications/NotificationSettingsSection.vue'
import PrivacySettingsPanel from '@/components/settings/privacy/PrivacySettingsPanel.vue'
import PromptsSettingsPanel from '@/components/settings/prompts/PromptsSettingsPanel.vue'
import SkillsSettingsPanel from '@/components/settings/skills/SkillsSettingsPanel.vue'
import StorageSettingsPanel from '@/components/settings/storage/StorageSettingsPanel.vue'
import ToolAccessSettingsPanel from '@/components/settings/tool-access/ToolAccessSettingsPanel.vue'
import UsageSettingsPanel from '@/components/settings/usage/UsageSettingsPanel.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppAlertDialogRoot,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import {
  AppTabsContent,
  AppTabsHeading,
  AppTabsList,
  AppTabsRoot,
  AppTabsTrigger
} from '@/components/ui/tabs'

const { isMobile } = useViewportKind()
const settings = useMessages('settings')
const common = useMessages('common')
const navigation = provideSettingsNavigation()
tryOnScopeDispose(registerSettingsNavigation(navigation.request))
const { editing, confirming, crumb } = navigation
interface SectionItem {
  value: SettingsSection
  label: string
  icon: Component
}

/** The sidebar's pages, grouped as macOS and VS Code group their settings. */
const groups = computed<{ label: string; sections: SectionItem[] }[]>(() => [
  {
    label: settings.value.groupApp,
    sections: [
      { value: 'general', label: settings.value.general, icon: IconSettings },
      { value: 'editor', label: settings.value.editor, icon: IconPenTool },
      { value: 'fonts', label: settings.value.fonts, icon: IconType },
      { value: 'storage', label: settings.value.storage, icon: IconDatabase },
      { value: 'notifications', label: settings.value.notifications, icon: IconBell },
      ...(CLOUD_INCLUDED
        ? [{ value: 'cloud' as const, label: settings.value.cloud, icon: IconCloud }]
        : [])
    ]
  },
  {
    label: settings.value.groupAI,
    sections: [
      { value: 'ai', label: settings.value.models, icon: IconSparkles },
      { value: 'tools', label: settings.value.toolAccess, icon: IconSlidersHorizontal },
      { value: 'skills', label: settings.value.skills, icon: IconBookOpen },
      { value: 'prompts', label: settings.value.prompts, icon: IconMessageSquareText },
      { value: 'services', label: settings.value.integrations, icon: IconBlocks },
      ...(MCP_SETTINGS_ENABLED
        ? [{ value: 'mcp' as const, label: settings.value.mcp, icon: IconPlug }]
        : []),
      { value: 'usage', label: settings.value.usage, icon: IconChartNoAxesCombined }
    ]
  },
  {
    label: settings.value.groupDataAndPrivacy,
    sections: [
      { value: 'privacy', label: settings.value.privacy, icon: IconShield },
      { value: 'diagnostics', label: settings.value.diagnostics, icon: IconActivity }
    ]
  }
])
const sections = computed(() => groups.value.flatMap((group) => group.sections))
const selectGroups = computed(() =>
  groups.value.map((group) => ({
    label: group.label,
    options: group.sections.map(({ value, label }) => ({ value, label }))
  }))
)
function onSectionChange(section: string | number): void {
  const match = sections.value.find((item) => item.value === section)
  if (!match || match.value === settingsDialogSection.value) return
  navigation.request(() => {
    settingsDialogSection.value = match.value
  })
}
/** The page an editor was opened from, picked again in the sidebar, leads back to its list. */
function onTriggerClick(section: string): void {
  if (section === settingsDialogSection.value && editing.value) navigation.back()
}
function onOpenChange(open: boolean): void {
  if (open) settingsDialogOpen.value = true
  else
    navigation.request(
      () => {
        settingsDialogOpen.value = false
      },
      { closesWindow: true }
    )
}
</script>

<template>
  <AppDialogRoot
    :open="settingsDialogOpen"
    size="xl"
    :ui="{ content: 'w-[min(52.5rem,96vw)]' }"
    height="full"
    data-test-id="app-settings-dialog"
    @update:open="onOpenChange"
  >
    <AppDialogHeader :heading="settings.title" :description="settings.description">
      <!-- An open editor turns the title into the path back to where it was opened from. On a
           phone the section picker below already names the section, so the path starts at the
           list. -->
      <template v-if="crumb" #title>
        <SettingsBreadcrumb
          :steps="isMobile ? [crumb.parent] : [settings.title, crumb.parent]"
          :current="crumb.title"
          @back="navigation.back()"
        />
      </template>
    </AppDialogHeader>

    <AppTabsRoot
      :model-value="settingsDialogSection"
      @update:model-value="onSectionChange"
      :orientation="isMobile ? 'horizontal' : 'vertical'"
    >
      <div v-if="isMobile" class="shrink-0 border-b border-border p-3">
        <AppSelect
          :model-value="settingsDialogSection"
          :groups="selectGroups"
          :label="settings.title"
          :ui="{ trigger: 'w-full' }"
          @update:model-value="onSectionChange"
        />
      </div>
      <AppTabsList v-show="!isMobile" :label="settings.title">
        <template v-for="group in groups" :key="group.label">
          <AppTabsHeading>{{ group.label }}</AppTabsHeading>
          <AppTabsTrigger
            v-for="section in group.sections"
            :key="section.value"
            :value="section.value"
            :data-test-id="`settings-section-${section.value}`"
            @click="onTriggerClick(section.value)"
          >
            <template #leading><component :is="section.icon" class="size-3.5" /></template>
            {{ section.label }}
          </AppTabsTrigger>
        </template>
      </AppTabsList>

      <AppTabsContent value="general" as-child>
        <SettingsPage><GeneralSettingsPanel /></SettingsPage>
      </AppTabsContent>
      <AppTabsContent value="editor" as-child>
        <EditorSettingsPanel />
      </AppTabsContent>
      <AppTabsContent value="fonts" as-child>
        <FontSettingsPanel />
      </AppTabsContent>
      <AppTabsContent value="storage" as-child>
        <StorageSettingsPanel />
      </AppTabsContent>
      <AppTabsContent value="notifications" as-child>
        <SettingsPage><NotificationSettingsSection /></SettingsPage>
      </AppTabsContent>
      <AppTabsContent v-if="CLOUD_INCLUDED" value="cloud" as-child>
        <CloudSettingsSection />
      </AppTabsContent>
      <AppTabsContent value="ai" as-child>
        <section class="flex min-h-0 min-w-0 flex-1 flex-col" data-test-id="settings-ai-panel">
          <ModelsPanel>
            <template #campaign><CampaignNoteHost placement="settings-models" /></template>
            <ChatSettingsSection />
          </ModelsPanel>
        </section>
      </AppTabsContent>
      <AppTabsContent value="tools" as-child>
        <ToolAccessSettingsPanel target="ai" />
      </AppTabsContent>
      <AppTabsContent value="skills" as-child>
        <SkillsSettingsPanel />
      </AppTabsContent>
      <AppTabsContent value="prompts" as-child>
        <PromptsSettingsPanel />
      </AppTabsContent>
      <AppTabsContent value="services" as-child>
        <MediaSettingsPanel>
          <template #campaign><CampaignNoteHost placement="settings-integrations" /></template>
        </MediaSettingsPanel>
      </AppTabsContent>
      <AppTabsContent v-if="MCP_SETTINGS_ENABLED" value="mcp" as-child>
        <MCPWorkspacePanel />
      </AppTabsContent>
      <AppTabsContent value="usage" as-child>
        <SettingsPage>
          <UsageSettingsPanel>
            <template #campaign><CampaignNoteHost placement="settings-usage" /></template>
          </UsageSettingsPanel>
        </SettingsPage>
      </AppTabsContent>
      <AppTabsContent value="privacy" as-child>
        <SettingsPage><PrivacySettingsPanel /></SettingsPage>
      </AppTabsContent>
      <AppTabsContent value="diagnostics" as-child>
        <SettingsPage><DiagnosticsSettingsPanel /></SettingsPage>
      </AppTabsContent>
    </AppTabsRoot>

    <AppDialogFooter v-if="!editing">
      <DialogClose as-child>
        <AppButton color="primary" variant="solid" data-test-id="app-settings-done">
          {{ common.done }}
        </AppButton>
      </DialogClose>
    </AppDialogFooter>
  </AppDialogRoot>
  <AppAlertDialogRoot :open="confirming" @update:open="!$event && navigation.keepEditing()">
    <AppDialogHeader
      :heading="settings.discardChanges"
      :description="settings.discardChangesDescription"
      :show-close="false"
    />
    <AppDialogFooter>
      <AlertDialogCancel as-child
        ><AppButton>{{ settings.keepEditing }}</AppButton></AlertDialogCancel
      >
      <AppButton color="error" variant="solid" @click="navigation.discard">{{
        settings.discard
      }}</AppButton>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
