<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed, ref, shallowRef } from 'vue'

import {
  readSpecMarkdown,
  specBlockOf,
  specBlockType,
  specTokenVariables,
  type SpecBlockType
} from '@open-pencil/core/specs'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { errorMessage } from '@open-pencil/std/errors'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { openVariable } from '@/app/editor/tokens/dialog'
import LinkField from '@/components/links/LinkField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppDialogCancel, AppFormDialog } from '@/components/ui/dialog'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import specControlsTheme from '@/theme/spec-controls'

import MarkdownEditor from './MarkdownEditor.vue'
import SpecControls from './SpecControls.vue'

/** A selected spec's Markdown: edited as text, copied, or exported as a `.md` file. */
const { nodeId } = defineProps<{ nodeId: string }>()

const store = useEditorStore()
const panels = useMessages('panels')
const common = useMessages('common')
/** A spec's Markdown now: each block's as written, or as Comark writes it from typed text. */
async function markdownOf(id: string): Promise<string> {
  const node = store.graph.getNode(id)
  return node ? readSpecMarkdown(store.graph, node) : ''
}

const editing = ref(false)
/**
 * The spec the open dialog edits and the document it is in: Save writes to that spec whatever is
 * selected meanwhile, and refuses a document replaced since.
 */
const editedId = ref<string | null>(null)
const editedGraph = shallowRef<SceneGraph | null>(null)
const opened = ref('')
const draft = ref('')
const saving = ref(false)
const error = ref<string | null>(null)

async function edit() {
  const id = nodeId
  opened.value = await markdownOf(id)
  editedId.value = id
  editedGraph.value = store.graph
  draft.value = opened.value
  error.value = null
  editing.value = true
}

async function save() {
  const id = editedId.value
  if (!id) return
  if (store.graph !== editedGraph.value) {
    error.value = panels.value.specDocumentReplaced
    return
  }
  saving.value = true
  try {
    await store.setSpecMarkdown(id, draft.value)
    editing.value = false
  } catch (reason) {
    error.value = errorMessage(reason)
  } finally {
    saving.value = false
  }
}

const unchanged = computed(() => draft.value === opened.value)

/** The variables the spec's tokens show, with their values now, each opening in the dialog. */
const tokens = computed(() => {
  void store.state.sceneVersion
  const spec = store.graph.getNode(nodeId)
  return spec ? specTokenVariables(store.graph, spec) : []
})

const styles = tv(specControlsTheme)

/** The block being typed into and its selected words' marks, read again as either changes. */
const formatting = computed(() => {
  void store.state.sceneVersion
  return store.specFormatting()
})

/** The type of the block being typed into, which Comark reads from its Markdown. */
const blockType = computedAsync<SpecBlockType | null>(async () => {
  void store.state.sceneVersion
  const textId = formatting.value?.textId
  const node = textId ? store.graph.getNode(textId) : undefined
  const found = node ? specBlockOf(store.graph, node) : null
  const block = found ? readSpecBlock(found.layer) : null
  return block ? specBlockType(block) : null
}, null)
</script>

<template>
  <PanelSection :label="panels.spec">
    <template #actions>
      <AppCopyButton
        icon
        :value="() => markdownOf(nodeId)"
        :label="panels.specCopyMarkdown"
        :copied-label="common.copied"
      />
    </template>
    <div :class="styles().root()">
      <AppButton
        variant="soft"
        class="justify-self-start"
        data-test-id="spec-edit-markdown"
        @click="edit"
      >
        <icon-lucide-pencil class="size-3.5" />
        {{ panels.specEditMarkdown }}
      </AppButton>
      <template v-if="formatting">
        <SpecControls
          :block-type="blockType"
          :marks="formatting.marks"
          @update:block-type="store.turnSpecBlockInto($event)"
          @toggle="store.toggleSpecMark($event)"
        />
        <LinkField :node-id="formatting.textId" />
      </template>
      <PanelFieldGroup v-if="tokens.length > 0" :label="panels.specTokens">
        <PanelItemRow v-for="token in tokens" :key="token.id" data-property="spec-token">
          <FillSwatch
            v-if="token.color"
            :fill="{ type: 'SOLID', visible: true, opacity: token.color.a, color: token.color }"
            :ui="{ root: 'size-3.5 shrink-0 rounded-sm' }"
          />
          <icon-lucide-diamond v-else class="size-3.5 shrink-0 text-muted" />
          <span class="min-w-0 flex-1 truncate text-xs">{{ token.name }}</span>
          <span class="shrink-0 text-2xs text-muted tabular-nums">{{ token.text }}</span>
          <template #rail>
            <IconButton
              :label="panels.openVariable"
              data-property="spec-open-variable"
              @click="openVariable(store, token.id)"
            >
              <icon-lucide-square-arrow-out-up-right class="size-3.5" />
            </IconButton>
          </template>
        </PanelItemRow>
      </PanelFieldGroup>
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
