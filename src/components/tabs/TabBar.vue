<script setup lang="ts">
import { TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, useId, useTemplateRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { agentActivity } from '@/app/ai/chat/activity'
import { animationsEnabled } from '@/app/shell/motion'
import {
  menusInTabBar,
  tabBarIsTitleBar,
  titleBar,
  titleBarStyle,
  windowButtonsShown
} from '@/app/shell/title-bar'
import { windowButtonLayout } from '@/app/shell/title-bar/controls'
import { getTabById, getTabsSnapshot, openNewFileTab, useTabsStore } from '@/app/tabs'
import { useTabPreviews } from '@/app/tabs/preview/use'
import AgentTabIndicator from '@/components/chat/tab/AgentTabIndicator.vue'
import { DOCUMENT_KIND_ICONS } from '@/components/document/kinds'
import PreparationIndicator from '@/components/preparation/tab/PreparationIndicator.vue'
import TitleBarMenu from '@/components/shell/TitleBarMenu.vue'
import WindowControls from '@/components/shell/WindowControls.vue'
import TabBarPreview from '@/components/tabs/TabBarPreview.vue'
import { useTabBarPreview } from '@/components/tabs/useTabBarPreview'
import { useScrollOverflow } from '@/components/ui/list/useScrollOverflow'
import Tip from '@/components/ui/overlay/Tip.vue'
import tabBarTheme from '@/theme/tabs/bar'

const files = useMessages('files')

const { tabs, activeTabId, switchTab, closeTab } = useTabsStore()
const tabBarStyles = tv(tabBarTheme)

/** The tabs, each with what its document's agent has to show on it. */
const tabRows = computed(() => {
  const stores = new Map(getTabsSnapshot().map((tab) => [tab.id, tab.store]))
  return tabs.value.map((tab) => {
    const store = tab.isHome || tab.isNewFile ? undefined : stores.get(tab.id)
    return { ...tab, agent: store ? agentActivity(store) : null }
  })
})
const showWindowButtons = computed(
  () => titleBar.value === 'window-controls' && windowButtonsShown.value
)
const baseStyles = computed(() => tabBarStyles({ titleBar: tabBarIsTitleBar.value }))

useTabPreviews()
const preview = useTabBarPreview()
/** The document whose card shows, with the tab it hangs from. */
const previewed = computed(() => {
  const current = preview.current.value
  const tab = current ? getTabById(current.id) : undefined
  return current && tab?.kind === 'document' ? { anchor: current.anchor, store: tab.store } : null
})

/** Home and a New tab hold no document to preview. */
function previewId(tab: { id: string; isHome: boolean; isNewFile: boolean }): string | null {
  return tab.isHome || tab.isNewFile ? null : tab.id
}

function onTabPointerEnter(event: PointerEvent, tab: (typeof tabRows.value)[number]) {
  if (event.pointerType === 'touch' || !(event.currentTarget instanceof HTMLElement)) return
  preview.enter(previewId(tab), event.currentTarget)
}

/** Leaves only when focus goes out of the tabs; moving between them keeps the card warm. */
function onTabsFocusOut(event: FocusEvent) {
  const list = event.currentTarget
  const next = event.relatedTarget
  if (list instanceof Element && next instanceof Node && list.contains(next)) return
  preview.leave()
}

/** The card's edited time, which describes the tab it shows for to screen readers. */
const previewDescriptionId = useId()

function onTabFocus(event: FocusEvent, tab: (typeof tabRows.value)[number]) {
  const item = event.currentTarget
  if (!(item instanceof HTMLElement) || !(event.target instanceof Element)) return
  if (event.target.matches(':focus-visible')) preview.enter(previewId(tab), item, { at: true })
}

const scroller = useTemplateRef<HTMLElement>('scroller')
const { overflowing, overflowStart, overflowEnd, scrollTowardHidden } = useScrollOverflow(
  scroller,
  {
    smooth: animationsEnabled
  }
)

// Keep the active tab in view when it opens, when another one is chosen, and when the row starts
// or stops overflowing, since the chevron that appears then narrows the visible row. Scrolling
// alone never triggers it.
watch(
  [activeTabId, overflowing],
  () => {
    scroller.value?.querySelector('[data-slot="tab-item"][data-active]')?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: animationsEnabled.value ? 'smooth' : 'auto'
    })
  },
  { flush: 'post' }
)

const modelValue = computed({
  get: () => activeTabId.value,
  set: (id: string) => switchTab(id)
})

/** A New tab, as Figma's + opens: what to create, and the recent files. */
function createNewTab(event: MouseEvent): void {
  event.preventDefault()
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.blur()
  openNewFileTab()
}

function onMiddleClick(e: MouseEvent, tabId: string, isHome: boolean) {
  if (e.button === 1 && !isHome) {
    e.preventDefault()
    void closeTab(tabId)
  }
}

function onClose(e: MouseEvent, tabId: string) {
  e.stopPropagation()
  void closeTab(tabId)
}
</script>

