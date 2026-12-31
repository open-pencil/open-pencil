<script setup lang="ts">
import type { Fill } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import FillSwatch from '@/components/ui/paint/FillSwatch.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const SOLID: Fill = {
  type: 'SOLID',
  color: { r: 0.39, g: 0.4, b: 0.95, a: 1 },
  opacity: 1,
  visible: true
}
/** See-through, so the checkerboard behind it shows. */
const TRANSLUCENT: Fill = { ...SOLID, opacity: 0.4 }

const panels = useMessages('panels')
</script>

<template>
  <SpecimenGroup label="opaque · translucent">
    <FillSwatch :fill="SOLID" :label="panels.fill" class="size-8" />
    <FillSwatch :fill="TRANSLUCENT" :label="panels.fill" class="size-8" />
    <FillSwatch :fill="TRANSLUCENT" :label="panels.fill" class="h-6 w-24" />
  </SpecimenGroup>
</template>
