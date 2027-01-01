<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import { THEMED_COMPONENTS } from '@/components/ui/theming/components'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type SwitchSize = 'sm' | 'md'
type SwitchState = 'idle' | 'mixed'

const CHECKED = [false, true] as const

const messages = useMessages('settings')
const theme = THEMED_COMPONENTS.switch
const sizes = variantValues<SwitchSize>(theme, 'size')
const states = variantValues<SwitchState>(theme, 'state')
</script>

<template>
  <SpecimenGroup v-for="size in sizes" :key="size" :label="`size: ${size} · off · on`">
    <AppSwitch
      v-for="checked in CHECKED"
      :key="String(checked)"
      :model-value="checked"
      :size="size"
      :label="messages.themeSampleLabel"
    />
  </SpecimenGroup>
  <SpecimenGroup label="state">
    <AppSwitch
      v-for="state in states"
      :key="state"
      :model-value="false"
      :state="state"
      :label="messages.themeSampleLabel"
    />
  </SpecimenGroup>
  <SpecimenGroup label="disabled · off · on">
    <AppSwitch
      v-for="checked in CHECKED"
      :key="String(checked)"
      :model-value="checked"
      :label="messages.themeSampleLabel"
      disabled
    />
  </SpecimenGroup>
</template>
