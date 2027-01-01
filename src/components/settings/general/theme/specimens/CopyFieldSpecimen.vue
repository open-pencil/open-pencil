<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppCopyField from '@/components/ui/input/AppCopyField.vue'
import type { CopyFieldLook } from '@/components/ui/input/copy-field'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const common = useMessages('common')
const looks = variantValues<CopyFieldLook>(THEMED_COMPONENTS.copyField, 'look')
</script>

<template>
  <SpecimenGroup v-for="look in looks" :key="look" :label="`look: ${look}`" layout="column">
    <AppCopyField
      :look="look"
      :value="messages.themeSampleValue"
      :copy-label="common.copy"
      :copied-label="common.copied"
      class="w-full"
    />
  </SpecimenGroup>
  <SpecimenGroup label="without copy" layout="column">
    <AppCopyField look="code" :value="messages.themeSampleValue" />
  </SpecimenGroup>
</template>
