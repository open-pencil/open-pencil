<script setup lang="ts">
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { EditorView, keymap, lineNumbers } from '@codemirror/view'
import { useTemplateRef } from 'vue'

import { appMenuShortcuts } from '@/app/shell/menu/shortcut'
import { withoutMenuKeys } from '@/components/code-editor/keys'
import { specMarkdown } from '@/components/code-editor/markdown'
import { useCodeMirror } from '@/components/code-editor/useCodeMirror'
import { codeEditorTheme } from '@/theme/code/editor'

/**
 * A spec's Markdown, highlighted with its fenced code and numbered by line, wrapped to the editor's
 * width, left to right in any language.
 */
const { label } = defineProps<{ label: string }>()
const markdown = defineModel<string>({ required: true })

const host = useTemplateRef<HTMLElement>('host')
useCodeMirror(host, {
  doc: () => markdown.value,
  label: () => label,
  theme: codeEditorTheme,
  extensions: [
    lineNumbers(),
    specMarkdown(),
    history(),
    EditorView.lineWrapping,
    keymap.of(
      withoutMenuKeys([...defaultKeymap, ...historyKeymap, indentWithTab], appMenuShortcuts())
    ),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) markdown.value = update.state.doc.toString()
    })
  ]
})
</script>

<template>
  <div ref="host" dir="ltr" class="h-96 min-h-0 overflow-hidden rounded border border-border" />
</template>