<template>
  <TabsRoot
    v-if="tabs.length > 0"
    v-model="modelValue"
    data-slot="tab-bar"
    activation-mode="automatic"
    :data-tauri-drag-region="tabBarIsTitleBar ? 'deep' : undefined"
    :class="baseStyles.root()"
    :style="titleBarStyle"
  >
    <WindowControls
      v-if="showWindowButtons && windowButtonLayout.left.length > 0"
      side="left"
      :buttons="windowButtonLayout.left"
    />
    <TitleBarMenu v-if="menusInTabBar" :class="baseStyles.mainMenu()" />
    <div
      ref="scroller"
      :class="baseStyles.scroller()"
      :data-overflow-start="overflowStart || undefined"
      :data-overflow-end="overflowEnd || undefined"
      @scroll.passive="preview.scrolled"
    >
      <TabsList
        :class="baseStyles.list()"
        @pointerleave="preview.leave"
        @pointerdown="preview.dismiss"
        @focusout="onTabsFocusOut"
      >
        <div
          v-for="tab in tabRows"
          :key="tab.id"
          data-slot="tab-item"
          :data-active="tab.isActive || undefined"
          :data-tauri-drag-region="tabBarIsTitleBar ? 'false' : undefined"
          :class="tabBarStyles({ active: tab.isActive, home: tab.isHome }).item()"
          @mousedown="onMiddleClick($event, tab.id, tab.isHome)"
          @pointerenter="onTabPointerEnter($event, tab)"
          @focusin="onTabFocus($event, tab)"
        >
          <TabsTrigger
            :value="tab.id"
            data-test-id="tabbar-tab"
            :class="tabBarStyles({ active: tab.isActive, home: tab.isHome }).trigger()"
            :aria-label="tab.isHome ? files.home : undefined"
            :aria-describedby="
              preview.current.value?.id === tab.id ? previewDescriptionId : undefined
            "
            :data-active="tab.isActive || undefined"
            :data-dirty="tab.isDirty || undefined"
          >
            <icon-lucide-house v-if="tab.isHome" :class="baseStyles.icon()" />
            <icon-lucide-layout-grid v-else-if="tab.isNewFile" :class="baseStyles.icon()" />
            <PreparationIndicator v-else-if="tab.isPreparing" :progress="tab.preparationProgress" />
            <AgentTabIndicator v-else-if="tab.agent" :activity="tab.agent" :kind="tab.fileKind" />
            <component
              :is="DOCUMENT_KIND_ICONS[tab.fileKind]"
              v-else-if="tab.fileKind"
              :class="baseStyles.icon()"
            />
            <icon-lucide-file v-else :class="baseStyles.icon()" />
            <span v-if="!tab.isHome" :class="baseStyles.label()">{{
              tab.isNewFile ? files.newTab : tab.name
            }}</span>
            <Tip v-if="tab.isDirty" :label="files.unsavedChanges" side="bottom">
              <span role="img" :aria-label="files.unsavedChanges" :class="baseStyles.dirtyDot()" />
            </Tip>
          </TabsTrigger>
          <Tip
            v-if="!tab.isHome"
            :label="files.closeTab({ name: tab.isNewFile ? files.newTab : tab.name })"
            side="bottom"
          >
            <button
              type="button"
              data-test-id="tabbar-close"
              :class="tabBarStyles({ active: tab.isActive }).close()"
              :data-active="tab.isActive || undefined"
              :aria-label="files.closeTab({ name: tab.isNewFile ? files.newTab : tab.name })"
              tabindex="-1"
              @click="onClose($event, tab.id)"
            >
              <icon-lucide-x :class="baseStyles.closeIcon()" />
            </button>
          </Tip>
        </div>
      </TabsList>
    </div>
    <TabBarPreview
      v-if="previewed"
      :anchor="previewed.anchor"
      :store="previewed.store"
      :description-id="previewDescriptionId"
    />
    <!-- Sits beside the hidden tabs; it keeps its width when it switches sides, so the overflow never flips back.
         Pointer affordance only: arrow keys move between tabs and the active tab scrolls into view. -->
    <button
      v-if="overflowStart || overflowEnd"
      type="button"
      tabindex="-1"
      aria-hidden="true"
      data-test-id="tabbar-scroll"
      :class="baseStyles.scroll()"
      :data-start="!overflowEnd || undefined"
      @click="scrollTowardHidden"
    >
      <icon-lucide-chevron-right
        v-if="overflowEnd"
        data-direction="reading"
        :class="baseStyles.scrollIcon()"
      />
      <icon-lucide-chevron-left v-else data-direction="reading" :class="baseStyles.scrollIcon()" />
    </button>
    <Tip :label="files.newTab" side="bottom">
      <button
        type="button"
        data-test-id="tabbar-new"
        :aria-label="files.newTab"
        :class="baseStyles.newTab()"
        @click="createNewTab"
      >
        <icon-lucide-plus :class="baseStyles.newIcon()" />
      </button>
    </Tip>
    <WindowControls
      v-if="showWindowButtons && windowButtonLayout.right.length > 0"
      side="right"
      :buttons="windowButtonLayout.right"
      class="ltr:ms-auto"
    />
  </TabsRoot>
</template>
