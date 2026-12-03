<script setup lang="ts">
import { MarkdownDocument } from '@comark/vue'
import { defineClientComponent, useData } from 'vitepress'
import { defineComponent, h } from 'vue'

import { data } from './checkout.data'
import documentURL from './checkout.fig?url'

// The engine loads only in the browser, and only for the live canvas.
const DocumentCanvas = defineClientComponent(async () => {
  await import('@open-pencil/core/runtime-assets/install')
  return (await import('@open-pencil/vue/canvas')).DocumentCanvas
})

const { isDark } = useData()

/** The `::canvas` element: a live canvas of the file this page serves through Vite, in the site's theme. */
const OpenPencilCanvas = defineComponent({
  inheritAttrs: false,
  setup(_, { attrs }) {
    // The element's class and height hold its place while the engine loads.
    return () =>
      h('div', { class: attrs.class, style: attrs.style }, [
        h(DocumentCanvas, {
          node: attrs.node,
          src: documentURL,
          theme: isDark.value ? 'dark' : 'light',
          style: 'height:100%'
        })
      ])
  }
})
</script>

<template>
  <div class="comark-example">
    <Suspense>
      <MarkdownDocument
        :value="{ nodes: data.nodes }"
        :components="{ 'open-pencil-canvas': OpenPencilCanvas }"
      />
    </Suspense>
  </div>
</template>

<style scoped>
.comark-example {
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  padding: 8px 24px;
  margin: 16px 0;
}

.comark-example :deep(.op-spec-instance) {
  display: block;
  margin: 16px 0;
}

.comark-example :deep(.op-spec-token) {
  font-family: var(--vp-font-family-mono);
  font-size: 0.9em;
}

.comark-example :deep(.op-spec-canvas) {
  overflow: hidden;
  background: var(--vp-c-bg-soft);
  border-radius: 8px;
  margin: 16px 0;
}

.comark-example :deep(.op-spec) h2,
.comark-example :deep(.op-spec) h3 {
  border-top: none;
  margin-top: 24px;
}
</style>
