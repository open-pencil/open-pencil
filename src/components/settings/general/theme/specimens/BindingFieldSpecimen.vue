<script setup lang="ts">
import type { BindingState } from '@open-pencil/vue/controls/binding-provider'
import { useMessages } from '@open-pencil/vue/i18n'

import BindingPill from '@/components/ui/binding/BindingPill.vue'
import BindingTrigger from '@/components/ui/binding/BindingTrigger.vue'
import { useBindingFieldUI } from '@/components/ui/binding/ui'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const states = variantValues<BindingState>(THEMED_COMPONENTS.bindingField, 'state')
const binding = useBindingFieldUI()
</script>

<template>
  <SpecimenGroup label="state · trigger">
    <span v-for="state in states" :key="state" class="flex items-center gap-1 text-2xs">
      <BindingTrigger :state="state" :label="messages.themeSampleAction" />{{ state }}
    </span>
  </SpecimenGroup>
  <SpecimenGroup label="open · derived · disabled">
    <BindingTrigger open :label="messages.themeSampleAction" />
    <BindingTrigger state="bound" derived :label="messages.themeSampleAction" />
    <BindingTrigger disabled :label="messages.themeSampleAction" />
  </SpecimenGroup>
  <SpecimenGroup label="pill · unresolved · derived · disabled">
    <div class="flex w-28"><BindingPill :label="messages.themeSampleValue" /></div>
    <div class="flex w-28"><BindingPill :label="messages.themeSampleValue" unresolved /></div>
    <div class="flex w-28"><BindingPill :label="messages.themeSampleValue" derived /></div>
    <div class="flex w-28"><BindingPill :label="messages.themeSampleValue" disabled /></div>
  </SpecimenGroup>
  <SpecimenGroup label="create">
    <div :class="binding.createForm" class="w-56">
      <input
        :class="binding.createInput"
        :value="messages.themeSampleValue"
        :aria-label="messages.themeSampleLabel"
      />
    </div>
  </SpecimenGroup>
</template>
