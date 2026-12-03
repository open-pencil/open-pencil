<script setup lang="ts">
import { defineClientComponent, useData } from 'vitepress'

import documentURL from './checkout.fig?url'

// The `::canvas` element: a live canvas of the file this page serves through Vite, in the site's
// theme. `src` is the plain name the options give; Vite serves the file at `documentURL`.
defineProps<{ node?: string; src?: string }>()

// The engine loads only in the browser, and only for the live canvas.
const DocumentCanvas = defineClientComponent(async () => {
  await import('@open-pencil/core/runtime-assets/install')
  return (await import('@open-pencil/vue/canvas')).DocumentCanvas
})

const { isDark } = useData()
</script>

<template>
  <!-- The element's class and height, on this div, hold its place while the engine loads. -->
  <div>
    <DocumentCanvas
      :node
      :src="documentURL"
      :theme="isDark ? 'dark' : 'light'"
      style="height: 100%"
    />
  </div>
</template>
