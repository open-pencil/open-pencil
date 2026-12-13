<script setup lang="ts">
import { tv } from 'tailwind-variants'

import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import pageListTheme from '@/theme/page-list'
import tabBarTheme from '@/theme/tabs/bar'

const pageStyles = tv(pageListTheme)
const tabStyles = tv(tabBarTheme)
const panelTabsUI = { root: 'w-full' }
const panelOptions = [
  { value: 'file', label: 'File' },
  { value: 'assets', label: 'Assets' }
]
// Each tab as the tab bar draws it: an item holding its trigger and close button side by side.
const tabStates = [
  { label: 'Active', active: true },
  { label: 'Inactive', active: false }
]
const pageStates = [
  { label: 'Normal', active: false, dragging: false },
  { label: 'Active', active: true, dragging: false },
  { label: 'Dragging', active: false, dragging: true },
  { label: 'Drop before', active: false, dragging: false, dropPosition: 'before' as const },
  { label: 'Drop after', active: false, dragging: false, dropPosition: 'after' as const }
]
</script>

<template>
  <div class="grid max-w-3xl grid-cols-2 gap-6">
    <section class="rounded-lg border border-border bg-panel p-3 shadow-lg">
      <h2 class="mb-3 text-2xs font-semibold tracking-wider text-muted uppercase">
        Page and panel states
      </h2>
      <SegmentedControl
        model-value="file"
        :options="panelOptions"
        label="Panel"
        :ui="panelTabsUI"
      />
      <div class="mt-3 space-y-1">
        <div
          v-for="state in pageStates"
          :key="state.label"
          :aria-label="state.label"
          :class="
            pageStyles({
              active: state.active,
              dragging: state.dragging,
              dropPosition: state.dropPosition
            }).row()
          "
          :data-active="state.active || undefined"
          :data-dragging="state.dragging || undefined"
          :data-drop-position="state.dropPosition"
        >
          <div
            v-if="state.dropPosition"
            :class="pageStyles({ dropPosition: state.dropPosition }).dropIndicator()"
          />
          <button :class="pageStyles({ active: state.active }).item()">
            <icon-lucide-file :class="pageStyles().icon()" />
            <span :class="pageStyles().label()">{{ state.label }}</span>
          </button>
        </div>
        <div aria-label="Rename" :class="pageStyles().renameRow()">
          <icon-lucide-file :class="pageStyles().icon()" />
          <input :class="pageStyles().renameInput()" value="Rename page" aria-label="Page name" />
        </div>
      </div>
    </section>

    <section class="rounded-lg border border-border bg-canvas p-3 shadow-lg">
      <h2 class="mb-3 text-2xs font-semibold tracking-wider text-muted uppercase">Tab states</h2>
      <div :class="tabStyles().root()">
        <div :class="tabStyles().list()">
          <div
            v-for="tab in tabStates"
            :key="tab.label"
            :class="tabStyles({ active: tab.active }).item()"
            :data-active="tab.active || undefined"
          >
            <button
              :aria-label="`${tab.label} tab`"
              :class="tabStyles({ active: tab.active }).trigger()"
              :data-active="tab.active || undefined"
            >
              <icon-lucide-file :class="tabStyles().icon()" />
              <span :class="tabStyles().label()">{{ tab.label }}</span>
            </button>
            <span
              :class="tabStyles({ active: tab.active }).close()"
              :data-active="tab.active || undefined"
            >
              <icon-lucide-x :class="tabStyles().closeIcon()" />
            </span>
          </div>
        </div>
        <button aria-label="New tab" :class="tabStyles().newTab()">
          <icon-lucide-plus :class="tabStyles().newIcon()" />
        </button>
      </div>
    </section>
  </div>
</template>
