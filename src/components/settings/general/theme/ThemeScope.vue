<script setup lang="ts">
import { computed } from 'vue'

import { provideThemeComponents } from '@/app/shell/theme/components'
import { themeStyle, type ThemeDefinition } from '@/app/shell/theme/define'

/**
 * Shows what is inside it in a theme's colors, corners, font, and component styles, whatever theme
 * the page around it is in. It is a picture: inert, so its controls take no focus.
 */
const { definition } = defineProps<{ definition: ThemeDefinition }>()

provideThemeComponents(() => definition.components ?? {})
const style = computed(() => themeStyle(definition))
</script>

<template>
  <div
    data-slot="theme-scope"
    :data-theme="definition.appearance"
    inert
    aria-hidden="true"
    :style="style"
  >
    <slot />
  </div>
</template>
