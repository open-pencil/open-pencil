<script lang="ts">
import { clamp } from 'es-toolkit'
import type { VNode } from 'vue'

import type { ComponentUI } from '@/components/ui/types'
import type { AppPickerTheme } from '@/theme/select/picker'

export interface AppPickerItem {
  value: string
  label: string
  description?: string
  /** Items keep their order; groups appear in the order their first item does. */
  group?: string
  disabled?: boolean
}

export interface AppPickerProps {
  /** Header text of the open list, also its accessible name. */
  heading: string
  items: AppPickerItem[]
  searchPlaceholder: string
  emptyLabel: string
  closeLabel: string
  /** The current choice, marked with a check. */
  selected?: string
  /** Tooltip on the trigger; wraps the popover trigger so both reach the same element. */
  tooltip?: string
  /** Where the trigger's tooltip opens; the list's own `side` does not move it. */
  tooltipSide?: 'left' | 'right' | 'top' | 'bottom'
  density?: 'compact' | 'comfortable'
  /**
   * `grid` shows each item's thumbnail alone, eight to a row, with the highlighted item's label
   * passed to the footer; for browsing many items by sight, such as icons. `gallery` does the
   * same with larger thumbnails three to a row, for pictures such as photos.
   */
  layout?: 'list' | 'grid' | 'gallery'
  /** More items follow the shown ones; scrolling near the end emits `loadMore`. */
  hasMore?: boolean
  /** The items are on their way: placeholders stand in for them, and `emptyLabel` is announced. */
  loading?: boolean
  /**
   * `local` filters `items` by the query; `remote` shows them as given, for a list the owner
   * searches itself through `v-model:query`.
   */
  search?: 'local' | 'remote'
  side?: 'left' | 'right' | 'top' | 'bottom'
  align?: 'start' | 'center' | 'end'
  ui?: ComponentUI<AppPickerTheme>
}

export interface AppPickerSlots {
  /** The control that opens the picker; rendered as the popover trigger. */
  trigger?(): VNode[]
  /**
   * What the list opens beside when the owner opens it through `v-model:open` instead of a
   * trigger, such as from a context menu; used when there is no `trigger`.
   */
  anchor?(): VNode[]
  /** Thumbnail or icon before an item's label. */
  leading?(props: { item: AppPickerItem }): VNode[]
  /**
   * Controls in the header before the close button, for a choice the whole picker follows, such
   * as the service it searches; it stays put while the `setup` view replaces the list.
   */
  actions?(): VNode[]
  /** A control at the end of the search field that narrows the list, such as a category. */
  'search-trailing'?(): VNode[]
  trailing?(props: { item: AppPickerItem }): VNode[]
  /** What the list says when it has nothing to show, such as a link; `emptyLabel` by default. */
  empty?(): VNode[]
  /**
   * Shown instead of the search and list while the picker needs something before it can list
   * anything, such as a service's key.
   */
  setup?(): VNode[]
  /** Actions or details below the list; `highlighted` is the item under the pointer or keys. */
  footer?(props: { close: () => void; highlighted: AppPickerItem | null }): VNode[]
}
</script>

<script setup lang="ts">
import { useInfiniteScroll, unrefElement } from '@vueuse/core'
import {
  ListboxContent,
  ListboxFilter,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxRoot,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
  type AcceptableValue
} from 'reka-ui'
import { computed, shallowRef, useTemplateRef, watch, type ComponentPublicInstance } from 'vue'

import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'
import { fuzzySearch } from '@open-pencil/vue/shared/search'

import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { APP_PICKER_COLUMNS } from '@/theme/select/picker'

import { usePickerUI } from './ui'

const {
  heading,
  items,
  searchPlaceholder,
  emptyLabel,
  closeLabel,
  selected,
  tooltip,
  tooltipSide = 'top',
  density,
  layout,
  hasMore = false,
  loading = false,
  search = 'local',
  side = 'left',
  align = 'start',
  ui
} = defineProps<AppPickerProps>()
const emit = defineEmits<{
  select: [value: string]
  loadMore: []
  closeAutoFocus: [event: Event]
}>()
const slots = defineSlots<AppPickerSlots>()
const open = defineModel<boolean>('open', { default: false })
const { portalActive } = useRetainedPopup(open, () => close())
const query = defineModel<string>('query', { default: '' })
// However the list closes, by the user or from outside through v-model, it reopens unfiltered.
watch(open, (isOpen) => {
  if (!isOpen) query.value = ''
})
const { styles, variants } = usePickerUI({
  variants: () => ({ density, layout }),
  ui: () => ({
    content: ui?.content,
    header: ui?.header,
    title: ui?.title,
    setup: ui?.setup,
    search: ui?.search,
    searchIcon: ui?.searchIcon,
    input: ui?.input,
    list: ui?.list,
    group: ui?.group,
    placeholder: ui?.placeholder,
    empty: ui?.empty,
    groupLabel: ui?.groupLabel,
    item: ui?.item,
    leading: ui?.leading,
    text: ui?.text,
    label: ui?.label,
    description: ui?.description,
    check: ui?.check,
    footer: ui?.footer
  })
})

const matches = computed(() => {
  const term = query.value.trim()
  return term && search === 'local'
    ? fuzzySearch(items, ['label', 'description', 'group'], term)
    : items
})
const groups = computed(() => {
  const byGroup = new Map<string, AppPickerItem[]>()
  for (const item of matches.value) {
    const key = item.group ?? ''
    byGroup.set(key, [...(byGroup.get(key) ?? []), item])
  }
  return [...byGroup.entries()]
})

