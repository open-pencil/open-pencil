<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import PanelGrid, { type PanelGridProps } from '@/components/ui/panel/PanelGrid.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type PanelGridColumns = NonNullable<PanelGridProps['columns']>
type PanelGridDistribution = NonNullable<PanelGridProps['distribution']>

function isColumns(value: number): value is PanelGridColumns {
  return value === 1 || value === 2 || value === 3
}

const messages = useMessages('settings')
const theme = THEMED_COMPONENTS.panelGrid
const columns = variantValues(theme, 'columns').map(Number).filter(isColumns)
const distributions = variantValues<PanelGridDistribution>(theme, 'distribution')
</script>

<template>
  <SpecimenGroup label="columns" layout="column">
    <PanelGrid v-for="count in columns" :key="count" :columns="count" class="w-64">
      <AppInput
        v-for="field in count"
        :key="field"
        :model-value="String(count)"
        tone="panel"
        size="xs"
        :aria-label="messages.themeSampleLabel"
      />
    </PanelGrid>
  </SpecimenGroup>
  <SpecimenGroup label="distribution" layout="column">
    <PanelGrid
      v-for="distribution in distributions"
      :key="distribution"
      :columns="2"
      :distribution="distribution"
      class="w-64"
    >
      <AppInput
        :model-value="distribution"
        tone="panel"
        size="xs"
        :aria-label="messages.themeSampleLabel"
      />
      <AppInput
        :model-value="messages.themeSampleValue"
        tone="panel"
        size="xs"
        :aria-label="messages.themeSampleLabel"
      />
    </PanelGrid>
  </SpecimenGroup>
  <SpecimenGroup label="actions" layout="column">
    <PanelGrid :columns="2" class="w-64">
      <AppInput
        :model-value="messages.themeSampleValue"
        tone="panel"
        size="xs"
        :aria-label="messages.themeSampleLabel"
      />
      <AppInput
        :model-value="messages.themeSampleValue"
        tone="panel"
        size="xs"
        :aria-label="messages.themeSampleLabel"
      />
      <template #actions>
        <IconButton :label="messages.themeSampleAction"
          ><icon-lucide-link class="size-3.5"
        /></IconButton>
      </template>
    </PanelGrid>
  </SpecimenGroup>
</template>
