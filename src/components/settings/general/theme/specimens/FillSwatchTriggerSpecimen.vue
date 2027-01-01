<script setup lang="ts">
import type { Fill } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import FillSwatchTrigger from '@/components/ui/paint/FillSwatchTrigger.vue'
import { useFillSwatchTriggerUI } from '@/components/ui/paint/swatch-trigger'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type SwatchTriggerSize = 'sm' | 'md'

const FILL: Fill = {
  type: 'SOLID',
  color: { r: 0.39, g: 0.4, b: 0.95, a: 1 },
  opacity: 1,
  visible: true
}

/** A framed trigger holds an icon, such as an effect's; rows that use one draw it from its classes. */
const panels = useMessages('panels')
const sizes = variantValues<SwatchTriggerSize>(THEMED_COMPONENTS.fillSwatchTrigger, 'size')
const { classes: framed } = useFillSwatchTriggerUI({ variants: { size: 'md', framed: true } })
</script>

<template>
  <SpecimenGroup label="size">
    <FillSwatchTrigger
      v-for="size in sizes"
      :key="size"
      :size="size"
      :fill="FILL"
      :label="panels.fill"
    />
  </SpecimenGroup>
  <SpecimenGroup label="framed">
    <button type="button" :class="framed.root" :aria-label="panels.blur">
      <icon-lucide-droplet class="size-3 text-muted" />
    </button>
  </SpecimenGroup>
  <SpecimenGroup label="disabled">
    <FillSwatchTrigger :fill="FILL" :label="panels.fill" disabled />
  </SpecimenGroup>
</template>
