<script setup lang="ts">
import { DropdownMenuCheckboxItem, DropdownMenuItemIndicator } from 'reka-ui'

import { useMenuCheckItemUI } from './menu'

/** A menu item that turns something on or off, with its check before the label. */
const checked = defineModel<boolean>({ required: true })
const styles = useMenuCheckItemUI()
</script>

<template>
  <DropdownMenuCheckboxItem
    :model-value="checked"
    :class="styles.item"
    @update:model-value="checked = $event === true"
  >
    <DropdownMenuItemIndicator :class="styles.indicator">
      <icon-lucide-check class="size-3.5" />
    </DropdownMenuItemIndicator>
    <slot />
  </DropdownMenuCheckboxItem>
</template>
