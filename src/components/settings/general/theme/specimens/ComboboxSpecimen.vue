<script setup lang="ts">
import { computed, ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import AppCombobox from '@/components/ui/select/AppCombobox.vue'
import { useComboboxUI } from '@/components/ui/select/ui'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'
import type { ControlSize } from '@/theme/control'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const common = useMessages('common')
const sizes = variantValues<ControlSize>(THEMED_COMPONENTS.combobox, 'size')
const options = computed(() =>
  [1, 2, 3].map((number) => ({
    value: `option-${number}`,
    label: messages.value.themeSampleOption({ number })
  }))
)
const chosen = ref('option-1')
const unset = ref('')
const { classes: list } = useComboboxUI()
</script>

<template>
  <SpecimenGroup label="size" layout="column">
    <AppCombobox
      v-for="size in sizes"
      :key="size"
      v-model="chosen"
      :size="size"
      :options="options"
      :label="messages.themeSampleLabel"
      class="w-48"
    />
  </SpecimenGroup>
  <SpecimenGroup label="placeholder · invalid · disabled">
    <AppCombobox
      v-model="unset"
      :options="options"
      :placeholder="messages.themeSampleLabel"
      :label="messages.themeSampleLabel"
      class="w-32"
    />
    <AppCombobox
      v-model="chosen"
      :options="options"
      :label="messages.themeSampleLabel"
      aria-invalid="true"
      class="w-32"
    />
    <AppCombobox
      v-model="chosen"
      :options="options"
      :label="messages.themeSampleLabel"
      disabled
      class="w-32"
    />
  </SpecimenGroup>
  <SpecimenGroup label="list">
    <div :class="list.content" class="w-56">
      <div :class="list.search">
        <icon-lucide-search :class="list.searchIcon" />
        <input :class="list.input" :placeholder="common.search" :aria-label="common.search" />
      </div>
      <div :class="list.viewport">
        <div :class="list.groupLabel">{{ messages.themeSampleHeading }}</div>
        <div :class="list.item">
          <span :class="list.indicator"><icon-lucide-check class="size-3 text-primary" /></span>
          <div class="min-w-0 flex-1">
            <div class="truncate text-surface">{{ messages.themeSampleOption({ number: 1 }) }}</div>
            <div :class="list.description">{{ messages.themeSampleValue }}</div>
          </div>
          <span :class="list.meta">{{ messages.themeSampleLabel }}</span>
        </div>
        <div :class="list.item" data-highlighted>
          <div class="min-w-0 flex-1 truncate">{{ messages.themeSampleOption({ number: 2 }) }}</div>
        </div>
        <div :class="list.item" data-disabled>
          <div class="min-w-0 flex-1 truncate">{{ messages.themeSampleOption({ number: 3 }) }}</div>
        </div>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="empty">
    <div :class="list.content" class="w-56">
      <div :class="list.search">
        <icon-lucide-search :class="list.searchIcon" />
        <input :class="list.input" :value="messages.themeSampleValue" :aria-label="common.search" />
      </div>
      <div :class="list.viewport">
        <div :class="list.empty">{{ common.noResults }}</div>
      </div>
    </div>
  </SpecimenGroup>
</template>
