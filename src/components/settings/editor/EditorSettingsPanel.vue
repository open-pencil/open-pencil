<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from 'vue'

import { settingsDialogAnchor, type SettingsAnchor } from '@/app/settings/dialog'
import FrameHeaderSettingsSection from '@/components/settings/frame-header/FrameHeaderSettingsSection.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import ToolbarSettingsPanel from '@/components/settings/toolbar/ToolbarSettingsPanel.vue'

import CodeComponentsSettingsSection from './CodeComponentsSettingsSection.vue'
import ImportSettingsSection from './ImportSettingsSection.vue'
import NavigationSettingsSection from './NavigationSettingsSection.vue'
import SnappingSettingsSection from './SnappingSettingsSection.vue'

/** How the canvas and its tools behave: snapping, navigation, importing, the toolbar, and frame headers. */
const toolbar = useTemplateRef<HTMLElement>('toolbar')
const frameHeader = useTemplateRef<HTMLElement>('frameHeader')

// Customize toolbar opens this page on the toolbar, and Customize frame header on that.
watch(
  settingsDialogAnchor,
  async (anchor: SettingsAnchor | null) => {
    if (!anchor) return
    await nextTick()
    const section = anchor === 'toolbar' ? toolbar.value : frameHeader.value
    section?.scrollIntoView({ block: 'start' })
    settingsDialogAnchor.value = null
  },
  { immediate: true }
)
</script>

<template>
  <SettingsPage data-test-id="settings-editor-panel">
    <div class="flex flex-col gap-6">
      <SnappingSettingsSection />
      <NavigationSettingsSection />
      <ImportSettingsSection />
      <CodeComponentsSettingsSection />
      <div ref="toolbar" class="scroll-mt-4">
        <ToolbarSettingsPanel />
      </div>
      <div ref="frameHeader" class="scroll-mt-4">
        <FrameHeaderSettingsSection />
      </div>
    </div>
  </SettingsPage>
</template>
