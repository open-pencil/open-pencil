<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type AcceptableValue
} from 'reka-ui'
import { computed, type Component } from 'vue'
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
import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuCheckboxItem from '@/components/ui/menu/AppDropdownMenuCheckboxItem.vue'
import AppDropdownMenuRadioItem from '@/components/ui/menu/AppDropdownMenuRadioItem.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'

/** What Find looks for: Replace on or off, the type of layer, and how words are matched. */
const emit = defineEmits<{
  /** Replace was turned on, and the menu has closed. */
  replaceShown: []
}>()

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

const messages = useMessages('find')
const menuCls = useMenuUI({ content: 'min-w-44' })
const { options, kindCounts, totalCount, replacing, canReplace, inReplace } = useEditorStore().find

const kinds = computed(() => [
  {
    value: 'all' as const,
    icon: IconLayers,
    label: messages.value.kindAll,
    count: totalCount.value
  },
  ...FIND_LAYER_KINDS.map((value) => ({
    value,
    icon: KIND_ICONS[value],
    label: messages.value[KIND_MESSAGES[value]],
    count: kindCounts.value[value]
  }))
])
const narrowed = computed(
  () => options.matchCase || options.wholeWord || (options.kind !== 'all' && !inReplace.value)
)

function chooseKind(value: AcceptableValue) {
  const chosen = kinds.value.find((kind) => kind.value === value)
  if (chosen) options.kind = chosen.value
}

/** Turning Replace on goes on to its field, rather than back to the button that opened the menu. */
let replaceTurnedOn = false
function toggleReplace(shown: boolean) {
  replacing.value = shown
  replaceTurnedOn = shown
}
function onClosed(event: Event) {
  if (!replaceTurnedOn) return
  replaceTurnedOn = false
  event.preventDefault()
  emit('replaceShown')
}
</script>

<template>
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
        @close-auto-focus="onClosed"
      >
        <MenuScrollArea>
          <template v-if="canReplace">
            <AppDropdownMenuCheckboxItem
              :model-value="replacing"
              @update:model-value="toggleReplace"
            >
              {{ messages.replace }}
            </AppDropdownMenuCheckboxItem>
            <DropdownMenuSeparator :class="menuCls.separator" />
          </template>
          <template v-if="!inReplace">
            <DropdownMenuRadioGroup :model-value="options.kind" @update:model-value="chooseKind">
              <AppDropdownMenuRadioItem v-for="kind in kinds" :key="kind.value" :value="kind.value">
                <component :is="kind.icon" class="size-3.5 text-muted" aria-hidden="true" />
                <span class="flex-1">{{ kind.label }}</span>
                <span v-if="kind.count" class="text-muted tabular-nums">{{ kind.count }}</span>
              </AppDropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator :class="menuCls.separator" />
          </template>
          <AppDropdownMenuCheckboxItem v-model="options.matchCase">
            {{ messages.matchCase }}
          </AppDropdownMenuCheckboxItem>
          <AppDropdownMenuCheckboxItem v-model="options.wholeWord">
            {{ messages.wholeWord }}
          </AppDropdownMenuCheckboxItem>
        </MenuScrollArea>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </AppDropdownMenuRoot>
</template>
