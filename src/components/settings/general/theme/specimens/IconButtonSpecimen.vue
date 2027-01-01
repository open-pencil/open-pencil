<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'
import type { ControlSize } from '@/theme/control'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const sizes = variantValues<ControlSize>(THEMED_COMPONENTS.iconButton, 'size')
</script>

<template>
  <SpecimenGroup label="size">
    <IconButton v-for="size in sizes" :key="size" :size="size" :label="messages.themeSampleAction">
      <icon-lucide-frame />
    </IconButton>
  </SpecimenGroup>
  <SpecimenGroup label="menu">
    <IconButton
      v-for="size in sizes"
      :key="size"
      :size="size"
      menu
      :label="messages.themeSampleAction"
    >
      <icon-lucide-frame />
    </IconButton>
  </SpecimenGroup>
  <SpecimenGroup label="active · toggle · disabled">
    <IconButton active :label="messages.themeSampleAction"
      ><icon-lucide-mouse-pointer-2
    /></IconButton>
    <IconButton toggle :label="messages.themeSampleAction"><icon-lucide-bold /></IconButton>
    <IconButton disabled :label="messages.themeSampleAction"><icon-lucide-trash-2 /></IconButton>
  </SpecimenGroup>
</template>
