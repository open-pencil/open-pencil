<script setup lang="ts">
import { MarkdownDocument } from '@comark/vue'

import { data } from './checkout.data'
import LiveCanvas from './LiveCanvas.vue'
</script>

<template>
  <div class="comark-example">
    <Suspense>
      <MarkdownDocument
        :value="{ nodes: data.nodes }"
        :components="{ 'open-pencil-canvas': LiveCanvas }"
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
