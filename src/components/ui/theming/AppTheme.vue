<script setup lang="ts">
import type { ThemeOverrides } from './components'
import { provideComponentTheme } from './context'

/**
 * Restyles the shared components inside it, popovers and dialogs they open included. Replace `ui`
 * to change the theme; components rebuild their styles when they get a new object.
 */
const { ui } = defineProps<{ ui: ThemeOverrides }>()
provideComponentTheme(() => ui)
</script>

<template>
  <slot />
</template>
