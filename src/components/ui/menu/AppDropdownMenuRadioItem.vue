<script setup lang="ts">
import { DropdownMenuItemIndicator, DropdownMenuRadioItem } from 'reka-ui'

import { useMenuCheckItemUI } from './menu'

/** One choice of a menu's radio group, with its check before the label. */
const { value } = defineProps<{ value: string }>()
const styles = useMenuCheckItemUI()
</script>

<template>
  <DropdownMenuRadioItem :value="value" :class="styles.item">
    <DropdownMenuItemIndicator :class="styles.indicator">
      <icon-lucide-check class="size-3.5" />
    </DropdownMenuItemIndicator>
    <slot />
  </DropdownMenuRadioItem>
</template>
