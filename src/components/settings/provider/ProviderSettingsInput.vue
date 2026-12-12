<script setup lang="ts" generic="T extends string | number">
import { useTemplateRef } from 'vue'

import AppInput from '@/components/ui/input/AppInput.vue'

/**
 * The text field of every Settings form, so fields read alike beside the selects they sit with.
 * Everything else, such as type, placeholder, autocomplete and listeners, passes through to
 * `AppInput`.
 */
const modelValue = defineModel<T>({ required: true })
const input = useTemplateRef('input')
defineExpose({ focus: (options?: FocusOptions) => input.value?.focus(options) })
</script>

<template>
  <AppInput ref="input" v-model="modelValue" size="sm" tone="panel" />
</template>