const highlighted = shallowRef<AppPickerItem | null>(null)
watch(matches, () => {
  highlighted.value = null
})
function highlight(payload: { value: AcceptableValue } | undefined) {
  highlighted.value = matches.value.find((item) => item.value === payload?.value) ?? null
}

/** Thumbnails a row in the grid and gallery layouts; null for a list. */
const columns = computed(() => {
  const { layout: shown = 'list' } = variants.value
  return shown === 'list' ? null : APP_PICKER_COLUMNS[shown]
})
/** Placeholders shown while loading: the visible rows of thumbnails, or a few list rows. */
const LOADING_PLACEHOLDERS = computed(
  () =>
    ({ list: 3, grid: APP_PICKER_COLUMNS.grid * 7, gallery: 12 })[variants.value.layout ?? 'list']
)

const ROW_KEYS = new Map([
  ['ArrowDown', 1],
  ['ArrowUp', -1]
])
// ListboxRoot is generic, so its instance type is spelled as the part used here.
const listbox = useTemplateRef<{ highlightItem: (value: AcceptableValue) => void }>('listboxRoot')
// Reka moves through a listbox one item at a time. A grid lays it out horizontally, so
// left and right move an item, and up and down move a row here; with nothing highlighted, they
// start at the first item.
function moveRow(event: KeyboardEvent) {
  const rows = ROW_KEYS.get(event.key)
  const perRow = columns.value
  if (!perRow || !rows) return
  event.preventDefault()
  const current = highlighted.value?.value
  const index = matches.value.findIndex((item) => item.value === current)
  const target = index === -1 ? 0 : index + rows * perRow
  const next = matches.value[clamp(target, 0, matches.value.length - 1)]
  if (next) listbox.value?.highlightItem(next.value)
}

const list = useTemplateRef<ComponentPublicInstance>('listContent')
useInfiniteScroll(
  () => unrefElement(list),
  () => emit('loadMore'),
  {
    distance: 120,
    canLoadMore: () => open.value && hasMore
  }
)

function close() {
  open.value = false
}

function select(value: AcceptableValue) {
  if (typeof value !== 'string') return
  close()
  emit('select', value)
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <Tip v-if="slots.trigger" as-child :side="tooltipSide" :label="tooltip" :disabled="!tooltip">
      <PopoverTrigger as-child>
        <slot name="trigger" />
      </PopoverTrigger>
    </Tip>
    <PopoverAnchor v-else as-child>
      <slot name="anchor" />
    </PopoverAnchor>
    <PopoverPortal v-if="portalActive">
      <PopoverContent
        :side="side"
        :align="align"
        :side-offset="8"
        :collision-padding="8"
        :aria-label="heading"
        :class="styles.content"
        @open-auto-focus.prevent
        @close-auto-focus="emit('closeAutoFocus', $event)"
      >
        <div :class="styles.header">
          <h3 :class="styles.title">{{ heading }}</h3>
          <slot name="actions" />
          <PopoverClose as-child>
            <IconButton :label="closeLabel">
              <icon-lucide-x class="size-3.5" />
            </IconButton>
          </PopoverClose>
        </div>
        <div v-if="slots.setup" :class="styles.setup">
          <slot name="setup" />
        </div>
        <ListboxRoot
          v-else
          ref="listboxRoot"
          class="flex min-h-0 flex-1 flex-col"
          highlight-on-hover
          :orientation="columns ? 'horizontal' : 'vertical'"
          @update:model-value="select"
          @highlight="highlight"
          @keydown="moveRow"
        >
          <div :class="styles.search">
            <icon-lucide-search :class="styles.searchIcon" />
            <ListboxFilter
              v-model="query"
              auto-focus
              :placeholder="searchPlaceholder"
              :aria-label="searchPlaceholder"
              :class="styles.input"
            />
            <slot name="search-trailing" />
          </div>
          <ListboxContent ref="listContent" :class="styles.list" :aria-label="heading">
            <div v-if="groups.length === 0 && loading" :class="styles.group">
              <span class="sr-only" role="status">{{ emptyLabel }}</span>
              <span
                v-for="index in LOADING_PLACEHOLDERS"
                :key="index"
                aria-hidden="true"
                :class="styles.placeholder"
              />
            </div>
            <p v-else-if="groups.length === 0" :class="styles.empty">
              <slot name="empty">{{ emptyLabel }}</slot>
            </p>
            <ListboxGroup v-for="[group, entries] in groups" :key="group" :class="styles.group">
              <ListboxGroupLabel v-if="group" :class="styles.groupLabel">
                {{ group }}
              </ListboxGroupLabel>
              <!-- Reka marks a disabled option only with data-disabled; assistive tech needs aria-disabled. -->
              <ListboxItem
                v-for="item in entries"
                :key="item.value"
                :value="item.value"
                :disabled="item.disabled"
                :aria-disabled="item.disabled || undefined"
                :aria-label="columns ? item.label : undefined"
                :data-selected="item.value === selected || undefined"
                :class="styles.item"
              >
                <span v-if="slots.leading" :class="styles.leading">
                  <slot name="leading" :item="item" />
                </span>
                <span :class="styles.text">
                  <span :class="styles.label">{{ item.label }}</span>
                  <span
                    v-if="item.description && variants.density === 'comfortable'"
                    :class="styles.description"
                  >
                    {{ item.description }}
                  </span>
                </span>
                <slot name="trailing" :item="item" />
                <icon-lucide-check v-if="item.value === selected" :class="styles.check" />
              </ListboxItem>
            </ListboxGroup>
          </ListboxContent>
        </ListboxRoot>
        <div v-if="slots.footer" :class="styles.footer">
          <slot name="footer" :close="close" :highlighted="highlighted" />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
