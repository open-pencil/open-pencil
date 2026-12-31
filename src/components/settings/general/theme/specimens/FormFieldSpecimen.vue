<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const sizes = variantValues<'md' | 'lg'>(THEMED_COMPONENTS.formField, 'size')
</script>

<template>
  <SpecimenGroup v-for="size in sizes" :key="size" :label="`size: ${size}`" layout="column">
    <AppFormField
      :size="size"
      :label="messages.themeSampleLabel"
      :hint="messages.themeSampleText"
      class="w-full"
    >
      <template #default="{ id, describedBy }">
        <AppInput
          :id="id"
          :model-value="messages.themeSampleValue"
          :size="size"
          :aria-describedby="describedBy"
        />
      </template>
    </AppFormField>
  </SpecimenGroup>
  <SpecimenGroup label="error" layout="column">
    <AppFormField
      :label="messages.themeSampleLabel"
      :error="messages.themeSampleText"
      class="w-full"
    >
      <template #default="{ id, invalid, describedBy }">
        <AppInput
          :id="id"
          :model-value="messages.themeSampleValue"
          :state="invalid ? 'invalid' : 'idle'"
          :aria-invalid="invalid || undefined"
          :aria-describedby="describedBy"
        />
      </template>
    </AppFormField>
  </SpecimenGroup>
  <SpecimenGroup label="label-actions" layout="column">
    <AppFormField :label="messages.themeSampleLabel" class="w-full">
      <template #label-actions>
        <AppButton variant="link" size="xs">{{ messages.themeSampleAction }}</AppButton>
      </template>
      <template #default="{ id }">
        <AppInput :id="id" :model-value="messages.themeSampleValue" />
      </template>
    </AppFormField>
  </SpecimenGroup>
  <SpecimenGroup label="labelHidden" layout="column">
    <AppFormField :label="messages.themeSampleLabel" label-hidden class="w-full">
      <template #default="{ id }">
        <AppInput :id="id" model-value="" :placeholder="messages.themeSampleLabel" />
      </template>
    </AppFormField>
  </SpecimenGroup>
</template>
