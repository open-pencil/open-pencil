<script setup lang="ts">
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import { resolveEditorProfile } from '@open-pencil/core'
import { useMessages } from '@open-pencil/vue/i18n'
import { vTestId } from '@open-pencil/vue/testing'

import { useEditorStore } from '@/app/editor/active-store'
import AppMenu from '@/components/shell/AppMenu.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import splitterTheme from '@/theme/splitter'

import AssetsPanel from './assets-panel/AssetsPanel.vue'
import FindPanel from './find/FindPanel.vue'
import LayerTree from './LayerTree/LayerTree.vue'
import PagesPanel from './PagesPanel.vue'
import SlidesPanel from './slides/SlidesPanel.vue'

const store = useEditorStore()
const filmstrip = computed(() => resolveEditorProfile(store.state).filmstrip)
const menu = useMessages('menu')
const panels = useMessages('panels')
const activePanel = ref<'file' | 'assets'>('file')
const panelModel = computed({
  get: () => activePanel.value,
  set: (value: string) => {
    if (value === 'file' || value === 'assets') activePanel.value = value
  }
})
const panelOptions = computed(() => [
  { value: 'file', label: menu.value.file },
  { value: 'assets', label: panels.value.assets }
])
const panelTabsUI = { root: 'w-full' }
const splitterStyles = tv(splitterTheme)({ direction: 'vertical' })
</script>

<template>
  <aside
    data-test-id="layers-panel"
    class="flex min-w-0 flex-1 flex-col overflow-hidden border-e border-border bg-panel"
    style="contain: paint layout style"
  >
    <AppMenu />
    <FindPanel v-if="store.find.isOpen.value" />
    <template v-else>
      <div class="shrink-0 border-b border-border px-2 py-1.5">
        <SegmentedControl
          v-model="panelModel"
          :options="panelOptions"
          :label="panels.layers"
          :ui="panelTabsUI"
        >
          <template #option="{ option }">
            <span
              v-test-id="
                option.value === 'file' ? 'left-panel-layers-tab' : 'left-panel-assets-tab'
              "
              class="truncate"
            >
              {{ option.label }}
            </span>
          </template>
        </SegmentedControl>
      </div>
      <AssetsPanel v-if="activePanel === 'assets'" />
      <SplitterGroup
        v-else
        direction="vertical"
        :key="filmstrip ? 'slides' : 'pages'"
        :auto-save-id="filmstrip ? 'slides-layout' : 'layers-layout'"
        class="flex-1 overflow-hidden"
      >
        <SplitterPanel
          :default-size="filmstrip ? 55 : 30"
          :min-size="10"
          :max-size="filmstrip ? 80 : 60"
          class="flex flex-col overflow-hidden"
        >
          <SlidesPanel v-if="filmstrip" />
          <PagesPanel v-else />
        </SplitterPanel>
        <SplitterResizeHandle :class="splitterStyles.handle()">
          <div :class="splitterStyles.divider()" />
        </SplitterResizeHandle>
        <SplitterPanel
          :default-size="filmstrip ? 45 : 70"
          :min-size="20"
          class="flex flex-col overflow-hidden"
        >
          <header
            data-test-id="layers-header"
            class="shrink-0 px-3 py-2 text-2xs font-semibold text-surface"
          >
            {{ panels.layers }}
          </header>
          <LayerTree data-test-id="layers-tree" />
        </SplitterPanel>
      </SplitterGroup>
    </template>
  </aside>
</template>
