<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import { useSelectPartsUI, type SelectVariants } from '@/components/ui/select/select'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type SelectPlacement = NonNullable<SelectVariants['placement']>
type SelectPadding = NonNullable<SelectVariants['padding']>

const messages = useMessages('settings')
const theme = THEMED_COMPONENTS.selectParts
const parts = useSelectPartsUI()
const placements = variantValues<SelectPlacement>(theme, 'placement').map((placement) => ({
  placement,
  classes: useSelectPartsUI(undefined, { placement })
}))
const paddings = variantValues<SelectPadding>(theme, 'padding').map((padding) => ({
  padding,
  classes: useSelectPartsUI(undefined, { padding })
}))
</script>

<template>
  <SpecimenGroup label="trigger">
    <div :class="parts.trigger" class="w-40">
      <span :class="parts.value">{{ messages.themeSampleOption({ number: 1 }) }}</span>
      <icon-lucide-chevron-down :class="parts.chevron" />
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="list">
    <div :class="parts.content" class="w-48">
      <div :class="parts.scrollButton"><icon-lucide-chevron-up class="size-3" /></div>
      <div :class="parts.viewport">
        <div :class="parts.label">{{ messages.themeSampleHeading }}</div>
        <div :class="parts.item">
          <span :class="parts.indicator"><icon-lucide-check class="size-3" /></span>
          {{ messages.themeSampleOption({ number: 1 }) }}
        </div>
        <div :class="parts.item" data-highlighted>
          {{ messages.themeSampleOption({ number: 2 }) }}
        </div>
        <div :class="parts.item" data-disabled>
          {{ messages.themeSampleOption({ number: 3 }) }}
        </div>
        <div :class="parts.separator" />
        <div :class="parts.item">{{ messages.themeSampleOption({ number: 4 }) }}</div>
      </div>
      <div :class="parts.scrollButton"><icon-lucide-chevron-down class="size-3" /></div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="placement">
    <div
      v-for="{ placement, classes } in placements"
      :key="placement"
      :class="classes.content"
      class="w-36"
    >
      <div :class="classes.item">
        <span :class="classes.indicator"><icon-lucide-check class="size-3" /></span>
        {{ placement }}
      </div>
      <div :class="classes.item">{{ messages.themeSampleOption({ number: 2 }) }}</div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="padding">
    <div
      v-for="{ padding, classes } in paddings"
      :key="padding"
      :class="classes.content"
      class="w-36"
    >
      <div :class="classes.item">
        <span :class="classes.indicator"><icon-lucide-check class="size-3" /></span>
        {{ padding }}
      </div>
      <div :class="classes.item">{{ messages.themeSampleOption({ number: 2 }) }}</div>
    </div>
  </SpecimenGroup>
</template>
