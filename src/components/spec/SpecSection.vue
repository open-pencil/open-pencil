<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import {
  readSpecMarkdown,
  specBlockOf,
  specBlockType,
  type SpecBlockType
} from '@open-pencil/core/specs'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { useMessages } from '@open-pencil/vue/i18n'

import { showCodePanel } from '@/app/ai/chat/panel'
import { useEditorStore } from '@/app/editor/active-store'
import LinkField from '@/components/links/LinkField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import specControlsTheme from '@/theme/spec-controls'

import SpecControls from './SpecControls.vue'

/**
 * A selected spec's Markdown: edited live in the Code tab, copied, or exported as a `.md` file.
 */
const { nodeId } = defineProps<{ nodeId: string }>()

const store = useEditorStore()
const panels = useMessages('panels')
const common = useMessages('common')
/** A spec's Markdown now: each block's as written, or as Comark writes it from typed text. */
async function markdownOf(id: string): Promise<string> {
  const node = store.graph.getNode(id)
  return node ? readSpecMarkdown(store.graph, node) : ''
}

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
        @click="showCodePanel"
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
    </div>
  </PanelSection>
</template>
