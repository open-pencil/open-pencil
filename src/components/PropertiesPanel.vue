<script setup lang="ts">
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, watchEffect } from 'vue'

import { resolveEditorProfile } from '@open-pencil/core'
import { useMessages } from '@open-pencil/vue/i18n'

import { openDocumentChat } from '@/app/ai/chat/document'
import { useAIChat } from '@/app/ai/chat/use'
import { isVersionHistoryOpen } from '@/app/cloud/integration'
import { useEditorStore } from '@/app/editor/active-store'
import { countIssues } from '@/app/editor/design-check/issues'
import { ChatPanel } from '@/components/chat/lazy'
import { CloudVersionHistory } from '@/components/cloud/integration'
import propertiesTabsTheme from '@/theme/panel/properties-tabs'

import CodePanel from './CodePanel.vue'
import CommentsPanel from './comments/CommentsPanel.vue'
import DesignCheckPanel from './design-check/DesignCheckPanel.vue'
import DesignPanel from './DesignPanel.vue'
import ZoomDropdown from './editor/ZoomDropdown.vue'
import MotionPanel from './motion/panel/MotionPanel.vue'
import AnimatePanel from './slides/animate/AnimatePanel.vue'

const propertiesTabs = tv(propertiesTabsTheme)

const { activeTab } = useAIChat()
// Load chat on first use, then keep it mounted: the panel sends the messages waiting for a reply,
// also one started in the floating chat while the side panels were hidden.
const chatOpened = computed<boolean>(
  (opened) => opened || activeTab.value === 'ai' || openDocumentChat(store) !== null
)
const panels = useMessages('panels')
const checkMessages = useMessages('design-check')
const slideMessages = useMessages('slides')
const motionMessages = useMessages('panels/motion')
const store = useEditorStore()

const tabStyles = propertiesTabs()
/** The Comment tool turns the sidebar into the comments list, as in Figma; the tabs keep their state. */
const commenting = computed(() => store.state.activeTool === 'COMMENT')
/** Version history takes the sidebar while it is open, for the document and a version alike. */
const history = computed(() => isVersionHistoryOpen(store))

/** Whether the document has design lint: a board has none, as FigJam has none. */
const lints = computed(() => resolveEditorProfile(store.state).lint)
/** Whether the document is a deck, whose slides and layers animate. */
const animates = computed(() => resolveEditorProfile(store.state).filmstrip)
// A board opened on the Lint tab, or a design on the Animate tab, shows Design instead.
watchEffect(() => {
  if (!lints.value && activeTab.value === 'lint') activeTab.value = 'design'
  if (!animates.value && activeTab.value === 'animate') activeTab.value = 'design'
  // A deck animates on its Animate tab, which takes Motion's place.
  if (animates.value && activeTab.value === 'motion') activeTab.value = 'design'
})

/** Errors and warnings on the current page; suggestions do not earn an indicator. */
const problemCount = computed(() => {
  const snapshot = store.designCheck.snapshot.value
  if (!snapshot || snapshot.pageId !== store.state.currentPageId) return null
  const counts = countIssues(snapshot.issues)
  return { total: counts.error + counts.warning, severity: counts.error > 0 ? 'error' : 'warning' }
})
</script>

<template>
  <aside
    data-test-id="properties-panel"
    class="flex min-w-0 flex-1 flex-col overflow-hidden border-s border-border bg-panel"
    style="contain: paint layout style"
  >
    <CloudVersionHistory v-if="history" />
    <CommentsPanel v-else-if="commenting" />
    <TabsRoot v-show="!commenting && !history" v-model="activeTab" :class="tabStyles.root()">
      <TabsList :class="tabStyles.list()">
        <TabsTrigger
          value="design"
          data-test-id="properties-tab-design"
          :class="tabStyles.trigger({ class: 'min-w-0 shrink' })"
        >
          <span class="truncate">{{ panels.design }}</span>
        </TabsTrigger>
        <TabsTrigger
          v-if="!animates"
          value="motion"
          data-test-id="properties-tab-motion"
          :class="tabStyles.trigger()"
        >
          <icon-lucide-diamond :class="tabStyles.icon()" aria-hidden="true" />
          <span :class="tabStyles.label()">{{ motionMessages.motion }}</span>
        </TabsTrigger>
        <TabsTrigger
          v-if="animates"
          value="animate"
          data-test-id="properties-tab-animate"
          :class="tabStyles.trigger()"
        >
          <icon-lucide-wand-sparkles :class="tabStyles.icon()" aria-hidden="true" />
          <span :class="tabStyles.label()">{{ slideMessages.animate }}</span>
        </TabsTrigger>
        <TabsTrigger value="code" data-test-id="properties-tab-code" :class="tabStyles.trigger()">
          <icon-lucide-code :class="tabStyles.icon()" aria-hidden="true" />
          <span :class="tabStyles.label()">{{ panels.code }}</span>
        </TabsTrigger>
        <TabsTrigger value="ai" data-test-id="properties-tab-ai" :class="tabStyles.trigger()">
          <icon-lucide-sparkles :class="tabStyles.icon()" aria-hidden="true" />
          <span :class="tabStyles.label()">{{ panels.ai }}</span>
        </TabsTrigger>
        <TabsTrigger
          v-if="lints"
          value="lint"
          data-test-id="properties-tab-lint"
          :aria-label="
            problemCount?.total
              ? `${checkMessages.tab}, ${checkMessages.tabCount({ count: problemCount.total })}`
              : checkMessages.tab
          "
          :class="tabStyles.trigger()"
        >
          <!-- Errors and warnings tint the icon, which costs no room in a full row. -->
          <icon-lucide-list-checks
            :data-severity="problemCount?.total ? problemCount.severity : undefined"
            :class="tabStyles.icon()"
            aria-hidden="true"
          />
          <span :class="tabStyles.label()">{{ checkMessages.tab }}</span>
        </TabsTrigger>
        <ZoomDropdown v-if="activeTab === 'design'" />
      </TabsList>

      <TabsContent
        value="design"
        class="flex min-h-0 flex-1 flex-col"
        :force-mount="true"
        :hidden="activeTab !== 'design'"
      >
        <DesignPanel />
      </TabsContent>

      <TabsContent
        value="motion"
        class="flex min-h-0 flex-1 flex-col"
        :hidden="activeTab !== 'motion'"
      >
        <MotionPanel v-if="activeTab === 'motion'" />
      </TabsContent>

      <TabsContent
        v-if="animates"
        value="animate"
        class="flex min-h-0 flex-1 flex-col"
        :hidden="activeTab !== 'animate'"
      >
        <AnimatePanel v-if="activeTab === 'animate'" />
      </TabsContent>

      <TabsContent
        value="code"
        class="flex min-h-0 flex-1 flex-col"
        :force-mount="true"
        :hidden="activeTab !== 'code'"
      >
        <CodePanel :active="activeTab === 'code'" />
      </TabsContent>

      <TabsContent
        value="lint"
        class="flex min-h-0 flex-1 flex-col"
        :force-mount="true"
        :hidden="activeTab !== 'lint'"
      >
        <DesignCheckPanel :active="activeTab === 'lint'" />
      </TabsContent>

      <TabsContent
        value="ai"
        class="flex min-h-0 flex-1 flex-col"
        :force-mount="true"
        :hidden="activeTab !== 'ai'"
      >
        <ChatPanel v-if="chatOpened" />
      </TabsContent>
    </TabsRoot>
  </aside>
</template>
