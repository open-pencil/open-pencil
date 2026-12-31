<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppDropOverlay from '@/components/ui/feedback/AppDropOverlay.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type DropOverlayShape = 'surface' | 'field'

const ACCEPTS = [true, false] as const

const messages = useMessages('settings')
const shapes = variantValues<DropOverlayShape>(THEMED_COMPONENTS.dropOverlay, 'shape')
</script>

<template>
  <SpecimenGroup v-for="shape in shapes" :key="shape" :label="`shape: ${shape} · accepts`">
    <div
      v-for="accepts in ACCEPTS"
      :key="String(accepts)"
      class="relative flex h-24 w-48 items-end rounded-xl border border-border bg-panel p-2 text-2xs text-muted"
    >
      {{ messages.themeSampleText }}
      <AppDropOverlay
        visible
        :shape="shape"
        :accepts="accepts"
        :label="messages.themeSampleLabel"
      />
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="without label">
    <div class="relative h-24 w-48 rounded-xl border border-border bg-panel">
      <AppDropOverlay visible />
    </div>
  </SpecimenGroup>
</template>
