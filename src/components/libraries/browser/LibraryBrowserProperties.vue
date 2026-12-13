<script setup lang="ts">
import type { Editor } from '@open-pencil/core'
import { provideEditor } from '@open-pencil/vue'

import LibraryBrowserPropertyRows from './LibraryBrowserPropertyRows.vue'

/**
 * Gives the property controls below the playground's private editor rather than the document's,
 * so trying a value changes nothing in the file.
 */
const { editor, instanceId } = defineProps<{ editor: Editor; instanceId: string }>()
provideEditor(editor)
</script>

<template>
  <LibraryBrowserPropertyRows :instance-id="instanceId" />
</template>
