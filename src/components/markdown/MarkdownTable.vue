<script setup lang="ts">
import type { ElementNode } from 'comark'
import { renderMarkdown } from 'comark/render'

import { useMessages } from '@open-pencil/vue/i18n'

import { parsedElement } from '@/app/shell/markdown/animate'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'

/** A table that scrolls on its own when wide, with a button that copies it as Markdown. */
const { __node: node } = defineProps<{
  // eslint-disable-next-line vue/prop-name-casing -- Comark passes the node only to `__node`.
  __node?: ElementNode
}>()

const common = useMessages('common')

async function markdown(): Promise<string> {
  // A streaming reply renders the table with an element per word; copy the table as written.
  return node ? renderMarkdown({ nodes: [parsedElement(node)] }) : ''
}
</script>

<template>
  <div data-markdown="table-wrapper">
    <div data-markdown="table-controls">
      <AppCopyButton
        :value="markdown"
        :label="common.copyTable"
        :copied-label="common.copied"
        icon
      />
    </div>
    <!-- Focusable, so a table too wide for the chat scrolls with the keyboard too, and its keys
         stay its own rather than moving the canvas's layers. -->
    <div data-markdown="table-scroll" tabindex="0" data-scroll-region>
      <table data-markdown="table">
        <slot />
      </table>
    </div>
  </div>
</template>
