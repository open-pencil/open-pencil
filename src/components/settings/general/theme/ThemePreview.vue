<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { themeStyle, type ThemeDefinition } from '@/app/shell/theme/define'
import theme from '@/theme/settings/theme/preview'

/** A theme drawn small in its own colors, whatever theme the page around it is in. */
const { definition } = defineProps<{ definition: ThemeDefinition }>()

const styles = tv(theme)()
const style = computed(() => themeStyle(definition))
</script>

<template>
  <div
    data-slot="theme-preview"
    :data-appearance="definition.appearance"
    :style="style"
    :class="styles.root()"
    aria-hidden="true"
  >
    <div :class="styles.panel()">
      <div :class="styles.selected()"><div :class="styles.strong()" /></div>
      <div :class="styles.muted()" />
      <div :class="styles.strong()" />
      <div :class="styles.muted()" />
      <div :class="styles.field()" />
    </div>
    <div :class="styles.canvas()"><div :class="styles.action()" /></div>
  </div>
</template>
