<script setup lang="ts">
import { buttonTheme } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import type {
  AppButtonColor,
  AppButtonShape,
  AppButtonSize,
  AppButtonVariant
} from '@/components/ui/button/button'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const colors = variantValues<AppButtonColor>(buttonTheme, 'color')
const variants = variantValues<AppButtonVariant>(buttonTheme, 'variant')
const sizes = variantValues<AppButtonSize>(buttonTheme, 'size')
const shapes = variantValues<AppButtonShape>(buttonTheme, 'shape')
</script>

<template>
  <SpecimenGroup v-for="color in colors" :key="color" :label="`color: ${color}`">
    <AppButton v-for="variant in variants" :key="variant" :color="color" :variant="variant">
      {{ variant }}
    </AppButton>
  </SpecimenGroup>
  <SpecimenGroup label="size">
    <AppButton v-for="size in sizes" :key="size" :size="size" variant="outline">{{
      size
    }}</AppButton>
  </SpecimenGroup>
  <SpecimenGroup label="shape">
    <AppButton v-for="shape in shapes" :key="shape" :shape="shape" variant="outline">
      {{ shape }}
    </AppButton>
  </SpecimenGroup>
  <SpecimenGroup label="icon · disabled · loading">
    <AppButton color="primary" variant="solid">
      <template #leading><icon-lucide-plus /></template>
      {{ messages.themeSampleAction }}
    </AppButton>
    <AppButton color="primary" variant="solid" disabled>{{ messages.themeSampleAction }}</AppButton>
    <AppButton color="primary" variant="solid" loading>{{ messages.themeSampleAction }}</AppButton>
  </SpecimenGroup>
</template>
