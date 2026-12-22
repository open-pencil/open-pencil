<script setup lang="ts">
import { PopoverContent, PopoverPortal } from 'reka-ui'
import { computed, type Component } from 'vue'

import type { PlacedTitleButton, TitleButton } from '@open-pencil/core/canvas'
import { useMessages } from '@open-pencil/vue/i18n'

import { useMenuUI } from '@/components/ui/menu/menu'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'

/**
 * The menu a title button opens beside it: More's actions and Customize frame header, or only
 * Customize on a right-click.
 */
const { at, canvas, items } = defineProps<{
  at: PlacedTitleButton | null
  canvas: HTMLElement | null
  /** The actions to list, each with its name and icon. */
  items: readonly { button: TitleButton; label: string; icon: Component }[]
}>()
const emit = defineEmits<{ close: []; run: [button: TitleButton]; customize: [] }>()

const settings = useMessages('settings')
const styles = useMenuUI(undefined, { tone: 'default', justify: 'start' })

const reference = computed(() => {
  const current = at
  const element = canvas
  if (!current || !element) return null
  return {
    getBoundingClientRect() {
      const bounds = element.getBoundingClientRect()
      const { rect } = current
      return new DOMRect(bounds.left + rect.x, bounds.top + rect.y, rect.width, rect.height)
    }
  }
})

function choose(button: TitleButton) {
  emit('run', button)
  emit('close')
}

function customize() {
  emit('customize')
  emit('close')
}
</script>

<template>
  <AppPopoverRoot :open="!!reference" @update:open="(open) => !open && emit('close')">
    <PopoverPortal>
      <PopoverContent
        v-if="reference"
        :reference="reference"
        side="bottom"
        align="end"
        :side-offset="4"
        :collision-padding="8"
        :class="[styles.content, 'min-w-44']"
        data-test-id="title-button-menu"
        @open-auto-focus.prevent
      >
        <button
          v-for="item in items"
          :key="item.button"
          type="button"
          :class="styles.item"
          @click="choose(item.button)"
        >
          <component :is="item.icon" :class="styles.icon" />
          <span class="flex-1 text-start">{{ item.label }}</span>
        </button>
        <div v-if="items.length > 0" :class="styles.separator" />
        <button type="button" :class="styles.item" @click="customize">
          <icon-lucide-sliders-horizontal :class="styles.icon" />
          <span class="flex-1 text-start">{{ settings.customizeFrameHeader }}</span>
        </button>
      </PopoverContent>
    </PopoverPortal>
  </AppPopoverRoot>
</template>
