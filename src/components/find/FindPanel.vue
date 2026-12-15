<script setup lang="ts">
import { useVirtualList } from '@vueuse/core'
import { sum, sumBy } from 'es-toolkit/math'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, nextTick, useTemplateRef, watch, type Component } from 'vue'
import IconComponent from '~icons/lucide/component'
import IconDiamond from '~icons/lucide/diamond'
import IconEllipsis from '~icons/lucide/ellipsis'
import IconFrame from '~icons/lucide/frame'
import IconImage from '~icons/lucide/image'
import IconLayers from '~icons/lucide/layers'
import IconShapes from '~icons/lucide/shapes'
import IconType from '~icons/lucide/type'

import { FIND_LAYER_KINDS, type FindLayerKind } from '@open-pencil/core'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { remToPx } from '@/app/shell/root-font-size'
import { toast } from '@/app/shell/ui'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { findPanelTheme } from '@/theme/find'

import FindMatchRow from './FindMatchRow.vue'
import { findRows, type FindRow } from './rows'

/** The heights of `h-7` and, for a row of two lines, `h-11`, which the virtual list counts in. */
const ROW_HEIGHT_REM = 1.75
const TALL_ROW_HEIGHT_REM = 2.75

/** The type filter's icons; components take their sets' icon, which instances do not share. */
const KIND_ICONS = {
  text: IconType,
  frame: IconFrame,
  component: IconComponent,
  instance: IconDiamond,
  image: IconImage,
  shape: IconShapes,
  other: IconEllipsis
} satisfies Record<FindLayerKind, Component>

const KIND_MESSAGES = {
  text: 'kindText',
  frame: 'kindFrame',
  component: 'kindComponent',
  instance: 'kindInstance',
  image: 'kindImage',
  shape: 'kindShape',
  other: 'kindOther'
} as const satisfies Record<FindLayerKind, string>

const store = useEditorStore()
const messages = useMessages('find')
const common = useMessages('common')
const styles = tv(findPanelTheme)()
const menuCls = useMenuUI({ content: 'min-w-44' })
const itemCls = menuItem({ justify: 'start', class: 'relative ps-7' })
const field = useTemplateRef('field')
const replacementField = useTemplateRef('replacement')

const { find } = store
const { options, matches, kindCounts, index, replacing, canReplace, inReplace, loadingPages } = find

const scopeModel = computed({
  get: () => options.scope,
  set: (value: string) => {
    if (value === 'page' || value === 'document') options.scope = value
  }
})
const scopeOptions = computed(() => [
  { value: 'page', label: messages.value.scopePage },
  { value: 'document', label: messages.value.scopeDocument }
])
const kinds = computed(() => [
  { value: 'all' as const, icon: IconLayers, label: messages.value.kindAll },
  ...FIND_LAYER_KINDS.map((value) => ({
    value,
    icon: KIND_ICONS[value],
    label: messages.value[KIND_MESSAGES[value]]
  }))
])
function countOf(kind: FindLayerKind | 'all'): number {
  return kind === 'all' ? sum(Object.values(kindCounts.value)) : (kindCounts.value[kind] ?? 0)
}
const narrowed = computed(
  () => options.matchCase || options.wholeWord || (options.kind !== 'all' && !inReplace.value)
)
const empty = computed(() => matches.value.length === 0)

const status = computed(() => {
  if (loadingPages.value) return messages.value.loading
  if (!options.query) return ''
  if (empty.value) return messages.value.noMatches
  return messages.value.count({ current: index.value + 1, total: matches.value.length })
})

const rows = computed(() => findRows(matches.value, store.graph, options.scope === 'document'))
function rowHeight(row: FindRow): number {
  return remToPx(row.kind === 'match' && row.tall ? TALL_ROW_HEIGHT_REM : ROW_HEIGHT_REM)
}
const { list, containerProps, wrapperProps } = useVirtualList(rows, {
  itemHeight: (at) => rowHeight(rows.value[at]),
  overscan: 10
})

/** Scrolls the current match's row into view, only as far as it takes. */
async function revealRow() {
  await nextTick()
  const viewport = containerProps.ref.value
  const row = rows.value.findIndex((item) => item.kind === 'match' && item.index === index.value)
  if (!viewport || row === -1) return
  const top = sumBy(rows.value.slice(0, row), rowHeight)
  const bottom = top + rowHeight(rows.value[row])
  if (top < viewport.scrollTop) viewport.scrollTop = top
  else if (bottom > viewport.scrollTop + viewport.clientHeight)
    viewport.scrollTop = bottom - viewport.clientHeight
}
watch([rows, index], () => void revealRow())

watch(
  find.focusRequest,
  async () => {
    await nextTick()
    field.value?.focus()
    field.value?.select()
  },
  { immediate: true }
)

/** Turning Replace on goes on to its field, rather than back to the button that opened the menu. */
let replaceTurnedOn = false
function toggleReplace(shown: boolean | 'indeterminate') {
  replacing.value = shown === true
  replaceTurnedOn = replacing.value
}
function onOptionsClosed(event: Event) {
  if (!replaceTurnedOn) return
  replaceTurnedOn = false
  event.preventDefault()
  replacementField.value?.focus()
}

