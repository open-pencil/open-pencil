<script setup lang="ts">
import type { Editor } from '@open-pencil/core'
import { provideEditor } from '@open-pencil/vue'
import { CanvasRoot, CanvasSurface } from '@open-pencil/vue/canvas'

/**
 * A live canvas on the playground's private editor, which only draws: the browser frames what it
 * shows, and the document's own editor never sees it. It draws the page the editor is on, in the
 * modes and on the color the preview gives it. The caller positions it, `relative` or `absolute`,
 * which the surface fills.
 */
const { editor } = defineProps<{ editor: Editor }>()
const emit = defineEmits<{ ready: [] }>()
provideEditor(editor)
</script>

<template>
  <div class="min-h-0 min-w-0 overflow-hidden">
    <CanvasRoot :show-rulers="false" :input="false" @ready="emit('ready')">
      <CanvasSurface class="absolute inset-0 size-full" />
    </CanvasRoot>
    <slot />
  </div>
</template>
