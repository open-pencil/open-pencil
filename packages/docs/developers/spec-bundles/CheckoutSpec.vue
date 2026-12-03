<script setup lang="ts">
import { defineComponent, h } from 'vue'

import { readSpecBundle } from '@open-pencil/comark'
import { defineSpecComponent } from '@open-pencil/comark/vue'

import text from './checkout.spec.json?raw'

/** A heading of the example, which the page's outline leaves out. */
function exampleHeading(tag: 'h2' | 'h3') {
  return defineComponent({
    setup:
      (_, { slots }) =>
      () =>
        h(tag, { class: 'ignore-header' }, slots.default?.())
  })
}

const read = readSpecBundle(text)
if (!read.ok) throw new Error(read.error)
const Spec = defineSpecComponent(read.bundle, {
  components: { h2: exampleHeading('h2'), h3: exampleHeading('h3') }
})
</script>

<template>
  <div class="spec-example">
    <Suspense><Spec :value="read.bundle.markdown" /></Suspense>
  </div>
</template>

<style scoped>
.spec-example {
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  padding: 8px 24px;
  margin: 16px 0;
}

.spec-example :deep(.op-spec-instance) {
  display: block;
  margin: 16px 0;
}

.spec-example :deep(.op-spec-token) {
  font-family: var(--vp-font-family-mono);
  font-size: 0.9em;
}
</style>
