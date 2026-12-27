<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { DialogTitle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, ref, useTemplateRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import { remToPx } from '@/app/shell/root-font-size'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogClose, AppDialogFooter, AppDialogRoot } from '@/components/ui/dialog'
import AppInput from '@/components/ui/input/AppInput.vue'
import PanelDrillIn from '@/components/ui/panel/PanelDrillIn.vue'
import SegmentedControl, {
  type SegmentedControlOption
} from '@/components/ui/select/SegmentedControl.vue'
import { LIBRARY_BROWSER_COMPACT_REM, LIBRARY_BROWSER_SIDE_REM } from '@/theme/libraries/browser'
import panelTheme from '@/theme/variables/panel'

import LibraryBrowserInspector from './LibraryBrowserInspector.vue'
import LibraryBrowserMain from './LibraryBrowserMain.vue'
import LibraryBrowserSidebar from './LibraryBrowserSidebar.vue'
import { useLibraryBrowser, type LibraryBrowserStage } from './useLibraryBrowser'

const editor = useEditorStore()
const service = useLibraryService()
const messages = useMessages('panels/libraries/browser')
const panels = useMessages('panels')
const common = useMessages('common')
const panel = tv(panelTheme)()
const {
  open,
  libraryId,
  libraries,
  fileComponentCount,
  source,
  tree,
  query,
  stage,
  loading,
  selectedId,
  playground,
  matrix,
  variants,
  inserting,
  selectLibrary,
  chooseVariant,
  reset,
  insert,
  goToMainComponent
} = useLibraryBrowser(editor, service)

/**
 * The browser lays out by the room the dialog gives it, as the variables panel does: the list,
 * stage, and inspector side by side; the inspector under the stage; or, narrowest, the list with
 * the picked component sliding in over it.
 */
const body = useTemplateRef<HTMLElement>('body')
const { width } = useElementSize(body)
const layout = computed(() => {
  // The columns are sized in rem, so the thresholds follow the root font size too.
  if (width.value > 0 && width.value < remToPx(LIBRARY_BROWSER_COMPACT_REM)) return 'compact'
  return width.value > 0 && width.value < remToPx(LIBRARY_BROWSER_SIDE_REM) ? 'stacked' : 'wide'
})
const detailOpen = ref(false)
// Each opening starts on the list where the list and the component share one column.
watch(open, (isOpen) => {
  if (isOpen) detailOpen.value = false
})

const stageOptions = computed((): SegmentedControlOption<LibraryBrowserStage>[] => [
  { value: 'playground', label: messages.value.playground },
  { value: 'variants', label: messages.value.variants }
])
const root = computed(() => playground.value?.root ?? null)
const sourceName = computed(
  () =>
    libraries.value.find((library) => library.id === libraryId.value)?.name ??
    messages.value.thisFile
)
const emptyLabel = computed(() => {
  if (loading.value) return messages.value.loadingLibrary
  return query.value.trim() ? messages.value.noMatchingComponents : messages.value.noComponents
})
const sidebarProps = computed(() => ({
  libraries: libraries.value,
  fileCount: fileComponentCount.value,
  libraryId: libraryId.value,
  pages: tree.value
}))
const mainProps = computed(() => ({
  playground: playground.value,
  stage: stage.value,
  matrix: matrix.value,
  variants: variants.value,
  emptyLabel: emptyLabel.value,
  busy: loading.value || !source.value
}))
</script>

<template>
  <AppDialogRoot
    v-model:open="open"
    size="xl"
    height="full"
    data-test-id="library-browser"
    :aria-describedby="undefined"
  >
    <DialogTitle class="sr-only">{{ messages.title }}</DialogTitle>
    <div :class="panel.root()">
      <div :class="panel.toolbar()">
        <SegmentedControl
          v-if="variants.length > 0 && (layout !== 'compact' || detailOpen)"
          v-model="stage"
          data-test-id="library-browser-stage"
          :options="stageOptions"
          :label="messages.stage"
          :ui="{ root: 'w-44' }"
        />
        <span class="flex-1" />
        <AppInput
          v-if="layout !== 'compact' || !detailOpen"
          v-model="query"
          type="search"
          size="sm"
          :class="layout === 'compact' ? 'min-w-0 flex-1' : 'w-48'"
          data-test-id="library-browser-search"
          :placeholder="common.search"
          :aria-label="common.search"
        />
        <AppDialogClose :ariaLabel="common.close" />
      </div>

      <div ref="body" :class="panel.body()">
        <!-- Narrow: the list fills the browser, and the component picked slides in over it. -->
        <PanelDrillIn
          v-if="layout === 'compact'"
          :open="detailOpen"
          :back="common.back"
          :parent="sourceName"
          @back="detailOpen = false"
        >
          <template #detail>
            <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <LibraryBrowserMain
                v-bind="mainProps"
                class="h-64 flex-none"
                @choose-variant="chooseVariant"
              />
              <LibraryBrowserInspector
                v-if="playground && root"
                :playground="playground"
                :root="root"
                layout="full"
                class="flex-none border-t border-border"
                @reset="reset"
              />
            </div>
          </template>
          <LibraryBrowserSidebar
            v-model:selected-id="selectedId"
            v-bind="sidebarProps"
            layout="full"
            @select-library="selectLibrary"
            @pick="detailOpen = true"
          />
        </PanelDrillIn>
        <template v-else>
          <LibraryBrowserSidebar
            v-model:selected-id="selectedId"
            v-bind="sidebarProps"
            @select-library="selectLibrary"
          />
          <!-- Medium: the inspector goes under the stage; wide: beside it. -->
          <div :class="['flex min-w-0 flex-1', layout === 'stacked' && 'flex-col']">
            <LibraryBrowserMain v-bind="mainProps" @choose-variant="chooseVariant" />
            <LibraryBrowserInspector
              v-if="playground && root"
              :playground="playground"
              :root="root"
              :layout="layout === 'stacked' ? 'full' : 'side'"
              :class="layout === 'stacked' && 'max-h-[45%] flex-none border-t border-border'"
              @reset="reset"
            />
          </div>
        </template>
      </div>
    </div>
    <AppDialogFooter>
      <template v-if="libraryId === null && root" #start>
        <AppButton variant="ghost" data-test-id="library-browser-main" @click="goToMainComponent">
          {{ panels.goToMainComponent }}
        </AppButton>
      </template>
      <AppButton
        color="primary"
        variant="solid"
        data-test-id="library-browser-insert"
        :disabled="!playground || inserting"
        @click="insert"
      >
        {{ panels.insertInstance }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
