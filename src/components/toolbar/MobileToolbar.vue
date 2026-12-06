<script setup lang="ts">
import { unrefElement, useResizeObserver, useWindowSize } from '@vueuse/core'
import { AnimatePresence, motion } from 'motion-v'
import { ToolbarRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import IconChevronLeft from '~icons/lucide/chevron-left'
import IconChevronRight from '~icons/lucide/chevron-right'

import type { EditorToolDef, Tool } from '@open-pencil/core'
import {
  getToolbarToolSelection,
  ToolbarItem,
  useToolbarState
} from '@open-pencil/vue/primitives/Toolbar'
import { toolbarToolTestId } from '@open-pencil/vue/testing'

import { phoneToolOrder, toolbarPages } from '@/app/editor/toolbar/pages'
import { animationsEnabled } from '@/app/shell/motion'
import { useMotionTransitions } from '@/app/shell/motion/transitions'
import { useActionToast } from '@/app/shell/toast/action'
import { useToolbarActions } from '@/components/toolbar/actions'
import ShapeToolButton from '@/components/toolbar/ShapeToolButton.vue'
import ToolbarActionGroup from '@/components/toolbar/ToolbarActionGroup.vue'
import ToolButton from '@/components/toolbar/ToolButton.vue'
import ToolFlyout from '@/components/toolbar/ToolFlyout.vue'
import type {
  ToolbarActionItem,
  ToolbarUI,
  ToolIconMap,
  ToolLabels
} from '@/components/toolbar/types'
import toolbarTheme from '@/theme/toolbar'

const { tools, activeTool, flyoutSelections, toolIcons, toolLabels, toolShortcuts, ui } =
  defineProps<{
    tools: EditorToolDef[]
    activeTool: Tool
    flyoutSelections: ReadonlyMap<Tool, Tool>
    toolIcons: ToolIconMap
    toolLabels: ToolLabels
    toolShortcuts: Readonly<Record<Tool, string>>
    ui?: ToolbarUI
  }>()

const toolbar = tv(toolbarTheme)
const styles = toolbar()

const emit = defineEmits<{
  setTool: [tool: Tool]
}>()

/** The screen width the dock leaves clear, in rem, split between its two sides. */
const DOCK_MARGIN_REM = 2

const { width: screenWidth } = useWindowSize()
const dock = useTemplateRef<HTMLElement>('dock')
// The paging button, the bar, and the tools row are motion components, so their elements come
// through `unrefElement`.
const prevButton = useTemplateRef('prevButton')
const bar = useTemplateRef('bar')
const toolsRow = useTemplateRef('toolsRow')
const endRow = useTemplateRef<HTMLElement>('endRow')
/** Each tool's width as last drawn, by key; a tool not yet drawn is not here. */
const toolWidths = shallowRef(new Map<string, number>())
const endWidth = shallowRef(0)
/**
 * What the bar's frame takes from the screen width, and the gap between tools, as drawn: they are
 * in rem, so they follow the interface size.
 */
const frame = shallowRef<{ chrome: number; gap: number } | null>(null)

/** The tools on each page, so a page never scrolls sideways; all on one until they are measured. */
const orderedTools = computed(() => phoneToolOrder(tools))
const toolPageList = computed(() => {
  const ordered = orderedTools.value
  const widths = ordered.map((tool) => toolWidths.value.get(tool.key))
  const measured = frame.value
  if (!measured || widths.some((width) => width === undefined)) return [ordered]
  const available = screenWidth.value - measured.chrome - endWidth.value
  return toolbarPages(
    widths.map((width) => width ?? 0),
    available,
    measured.gap
  ).map((page) => page.map((index) => ordered[index]))
})

const { mobileCategory, slideDirection, hasPrev, hasNext, goPrev, goNext } = useToolbarState(
  () => toolPageList.value.length + 2
)
const toolPage = computed(() =>
  mobileCategory.value < toolPageList.value.length ? mobileCategory.value : null
)
const shownTools = computed(() =>
  toolPage.value === null ? [] : (toolPageList.value[toolPage.value] ?? [])
)
const editCategory = computed(() => toolPageList.value.length)

// A screen that splits the tools into more or fewer pages keeps Edit and Arrange where they were,
// and a tool page that no longer exists falls back to the last one. This runs before the paging
// state clamps its category to the new count.
watch(
  () => toolPageList.value.length,
  (count, previous) => {
    const category = mobileCategory.value
    mobileCategory.value =
      category < previous ? Math.max(0, Math.min(category, count - 1)) : category + count - previous
  },
  { flush: 'sync' }
)

function px(value: string): number {
  return Number.parseFloat(value) || 0
}

/** The dock's side margins, both paging buttons with the dock's gaps, and the bar's padding and border. */
function measureFrame(row: HTMLElement) {
  const dockElement = dock.value
  const button = unrefElement(prevButton)
  const barElement = unrefElement(bar)
  if (!dockElement || !(button instanceof HTMLElement) || !(barElement instanceof HTMLElement))
    return
  const screenMargin = DOCK_MARGIN_REM * px(getComputedStyle(document.documentElement).fontSize)
  const dockGap = px(getComputedStyle(dockElement).columnGap)
  const barStyle = getComputedStyle(barElement)
  const barInset =
    px(barStyle.paddingLeft) +
    px(barStyle.paddingRight) +
    px(barStyle.borderLeftWidth) +
    px(barStyle.borderRightWidth)
  const chrome = screenMargin + 2 * (button.getBoundingClientRect().width + dockGap) + barInset
  const gap = px(getComputedStyle(row).columnGap)
  const current = frame.value
  if (current?.chrome !== chrome || current.gap !== gap) frame.value = { chrome, gap }
}

function measure() {
  endWidth.value = endRow.value?.getBoundingClientRect().width ?? 0
  const row = unrefElement(toolsRow)
  if (!(row instanceof HTMLElement)) return
  measureFrame(row)
  let changed = false
  const next = new Map(toolWidths.value)
  for (const element of row.querySelectorAll<HTMLElement>(':scope > [data-tool-key]')) {
    const key = element.dataset.toolKey
    const width = element.getBoundingClientRect().width
    if (!key || next.get(key) === width) continue
    next.set(key, width)
    changed = true
  }
  if (changed) toolWidths.value = next
}

watch([shownTools, toolsRow], measure, { flush: 'post', immediate: true })
// The end buttons change with the document's edits, and the paging button with the interface size.
useResizeObserver([endRow, prevButton], measure)
const { editActions, arrangeActions } = useToolbarActions()
const { showActionToast } = useActionToast()

function runAction(item: ToolbarActionItem) {
  item.action()
  showActionToast(item.label)
}

const { quick: itemTransition, layout: layoutTransition } = useMotionTransitions()

const slideVariants = {
  initial: (dir: unknown) => ({ opacity: 0, x: (dir as number) * 20 }),
  animate: { opacity: 1, x: 0 },
  exit: (dir: unknown) => ({ opacity: 0, x: (dir as number) * -20 })
}

function navigationClass(disabled: boolean) {
  return toolbar({ disabled }).navigationAction({ class: ui?.navigationAction })
}
</script>

<template>
  <div
    ref="dock"
    data-test-id="mobile-toolbar"
    data-canvas-obstacle
    class="fixed left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5"
    :style="{
      maxWidth: `calc(100vw - ${DOCK_MARGIN_REM}rem)`,
      bottom: `calc(3.5rem + env(safe-area-inset-bottom) + 0.75rem)`
    }"
  >
    <motion.button
      ref="prevButton"
      data-test-id="mobile-toolbar-prev"
      :disabled="!hasPrev"
      :data-disabled="!hasPrev || undefined"
      :class="navigationClass(!hasPrev)"
      :animate="{ opacity: hasPrev ? 1 : 0 }"
      :transition="itemTransition"
      @click="goPrev"
    >
      <IconChevronLeft
        data-direction="reading"
        :class="styles.navigationIcon({ class: ui?.navigationIcon })"
      />
    </motion.button>

    <ToolbarRoot as-child>
      <motion.div
        ref="bar"
        :layout="animationsEnabled"
        data-test-id="mobile-toolbar-container"
        class="scrollbar-none relative flex h-11 min-w-0 items-center overflow-x-auto rounded-lg border border-border bg-panel px-2 shadow-lg [&>*]:shrink-0"
        :transition="layoutTransition"
      >
        <AnimatePresence mode="popLayout" :custom="slideDirection">
          <motion.div
            v-if="toolPage !== null"
            ref="toolsRow"
            :key="`tools-${toolPage}`"
            data-test-id="mobile-toolbar-tools"
            :data-page="toolPage"
            class="flex gap-0.5"
            :variants="slideVariants"
            initial="initial"
            animate="animate"
            exit="exit"
            :transition="itemTransition"
          >
            <div v-for="tool in shownTools" :key="tool.key" :data-tool-key="tool.key" class="flex">
              <ShapeToolButton v-if="tool.key === 'SHAPE_WITH_TEXT'" mobile :ui="ui" />

              <ToolFlyout
                v-else-if="tool.flyout"
                mobile
                :tool="tool"
                :active-tool="activeTool"
                :selected-tool="getToolbarToolSelection(tool, activeTool, flyoutSelections)"
                :tool-icons="toolIcons"
                :tool-labels="toolLabels"
                :tool-shortcuts="toolShortcuts"
                :ui="ui"
                @select="emit('setTool', $event)"
              />

              <ToolbarItem v-else v-slot="{ active, actions }" :tool="tool.key">
                <ToolButton
                  mobile
                  :data-test-id="toolbarToolTestId(tool.key, true)"
                  :icon="toolIcons[tool.key]"
                  :label="toolLabels[tool.key]"
                  :active="
                    active ||
                    getToolbarToolSelection(tool, activeTool, flyoutSelections) === activeTool
                  "
                  :ui="ui"
                  @click="actions.select"
                />
              </ToolbarItem>
            </div>
          </motion.div>

          <motion.div
            v-else-if="mobileCategory === editCategory"
            key="edit"
            data-test-id="mobile-toolbar-edit"
            class="flex gap-0.5"
            :variants="slideVariants"
            initial="initial"
            animate="animate"
            exit="exit"
            :transition="itemTransition"
          >
            <ToolbarActionGroup
              :actions="editActions"
              :ui="ui"
              test-prefix="mobile-toolbar"
              @action="runAction"
            />
          </motion.div>

          <motion.div
            v-else
            key="arrange"
            data-test-id="mobile-toolbar-arrange"
            class="flex gap-0.5"
            :variants="slideVariants"
            initial="initial"
            animate="animate"
            exit="exit"
            :transition="itemTransition"
          >
            <ToolbarActionGroup
              :actions="arrangeActions"
              :ui="ui"
              test-prefix="mobile-toolbar"
              @action="runAction"
            />
          </motion.div>
        </AnimatePresence>
        <!-- Inserting rather than drawing, in every category: commands such as placing an icon. -->
        <div ref="endRow" class="flex empty:hidden">
          <slot name="end" />
        </div>
      </motion.div>
    </ToolbarRoot>

    <motion.button
      data-test-id="mobile-toolbar-next"
      :disabled="!hasNext"
      :data-disabled="!hasNext || undefined"
      :class="navigationClass(!hasNext)"
      :animate="{ opacity: hasNext ? 1 : 0 }"
      :transition="itemTransition"
      @click="goNext"
    >
      <IconChevronRight
        data-direction="reading"
        :class="styles.navigationIcon({ class: ui?.navigationIcon })"
      />
    </motion.button>
  </div>
</template>
