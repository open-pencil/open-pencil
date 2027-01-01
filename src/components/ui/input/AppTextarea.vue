<script setup lang="ts">
import { useTextareaUI } from './textarea'

const model = defineModel<string>({ default: '' })

const { rows = 3, disabled = false } = defineProps<{ rows?: number; disabled?: boolean }>()
const { styles } = useTextareaUI()
</script>

<template>
  <textarea v-model="model" :rows="rows" :disabled="disabled" :class="styles.base" />
</template>
