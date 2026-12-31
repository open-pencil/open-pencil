<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { resolveTheme, type ThemeDefinition } from '@/app/shell/theme/define'
import theme from '@/theme/settings/theme/swatch'

/** A theme in its own colors at the size of an icon, beside its name in a list. */
const { definition } = defineProps<{ definition: ThemeDefinition }>()

const styles = tv(theme)()
const colors = computed(() => resolveTheme(definition).colors)
</script>

<template>
  <span aria-hidden="true" :class="styles.root()" :style="{ background: colors.background }">
    <span :class="styles.text()" :style="{ background: colors.text }" />
    <span :class="styles.accent()" :style="{ background: colors.accent }" />
  </span>
</template>
