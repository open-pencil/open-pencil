<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import { computed, ref } from 'vue'

import { readSpecMarkdown } from '@open-pencil/core/specs'
import { errorMessage } from '@open-pencil/std/errors'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogCancel, AppFormDialog } from '@/components/ui/dialog'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import MarkdownEditor from './MarkdownEditor.vue'

/** A selected spec's Markdown: edited as text, copied, or exported as a `.md` file. */
const { nodeId } = defineProps<{ nodeId: string }>()

const store = useEditorStore()
const panels = useMessages('panels')
const common = useMessages('common')
/** The spec's Markdown now: each block's as written, or as Comark writes it from typed text. */
async function currentMarkdown(): Promise<string> {
  const node = store.graph.getNode(nodeId)
  return node ? readSpecMarkdown(store.graph, node) : ''
}

const editing = ref(false)
const opened = ref('')
const draft = ref('')
const saving = ref(false)
const error = ref<string | null>(null)
const { copy } = useClipboard({ legacy: true })

async function edit() {
  opened.value = await currentMarkdown()
  draft.value = opened.value
  error.value = null
  editing.value = true
}

async function copyMarkdown() {
  await copy(await currentMarkdown())
}

async function save() {
  saving.value = true
  try {
    await store.setSpecMarkdown(nodeId, draft.value)
    editing.value = false
  } catch (reason) {
    error.value = errorMessage(reason)
  } finally {
    saving.value = false
  }
}

const unchanged = computed(() => draft.value === opened.value)
</script>

<template>
  <PanelSection :label="panels.spec">
    <div class="flex flex-wrap gap-1.5">
      <AppButton size="sm" variant="outline" data-test-id="spec-edit-markdown" @click="edit">
        {{ panels.specEditMarkdown }}
      </AppButton>
      <AppButton size="sm" variant="ghost" @click="copyMarkdown">
        {{ panels.specCopyMarkdown }}
      </AppButton>
      <AppButton
        size="sm"
        variant="ghost"
        @click="store.exportTarget({ scope: 'node', nodeId }, 'md')"
      >
        {{ panels.specExportMarkdown }}
      </AppButton>
    </div>
    <AppFormDialog
      v-model:open="editing"
      size="lg"
      :heading="panels.specEditMarkdown"
      :description="panels.specMarkdownDescription"
      :error="error"
      @submit="save"
    >
      <MarkdownEditor v-model="draft" :label="panels.specEditMarkdown" />
      <template #footer>
        <AppDialogCancel>{{ common.cancel }}</AppDialogCancel>
        <AppButton type="submit" :disabled="unchanged || saving">{{ common.save }}</AppButton>
      </template>
    </AppFormDialog>
  </PanelSection>
</template>
