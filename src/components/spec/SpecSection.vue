<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed, ref, shallowRef } from 'vue'

import {
  readSpecMarkdown,
  specBlockOf,
  specBlockType,
  specEmbeds,
  type SpecBlockType
} from '@open-pencil/core/specs'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { errorMessage } from '@open-pencil/std/errors'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import LinkField from '@/components/links/LinkField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppDialogCancel, AppFormDialog } from '@/components/ui/dialog'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import specControlsTheme from '@/theme/spec-controls'

import MarkdownEditor from './MarkdownEditor.vue'
import SpecControls from './SpecControls.vue'

/** A selected spec's Markdown: edited as text, copied, or exported as a `.md` file. */
const { nodeId } = defineProps<{ nodeId: string }>()

const store = useEditorStore()

/** The layers the spec shows copies of, which the panel goes to, as an instance's main component. */
const embeds = computed(() => {
  void store.state.sceneVersion
  const spec = store.graph.getNode(nodeId)
  return spec ? specEmbeds(store.graph, spec) : []
})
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
      <PanelFieldGroup v-if="embeds.length > 0" :label="panels.specShows">
        <PanelItemRow v-for="embed in embeds" :key="embed.frameId" data-property="spec-embed">
          <span class="truncate text-xs" :class="{ 'text-muted': !embed.name }">
            {{ embed.name ?? panels.specLayerGone }}
          </span>
          <template #rail>
            <IconButton
              :label="panels.specGoToLayer"
              :disabled="!embed.name"
              data-property="spec-go-to-layer"
              @click="store.focusLayer(embed.targetId)"
            >
              <icon-lucide-crosshair class="size-3.5" />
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