async function replaceAll() {
  const count = await find.replaceAll()
  if (count !== null) toast.info(messages.value.replaced({ count }))
}
</script>

<template>
  <section
    data-test-id="find-panel"
    role="search"
    :aria-label="messages.title"
    :class="styles.root()"
    @keydown.escape.stop.prevent="find.close()"
  >
    <div :class="styles.toolbar()">
      <div :class="styles.toolbarRow()">
        <AppInput
          ref="field"
          v-model="options.query"
          type="search"
          size="sm"
          class="min-w-0 flex-1"
          :aria-label="messages.find"
          :placeholder="messages.find"
          @enter="(event) => find.step(event.shiftKey ? -1 : 1)"
        >
          <template #leading><icon-lucide-search class="size-3.5" /></template>
        </AppInput>
        <AppDropdownMenuRoot :modal="false">
          <DropdownMenuTrigger as-child>
            <IconButton :label="messages.options" :active="narrowed">
              <icon-lucide-settings-2 class="size-3.5" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent
              :class="menuCls.content"
              align="end"
              :side-offset="4"
              @close-auto-focus="onOptionsClosed"
            >
              <MenuScrollArea>
                <template v-if="canReplace">
                  <DropdownMenuCheckboxItem
                    :model-value="replacing"
                    :class="itemCls"
                    @update:model-value="toggleReplace"
                  >
                    <DropdownMenuItemIndicator :class="styles.menuIndicator()">
                      <icon-lucide-check class="size-3.5" />
                    </DropdownMenuItemIndicator>
                    {{ messages.replace }}
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuSeparator :class="menuCls.separator" />
                </template>
                <template v-if="!inReplace">
                  <DropdownMenuRadioGroup v-model="options.kind">
                    <DropdownMenuRadioItem
                      v-for="kind in kinds"
                      :key="kind.value"
                      :value="kind.value"
                      :class="itemCls"
                    >
                      <DropdownMenuItemIndicator :class="styles.menuIndicator()">
                        <icon-lucide-check class="size-3.5" />
                      </DropdownMenuItemIndicator>
                      <component :is="kind.icon" class="size-3.5 text-muted" aria-hidden="true" />
                      <span class="flex-1">{{ kind.label }}</span>
                      <span v-if="countOf(kind.value)" class="text-muted tabular-nums">{{
                        countOf(kind.value)
                      }}</span>
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator :class="menuCls.separator" />
                </template>
                <DropdownMenuCheckboxItem v-model="options.matchCase" :class="itemCls">
                  <DropdownMenuItemIndicator :class="styles.menuIndicator()">
                    <icon-lucide-check class="size-3.5" />
                  </DropdownMenuItemIndicator>
                  {{ messages.matchCase }}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem v-model="options.wholeWord" :class="itemCls">
                  <DropdownMenuItemIndicator :class="styles.menuIndicator()">
                    <icon-lucide-check class="size-3.5" />
                  </DropdownMenuItemIndicator>
                  {{ messages.wholeWord }}
                </DropdownMenuCheckboxItem>
              </MenuScrollArea>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </AppDropdownMenuRoot>
        <IconButton :label="common.close" @click="find.close()">
          <icon-lucide-x class="size-3.5" />
        </IconButton>
      </div>

      <div v-if="inReplace" :class="styles.toolbarRow()">
        <AppInput
          ref="replacement"
          v-model="options.replacement"
          size="sm"
          class="min-w-0 flex-1"
          :aria-label="messages.replaceWith"
          :placeholder="messages.replaceWith"
          @enter="find.replaceCurrent()"
        >
          <template #leading>
            <icon-lucide-arrow-right data-direction="reading" class="size-3.5" />
          </template>
        </AppInput>
        <IconButton
          :label="messages.replace"
          :disabled="empty || loadingPages"
          @click="find.replaceCurrent()"
        >
          <icon-lucide-replace class="size-3.5" />
        </IconButton>
        <IconButton
          :label="messages.replaceAll"
          :disabled="empty || loadingPages"
          @click="replaceAll"
        >
          <icon-lucide-replace-all class="size-3.5" />
        </IconButton>
      </div>

      <SegmentedControl v-model="scopeModel" :options="scopeOptions" :label="messages.scope" />
      <div :class="styles.toolbarRow()">
        <span :class="styles.status()" role="status">{{ status }}</span>
        <IconButton :label="messages.previous" :disabled="empty" @click="find.step(-1)">
          <icon-lucide-chevron-up class="size-3.5" />
        </IconButton>
        <IconButton :label="messages.next" :disabled="empty" @click="find.step(1)">
          <icon-lucide-chevron-down class="size-3.5" />
        </IconButton>
      </div>
    </div>

    <div v-bind="containerProps" :class="styles.list()">
      <ul v-bind="wrapperProps">
        <li v-for="{ data: row } in list" :key="row.key">
          <div v-if="row.kind === 'page'" :class="styles.page()">{{ row.name }}</div>
          <FindMatchRow
            v-else
            :match="row.match"
            :tall="row.tall"
            :current="row.index === index"
            @open="find.goTo(row.index)"
          />
        </li>
      </ul>
    </div>
  </section>
</template>
