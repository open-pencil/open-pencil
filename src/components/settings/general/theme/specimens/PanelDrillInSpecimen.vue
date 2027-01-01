<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelDrillIn from '@/components/ui/panel/PanelDrillIn.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
const common = useMessages('common')
</script>

<template>
  <SpecimenGroup label="closed · open">
    <div
      v-for="open in [false, true]"
      :key="String(open)"
      class="flex h-36 w-60 flex-col overflow-hidden rounded border border-border"
    >
      <PanelDrillIn :open="open" :back="common.back" :parent="messages.themeSampleHeading">
        <div class="flex flex-col p-2 text-xs">
          <div v-for="number in 3" :key="number" class="flex h-7 items-center gap-2 px-1">
            {{ messages.themeSampleOption({ number }) }}
            <icon-lucide-chevron-right data-direction="reading" class="ms-auto size-3 text-muted" />
          </div>
        </div>
        <template #actions>
          <IconButton :label="messages.themeSampleAction"
            ><icon-lucide-ellipsis class="size-3.5"
          /></IconButton>
        </template>
        <template #detail>
          <p class="p-3 text-xs text-muted">{{ messages.themeSampleText }}</p>
        </template>
      </PanelDrillIn>
    </div>
  </SpecimenGroup>
</template>
