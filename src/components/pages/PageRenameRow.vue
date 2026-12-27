<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'

import type { InlineRenameState } from '@open-pencil/vue/editor/inline-rename'
import { useMessages } from '@open-pencil/vue/i18n'

const { pageId, rename } = defineProps<{
  pageId: string
  name: string
  rename: InlineRenameState<string>
  ui: { row: string; icon: string; input: string }
}>()

// Its own component, as the layer tree's rename row is: a ref in the pages' v-for is an array.
const input = useTemplateRef<HTMLInputElement>('input')
const pageMessages = useMessages('pages')

watch(input, (element) => {
  if (element) void rename.focusInput(element)
})
</script>

<template>
  <div :class="ui.row">
    <icon-lucide-file :class="ui.icon" />
    <input
      ref="input"
      data-test-id="pages-item-input"
      :aria-label="pageMessages.pageNameLabel"
      :class="ui.input"
      :value="name"
      @blur="rename.commit(pageId, $event)"
      @keydown.stop="rename.onKeydown"
    />
  </div>
</template>
