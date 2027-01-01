<script setup lang="ts">
import { tv } from 'tailwind-variants'

import theme from '@/theme/settings/theme/specimen'

/** One labelled group of a specimen: a variant's values, or a state, side by side. */
const { label, layout = 'row' } = defineProps<{ label: string; layout?: 'row' | 'column' }>()
const styles = tv(theme)()
</script>

<template>
  <section :class="styles.group()">
    <h4 :class="styles.label()">{{ label }}</h4>
    <div :class="layout === 'row' ? styles.row() : styles.column()"><slot /></div>
  </section>
</template>
