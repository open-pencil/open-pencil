<script setup lang="ts">
import {
  ListboxContent,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxRoot,
  PopoverContent,
  PopoverPortal,
  type AcceptableValue
} from 'reka-ui'
import { computed, useTemplateRef, watch } from 'vue'

import type { ViewportTransform } from '@open-pencil/core/geometry'
import { useCanvasVirtualReference } from '@open-pencil/vue/canvas/overlays'
import {
  SPEC_INSERT_SECTIONS,
  specInsertOptions,
  type SpecInsertOption,
  type SpecInsertSection
} from '@open-pencil/vue/canvas/text-edit'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'

import { SPEC_BLOCK_ICONS } from './block-icons'

/**
 * The menu a `/` typed at the start of a word opens in a spec block, below the `/`: the block
 * types, a divider, and the document's components, picked by what follows the `/`. Typing stays
 * in the block, whose keys move the highlight and pick, as Figma's does.
 */
const { canvas, view } = defineProps<{
  canvas: HTMLCanvasElement | null
  /** The pan and zoom the canvas was last drawn with, which the menu follows. */
  view: ViewportTransform
}>()

/** The room between the `/`'s line and the menu, in screen pixels. */
const MENU_GAP = 4

const store = useEditorStore()
const panels = useMessages('panels')
const common = useMessages('common')
const cls = useMenuUI({ content: 'max-h-80 w-56', item: 'justify-start gap-2' })

/** What follows the `/`, read again as the text and its caret change; null while closed. */
const query = computed(() => {
  void store.state.sceneVersion
  return store.specInsertQuery()
})
const options = computed(() =>
  query.value === null ? [] : specInsertOptions(store, panels.value, query.value)
)
const highlighted = computed(() =>
  Math.min(store.state.specInsertMenu?.highlighted ?? 0, options.value.length - 1)
)
const sectionLabels = computed<Record<SpecInsertSection, string>>(() => ({
  blocks: panels.value.specBlocks,
  components: panels.value.specComponents,
  layers: panels.value.specLayers
}))
const sections = computed(() =>
  SPEC_INSERT_SECTIONS.flatMap((section) => {
    const rows = options.value.filter((option) => option.section === section)
    return rows.length > 0 ? [{ section, label: sectionLabels.value[section], rows }] : []
  })
)

/** The bottom of the `/` the menu was opened with, on the page. */
const anchor = computed(() => {
  const menu = store.state.specInsertMenu
  if (query.value === null || !menu) return null
  const caret = store.textEditor?.getCaretRect(menu.slash)
  if (!caret) return null
  const origin = store.graph.getAbsolutePosition(menu.textId)
  return { x: origin.x + caret.x, y: origin.y + caret.y1 }
})
const reference = useCanvasVirtualReference(
  computed(() => canvas),
  () => view,
  anchor
)
const open = computed(() => !!reference.value)

function pick(option: SpecInsertOption) {
  void store.insertSpecBlockAtSlash(option.insertion)
}

// The keys in the text move the editor's highlight, which the list shows and scrolls to without
// taking focus from the text; a hover moves it back the other way, and the editor's shows again
// when the pointer leaves, as Enter picks it.
const listbox = useTemplateRef<{
  highlightItem: (value: AcceptableValue, options?: { focus?: boolean }) => void
}>('listbox')
function showHighlight() {
  const option = options.value.at(highlighted.value)
  if (option) listbox.value?.highlightItem(option.id, { focus: false })
}
watch([highlighted, options, listbox], showHighlight, { flush: 'post' })

function hovered(payload: { value: unknown } | undefined) {
  const index = options.value.findIndex((option) => option.id === payload?.value)
  if (index !== -1 && index !== highlighted.value) store.highlightSpecInsertOption(index)
}
</script>

<template>
  <AppPopoverRoot :open="open">
    <PopoverPortal>
      <PopoverContent
        v-if="open && reference"
        :reference="reference"
        side="bottom"
        align="start"
        :side-offset="MENU_GAP"
        :collision-padding="8"
        :class="cls.content"
        data-test-id="spec-insert-menu"
        @open-auto-focus.prevent
        @close-auto-focus.prevent
        @interact-outside.prevent
      >
        <ListboxRoot
          ref="listbox"
          class="flex min-h-0 flex-col"
          highlight-on-hover
          @highlight="hovered"
          @leave="showHighlight"
        >
          <MenuScrollArea>
            <ListboxContent :aria-label="panels.specInsert">
              <div v-if="options.length === 0" :class="cls.label">{{ common.noResults }}</div>
              <ListboxGroup v-for="group in sections" :key="group.section">
                <ListboxGroupLabel :class="cls.label">{{ group.label }}</ListboxGroupLabel>
                <ListboxItem
                  v-for="option in group.rows"
                  :key="option.id"
                  :value="option.id"
                  :class="cls.item"
                  @pointerdown.prevent
                  @select="pick(option)"
                >
                  <component :is="SPEC_BLOCK_ICONS[option.kind]" :class="cls.icon" />
                  <span class="truncate">{{ option.label }}</span>
                </ListboxItem>
              </ListboxGroup>
            </ListboxContent>
          </MenuScrollArea>
        </ListboxRoot>
      </PopoverContent>
    </PopoverPortal>
  </AppPopoverRoot>
</template>
