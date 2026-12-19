<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'

import type { InlineRenameState } from '@open-pencil/vue/editor/inline-rename'
import { useMessages } from '@open-pencil/vue/i18n'

const { pageId, rename } = defineProps<{
  pageId: string
  folder?: boolean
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
    <icon-lucide-folder v-if="folder" :class="ui.icon" />
    <icon-lucide-file v-else :class="ui.icon" />
    <input
      ref="input"
      data-test-id="pages-item-input"
      :aria-label="folder ? pageMessages.folderNameLabel : pageMessages.pageNameLabel"
      :class="ui.input"
      :value="name"
      @blur="rename.commit(pageId, $event)"
      @keydown.stop="rename.onKeydown"
    />
  </div>
</template>
