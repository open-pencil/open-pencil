<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core'
import { computed, defineAsyncComponent, ref, useTemplateRef, watch } from 'vue'

import {
  codeSourceLayers,
  readCodeComponent,
  readCodeSource
} from '@open-pencil/scene-graph/code-components'
import { inspectedFrame } from '@open-pencil/scene-graph/generated'
import { errorMessage } from '@open-pencil/std/errors'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { setCodeInstanceSource } from '@/app/code/components/instances/edit'
import { useEditorStore } from '@/app/editor/active-store'
import CodeStatusBar from '@/components/code-editor/CodeStatusBar.vue'
import type { BlockLines } from '@/components/code-editor/layers/blocks'
import type { CodeStatus } from '@/components/code-editor/status'

const CodeEditor = defineAsyncComponent(() => import('@/components/code-editor/CodeEditor.vue'))

/** How long typing rests before the component renders from it. */
const RENDER_DELAY_MS = 400

/**
 * A code component's own file in the Code tab: typing renders the component again, the line
 * around the cursor marks the layer its element rendered, and a rendered layer selected on the
 * canvas shows its line.
 */
const { instanceId, readOnly = false } = defineProps<{ instanceId: string; readOnly?: boolean }>()

const store = useEditorStore()
const code = useMessages('code')
const codeEditor = useTemplateRef<InstanceType<typeof CodeEditor>>('codeEditor')

const component = useSceneComputed(() => {
  const node = store.graph.getNode(instanceId)
  return node ? readCodeComponent(node) : null
})
const draft = ref(component.value?.source ?? '')
const status = ref<CodeStatus>('idle')
const error = ref('')
/** Source typed here that the document does not hold: waiting to render, or failing to. */
let waiting = false
/** Counts what was typed, so a render of earlier typing does not report over a later one. */
let typed = 0

async function render(id: string, source: string, version: number) {
  // Typing for a component no longer shown still renders it, and reports nothing here.
  if (version === typed) status.value = 'updating'
  try {
    await setCodeInstanceSource(store, id, source)
  } catch (failure) {
    if (version !== typed) return
    status.value = 'error'
    error.value = errorMessage(failure)
    return
  }
  if (version !== typed) return
  waiting = false
  status.value = 'updated'
}
const scheduleRender = useDebounceFn(render, RENDER_DELAY_MS)

function updateDraft(value: string) {
  draft.value = value
  error.value = ''
  waiting = true
  typed += 1
  void scheduleRender(instanceId, value, typed)
}

// Another component starts from its own source; what was typed for the last one and never
// rendered is left behind.
watch(
  () => instanceId,
  () => {
    typed += 1
    waiting = false
    error.value = ''
    status.value = 'idle'
    draft.value = component.value?.source ?? ''
  }
)
// A source changed elsewhere, as by undo, shows unless typing here has yet to render.
watch(
  () => component.value?.source,
  (source) => {
    if (!waiting && source !== undefined) draft.value = source
  }
)

/** The line of each rendered layer, which the editor marks the layer of on the canvas from. */
const lines = useSceneComputed<BlockLines[]>(() =>
  codeSourceLayers(store.graph, instanceId).map(({ id, source }) => ({
    firstLine: source.line - 1,
    lastLine: source.line - 1,
    nodeId: id
  }))
)

function markActive(nodeIds: readonly string[] | null) {
  store.setCodeFocusNode(nodeIds?.find((id) => store.graph.getNode(id)) ?? null)
}

/** The line of the one rendered layer selected, if it is this component's and says its line. */
const selectedLine = computed(() => {
  const selected = [...store.state.selectedIds]
  const node = selected.length === 1 ? store.graph.getNode(selected[0]) : undefined
  if (!node || inspectedFrame(store.graph, node)?.id !== instanceId) return null
  return readCodeSource(node)?.line ?? null
})
watch([selectedLine, codeEditor], ([line, editor]) => {
  if (line !== null) editor?.revealLine(line)
})

const statusText = computed(() => {
  if (status.value === 'updating') return code.value.updating
  if (status.value === 'error') return code.value.previewFailed
  return status.value === 'updated' ? code.value.updatedLive : code.value.jsxUpToDate
})
</script>

<template>
  <div
    v-if="component"
    data-test-id="code-component-source"
    class="flex min-h-0 flex-1 flex-col overflow-hidden"
  >
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <CodeEditor
        ref="codeEditor"
        :model-value="draft"
        :language="component.framework"
        :read-only="readOnly"
        :label="component.filename"
        :block-links="lines"
        @update:model-value="updateDraft"
        @active-layers="markActive"
      />
    </div>
    <CodeStatusBar :status="status" :error="error" :text="statusText" :copied="draft" />
  </div>
</template>
